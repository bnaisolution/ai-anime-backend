import { randomUUID } from 'node:crypto';
import { writeAudit } from '../audit/audit.writer';
import { animeEnv } from '../config/anime.env';
import { animeSupabase } from '../db/anime.supabase';
import { incrementCounter, setGauge } from '../observability/metrics';
import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';
import { redactSensitivePayload } from '../../../security/payloadRedaction';
import { insertCallback } from './callbacks.repo';
import { persistBiblePatchFromCallback } from '../bible/bible.patch.service';
import { verifyCallbackSignature } from './signature';
import { normalizeStageLabel } from '../platform/stageProviderPolicy';

const CALLBACK_STATUSES = new Set(['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'FAILED', 'ERROR', 'CANCELLED', 'MANUAL_REVIEW', 'RECONCILING', 'RUNNING', 'PENDING', 'TIMEOUT']);

function normalizeWorkflowLabel(value: unknown): string {
  const token = String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
  const match = /^WF0?([1-9]|1[01])$/.exec(token);
  return match ? `WF${String(Number(match[1])).padStart(2, '0')}` : token ? 'OTHER' : 'UNKNOWN';
}

function normalizeCallbackStatus(value: unknown): string {
  const token = String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return CALLBACK_STATUSES.has(token) ? token : token ? 'OTHER' : 'UNKNOWN';
}

function numericSceneCount(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function handleCallbackRequest(input: { source: 'n8n' | 'worker'; rawBody: string; signatureHeader: string | undefined; timestampHeader: string | undefined; nonceHeader: string | undefined; requestId: string; }): Promise<any> {
  const secret = input.source === 'n8n' ? animeEnv.ANIME_N8N_CALLBACK_SECRET : animeEnv.ANIME_WORKER_CALLBACK_SECRET;
  verifyCallbackSignature({ rawBody: input.rawBody, signatureHeader: input.signatureHeader, timestampHeader: input.timestampHeader, nonceHeader: input.nonceHeader, secret });
  let payload: any; try { payload = JSON.parse(input.rawBody); } catch (e) { throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'Invalid JSON' }); }
  const projectId = typeof payload.project_id === 'string' ? payload.project_id.trim() : null;
  const completionScope = typeof payload.completion_scope === 'string' ? payload.completion_scope.trim().toUpperCase() : null;
  const callbackStage = typeof payload.stage === 'string' ? payload.stage.trim().toUpperCase() : null;
  const terminal = payload.terminal === true;
  const callbackStatus = String(payload.status || '').toUpperCase();
  const callbackWfLabel = normalizeWorkflowLabel(payload.wf_key);
  const callbackStageLabel = normalizeStageLabel(callbackStage);
  const callbackStatusLabel = normalizeCallbackStatus(callbackStatus);
  incrementCounter('anime_wf_callback_total', { wf: callbackWfLabel, stage: callbackStageLabel, status: callbackStatusLabel, terminal: terminal ? 'true' : 'false' });
  if (terminal && callbackWfLabel === 'WF03') {
    const sceneCount = numericSceneCount(payload.scene_count) ?? numericSceneCount(payload.scenes_count);
    if (sceneCount !== null) setGauge('anime_wf03_scene_count', sceneCount, { status: callbackStatusLabel });
  }
  if (!projectId) throw new AnimeError({ code: AnimeErrorCode.WORKFLOW_CONTRACT_MISMATCH, message: 'Missing project_id' });
  if (terminal && !completionScope) {
    throw new AnimeError({ code: AnimeErrorCode.WORKFLOW_CONTRACT_MISMATCH, message: 'Terminal callback requires completion_scope.' });
  }
  if (terminal && String(payload.wf_key || '').toUpperCase() === 'WF-03' && completionScope !== 'EPISODE') {
    throw new AnimeError({ code: AnimeErrorCode.WORKFLOW_CONTRACT_MISMATCH, message: 'WF-03 terminal callback must be EPISODE scope.' });
  }
  if (terminal && ['FAILED', 'ERROR', 'CANCELLED'].includes(callbackStatus)) {
    incrementCounter('anime_quality_gate_rejected_total', { reason: 'TERMINAL_FAILED', wf: String(payload.wf_key || 'unknown'), stage: callbackStage || 'unknown' });
  }
  const errorText = [payload.error, payload.message, payload.reason, payload.result?.error].filter(Boolean).map(String).join(' ');
  if (terminal && /out of memory|cuda oom|oomkilled|cuda_error_out_of_memory/i.test(errorText)) {
    incrementCounter('anime_gpu_oom_total', { source: input.source });
  }
  const commandId = typeof payload.command_id === 'string' && payload.command_id.trim() ? payload.command_id.trim() : null;
  if (commandId) {
    const { data: command, error: commandError } = await animeSupabase
      .from('api_commands')
      .select('id, project_id')
      .eq('id', commandId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (commandError) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Failed to verify callback command.', cause: commandError });
    if (!command) {
      throw new AnimeError({ code: AnimeErrorCode.CALLBACK_REPLAY, message: 'Callback command does not belong to the project.', httpStatus: 409 });
    }
  }
  const callbackId = payload.callback_id || payload.execution_id || payload.command_id || input.requestId;
  const storedPayload = redactSensitivePayload(payload);
  const dedupe = await insertCallback({ project_id: projectId, source: input.source, callback_id: callbackId, raw_payload: storedPayload, verified: true });
  if (dedupe.duplicate) {
    incrementCounter('anime_callback_duplicate_total', { wf: callbackWfLabel, stage: callbackStageLabel });
    return { accepted: true, duplicate: true, callback_id: callbackId, project_id: projectId };
  }
  try {
    await persistBiblePatchFromCallback({ project_id: projectId, command_id: commandId, callback: storedPayload, request_id: input.requestId });
  } catch (patchError) {
    await animeSupabase.from('callback_inbox').delete().eq('project_id', projectId).eq('callback_id', callbackId);
    throw patchError;
  }
  const { error: outboxError } = await animeSupabase.from('outbox_events').insert({ id: randomUUID(), type: 'reconcile_command', payload: { project_id: projectId, command_id: commandId, callback_id: callbackId, source: input.source, request_id: input.requestId, callback_payload: storedPayload }, status: 'pending', attempts: 0 });
  if (outboxError) {
    await animeSupabase.from('callback_inbox').delete().eq('project_id', projectId).eq('callback_id', callbackId);
    throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Failed to enqueue callback reconciliation.', cause: outboxError });
  }
  await writeAudit({ project_id: projectId, workflow_name: payload.wf_key || `CALLBACK_${input.source.toUpperCase()}`, action: 'CALLBACK_RECEIVED', entity_type: 'CALLBACK_INBOX', entity_id: callbackId, new_value: { source: input.source, callback_id: callbackId, command_id: commandId, stage: callbackStage, completion_scope: completionScope, terminal }, request_id: input.requestId });
  return { accepted: true, duplicate: false, callback_id: callbackId, project_id: projectId };
}
