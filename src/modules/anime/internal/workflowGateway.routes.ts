import type { FastifyInstance } from 'fastify';
import { animeEnv, animeFlags } from '../config/anime.env';
import { animeSupabase } from '../db/anime.supabase';
import { AnimeError, AnimeErrorCode } from '../errors/anime.errors';
import { buildScopedDbRequest, GLOBAL_READ_TABLES } from './workflowGateway.db';
import { executeTenantDbRequest, hasOffset, mergeTenantRows, type TenantDbResult } from './workflowGateway.tenantDb';
import { buildProviderRequest } from './workflowGateway.llm';
import { verifyWorkflowGatewayRequest } from './workflowGateway.auth';
import { getDecryptedMapForUser } from '../infrastructure/infrastructure.service';
import { estimateTokens, parseRetryAfterMs, reserveTokenBudget } from '../../../core/ai-brain/modelRouter';
import { incrementCounter } from '../observability/metrics';
import { normalizeProviderLabel, resolveStageKey, stageProviderAudit } from '../platform/stageProviderPolicy';
import * as tenantDb from '../tenant/tenantDatabase.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function authInvalid(message: string): never {
  throw new AnimeError({ code: AnimeErrorCode.AUTH_INVALID, message });
}

export async function resolveCommandBinding(body: any): Promise<{ command_id: string; project_id: string; user_id: string }> {
  const rawCommand = String(body?.command_id || body?.session_id || '').trim();
  const commandId = rawCommand.replace(/^cmd_/, '');
  const projectId = String(body?.project_id || '').trim();
  if (!UUID_RE.test(commandId) || !UUID_RE.test(projectId)) authInvalid('command_id and project_id are required.');
  const { data, error } = await animeSupabase
    .from('api_commands')
    .select('id,project_id,user_id')
    .eq('id', commandId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Command binding lookup failed.' });
  if (!data) throw new AnimeError({ code: AnimeErrorCode.PROJECT_FORBIDDEN, message: 'Command is not bound to the requested project.' });
  return { command_id: data.id, project_id: data.project_id, user_id: data.user_id };
}

function jsonResult(status: number, body: unknown): TenantDbResult {
  return { status, contentType: 'application/json; charset=utf-8', text: JSON.stringify(body), body };
}

function sendGatewayResult(reply: any, result: TenantDbResult): void {
  reply.status(result.status);
  if (result.contentType) reply.header('content-type', result.contentType);
  reply.send(result.text || undefined);
}

function assertGatewaySuccess(result: TenantDbResult): void {
  if (result.status >= 200 && result.status < 300) return;
  throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Database request failed.' });
}

function requireTenantDsn(plane: { central: boolean; dsn: string | null }): string {
  if (plane.central || !plane.dsn) {
    throw new AnimeError({ code: AnimeErrorCode.INTERNAL, message: 'Tenant database is not configured.' });
  }
  return plane.dsn;
}

async function proxyJson(reply: any, response: Response): Promise<void> {
  const text = await response.text();
  reply.status(response.status);
  const contentType = response.headers.get('content-type');
  if (contentType) reply.header('content-type', contentType);
  reply.send(text || undefined);
}

async function fetchCentralDb(scoped: ReturnType<typeof buildScopedDbRequest>): Promise<TenantDbResult> {
  const url = `${animeEnv.ANIME_SUPABASE_URL}${scoped.path}`;
  const headers: Record<string, string> = {
    apikey: animeEnv.ANIME_SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${animeEnv.ANIME_SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  };
  if (scoped.prefer) headers.Prefer = scoped.prefer;
  const init: RequestInit = { method: scoped.method, headers };
  if (scoped.body !== undefined) init.body = JSON.stringify(scoped.body);
  const response = await fetch(url, init);
  const text = await response.text();
  let body: unknown;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    text,
    body,
  };
}

async function executeSystemRequest(scoped: ReturnType<typeof buildScopedDbRequest>): Promise<TenantDbResult> {
  const planes = await tenantDb.listActiveByodDataPlanes();
  if (planes.length === 0) return fetchCentralDb(scoped);
  if (scoped.method === 'GET') {
    if (hasOffset(scoped.path)) {
      throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'Paged system gateway reads are not supported.' });
    }
    const results = await Promise.all([
      fetchCentralDb(scoped),
      ...planes.map((plane) => executeTenantDbRequest(scoped, requireTenantDsn(plane))),
    ]);
    results.forEach(assertGatewaySuccess);
    const rows = results.flatMap((result) => Array.isArray(result.body) ? result.body : []);
    return jsonResult(200, mergeTenantRows(rows, scoped.path));
  }
  if (scoped.method === 'PATCH') {
    const results = await Promise.all([
      fetchCentralDb(scoped),
      ...planes.map((plane) => executeTenantDbRequest(scoped, requireTenantDsn(plane))),
    ]);
    results.forEach(assertGatewaySuccess);
    if (String(scoped.prefer || '').toLowerCase().includes('return=representation')) {
      const rows = results.flatMap((result) => Array.isArray(result.body) ? result.body : []);
      return jsonResult(200, rows);
    }
    return { status: 204, contentType: null, text: '', body: null };
  }

  const rows = Array.isArray(scoped.body) ? scoped.body : [scoped.body];
  const groups = new Map<string, { plane: Awaited<ReturnType<typeof tenantDb.resolveProjectDataPlaneById>> | null; rows: any[] }>();
  const projectPlanes = new Map<string, Awaited<ReturnType<typeof tenantDb.resolveProjectDataPlaneById>>>();
  for (const row of rows) {
    const projectId = row && typeof row === 'object' && typeof (row as any).project_id === 'string'
      ? String((row as any).project_id)
      : '';
    let plane = null;
    if (projectId) {
      plane = projectPlanes.get(projectId) ?? await tenantDb.resolveProjectDataPlaneById(projectId);
      projectPlanes.set(projectId, plane);
    }
    const key = plane && !plane.central ? `byod:${plane.tenant_id}` : 'central';
    const group = groups.get(key) ?? { plane, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }

  const results = await Promise.all([...groups.values()].map((group) => {
    const request = { ...scoped, body: group.rows.length === 1 ? group.rows[0] : group.rows };
    return group.plane && !group.plane.central
      ? executeTenantDbRequest(request, requireTenantDsn(group.plane))
      : fetchCentralDb(request);
  }));
  results.forEach(assertGatewaySuccess);
  if (String(scoped.prefer || '').toLowerCase().includes('return=representation')) {
    const written = results.flatMap((result) => Array.isArray(result.body) ? result.body : []);
    return jsonResult(201, written);
  }
  return { status: 201, contentType: null, text: '', body: null };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface LlmBatchPolicy {
  concurrency: number;
  interActDelayMs: number;
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
}

const BATCH_POLICY_DEFAULTS: Record<'acts' | 'scenes', LlmBatchPolicy> = {
  acts: { concurrency: 1, interActDelayMs: 5000, maxAttempts: 5, backoffBaseMs: 2000, backoffMaxMs: 30000 },
  scenes: { concurrency: 2, interActDelayMs: 0, maxAttempts: 3, backoffBaseMs: 1000, backoffMaxMs: 10000 },
};

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

export function resolveLlmBatchPolicy(batchMode: string, policy?: any): LlmBatchPolicy {
  const mode: 'acts' | 'scenes' = String(batchMode || '').toLowerCase() === 'acts' ? 'acts' : 'scenes';
  const defaults = BATCH_POLICY_DEFAULTS[mode];
  const source = policy && typeof policy === 'object' ? policy : {};
  const retry = source.retry && typeof source.retry === 'object' ? source.retry : {};
  return {
    concurrency: boundedInt(source.concurrency, 1, mode === 'acts' ? 1 : 4, defaults.concurrency),
    interActDelayMs: boundedInt(source.inter_act_delay_ms, 0, 60000, defaults.interActDelayMs),
    maxAttempts: boundedInt(source.max_attempts ?? retry.max_attempts, 1, 6, defaults.maxAttempts),
    backoffBaseMs: boundedInt(source.backoff_base_ms ?? retry.base_ms, 250, 10000, defaults.backoffBaseMs),
    backoffMaxMs: boundedInt(source.backoff_max_ms ?? retry.max_ms, 1000, 120000, defaults.backoffMaxMs),
  };
}

export function resolveGroqStage1ModelFallback(input: {
  provider?: unknown;
  batchMode?: unknown;
  status?: unknown;
  retryAfterMs?: unknown;
  currentModel?: unknown;
  fallbackModel?: unknown;
  alreadyTried?: unknown;
}): { useFallback: boolean; model?: string; stripResponseFormat: boolean } {
  const provider = String(input.provider || '').toLowerCase();
  const batchMode = String(input.batchMode || '').toLowerCase();
  const status = Number(input.status);
  const retryAfterMs = Number(input.retryAfterMs);
  const currentModel = String(input.currentModel || '').trim();
  const fallbackModel = String(input.fallbackModel || '').trim();
  if (provider !== 'groq' || batchMode !== 'acts' || status !== 429 || !(retryAfterMs > 60000) || input.alreadyTried === true) {
    return { useFallback: false, stripResponseFormat: false };
  }
  if (!fallbackModel || fallbackModel === currentModel) {
    return { useFallback: false, stripResponseFormat: false };
  }
  return { useFallback: true, model: fallbackModel, stripResponseFormat: true };
}

export function llmBackoffDelayMs(attempt: number, baseMs: number, maxMs: number): number {
  return Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
}

export function parseRateLimitResetMs(value: string | null): number {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return 0;
  const match = raw.match(/^([0-9]+(?:\.[0-9]+)?)\s*(ms|s|sec|seconds|m|min|minutes)?$/);
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = match[2] || 's';
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const factor = unit.startsWith('ms') ? 1 : unit.startsWith('m') ? 60000 : 1000;
  return Math.max(0, Math.min(120000, Math.ceil(amount * factor)));
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  delayMs = 0,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
      if (delayMs > 0 && index < items.length - 1) await sleep(delayMs);
    }
  });
  await Promise.all(workers);
  return results;
}

export function mergeActBatch(parsedResponses: any[]): Record<string, any> {
  const acts: any[] = [];
  const beats: any[] = [];
  let nextBeatOrder = 1;
  parsedResponses.forEach((item: any, index: number) => {
    const actText = String(item?.act_text || item?.text || item?.full_script_text || '').trim();
    if (!actText) {
      throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM act batch returned an empty act at position ${index + 1}.` });
    }
    const actBeats = Array.isArray(item?.beats) ? item.beats : [];
    if (actBeats.length === 0) {
      throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM act batch returned no beats for act ${index + 1}.` });
    }
    const beatOrders: number[] = [];
    for (const beat of actBeats) {
      if (!beat || typeof beat !== 'object') continue;
      const groundedBeat = { ...beat, beat_order: nextBeatOrder };
      beatOrders.push(nextBeatOrder);
      nextBeatOrder += 1;
      beats.push(groundedBeat);
    }
    acts.push({ act_index: index + 1, act_text: actText, beat_orders: beatOrders });
  });
  const first = parsedResponses[0] && typeof parsedResponses[0] === 'object' ? parsedResponses[0] : {};
  return {
    title: first.title || '',
    logline: first.logline || '',
    objective: first.objective || '',
    opening_hook: first.opening_hook || '',
    climax: first.climax || '',
    cliffhanger: first.cliffhanger || '',
    estimated_runtime_min: first.estimated_runtime_min,
    full_script_text: acts.map((act) => act.act_text).join('\n\n'),
    acts,
    beats,
  };
}

export function mergeScenesBatch(baseScenes: any[], parsedResponses: any[]): Record<string, any> {
  const base = Array.isArray(baseScenes) ? baseScenes.filter((scene) => scene && typeof scene === 'object') : [];
  if (base.length === 0) {
    throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'Scene merge batch requires base scenes.' });
  }
  const enriched = new Map<number, any>();
  for (const response of parsedResponses) {
    const scenes = Array.isArray(response?.scenes) ? response.scenes : [];
    for (const scene of scenes) {
      const sceneOrder = Number(scene?.scene_order);
      if (Number.isFinite(sceneOrder) && sceneOrder > 0) enriched.set(sceneOrder, scene);
    }
  }
  if (enriched.size === 0) {
    throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'Scene merge batch returned no enriched scenes.' });
  }
  const scenes = base.map((scene) => {
    const sceneOrder = Number(scene.scene_order);
    const replacement = enriched.get(sceneOrder);
    return replacement ? { ...scene, ...replacement, scene_order: sceneOrder } : scene;
  });
  return { scenes, batch_count: parsedResponses.length, enriched_count: enriched.size };
}

export async function registerAnimeWorkflowGatewayRoutes(app: FastifyInstance): Promise<void> {
  app.post('/v1/anime/internal/workflow/db', { config: { rateLimit: false } }, async (request: any, reply: any) => {
    const body = request.body as any;
    if (!body || typeof body !== 'object') authInvalid('Request body is required.');
    const system = body.system_scope === true;
    verifyWorkflowGatewayRequest(request, system);
    const binding = system
      ? { command_id: 'system', project_id: 'system', user_id: 'system' }
      : await resolveCommandBinding(body);
    const scoped = buildScopedDbRequest({
      path: body.path,
      method: body.method,
      body: body.body,
      prefer: body.prefer,
      project_id: binding.project_id,
      user_id: binding.user_id,
      system,
    });
    if (system) {
      sendGatewayResult(reply, await executeSystemRequest(scoped));
      return;
    }
    const centralOnly = scoped.centralOnly === true || GLOBAL_READ_TABLES.has(scoped.table) || scoped.table === 'kaggle_sessions';
    const plane = centralOnly ? null : await tenantDb.resolveProjectDataPlaneById(binding.project_id);
    const result = plane && !plane.central
      ? await executeTenantDbRequest(scoped, requireTenantDsn(plane))
      : await fetchCentralDb(scoped);
    sendGatewayResult(reply, result);
  });

  app.post('/v1/anime/internal/workflow/llm', { config: { rateLimit: false } }, async (request: any, reply: any) => {
    const body = request.body as any;
    if (!body || typeof body !== 'object') authInvalid('Request body is required.');
    verifyWorkflowGatewayRequest(request, false);
    const binding = await resolveCommandBinding(body);
    const userInfrastructure = await getDecryptedMapForUser(binding.user_id);
    const apiKeyFor = (providerName: string): string | null => {
      const providerConfig = userInfrastructure[String(providerName || '').toLowerCase()];
      return providerConfig && typeof providerConfig === 'object' && typeof providerConfig.api_key === 'string'
        ? providerConfig.api_key
        : null;
    };

    if (Array.isArray(body.batch) && body.batch.length > 0) {
      const batch = body.batch as any[];
      if (batch.length > 12) {
        throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'LLM batch exceeds the supported limit.' });
      }
      const batchMode = String(body.batch_mode || 'scenes').toLowerCase();
      const policy = resolveLlmBatchPolicy(batchMode, body.batch_policy);
      const batchStage = resolveStageKey({ stage: body.stage ?? body.stage_key ?? body.wf_stage, batch_mode: batchMode, task: body.task });
      let nextGroqRequestAt = 0;
      const parsedResponses: any[] = await mapWithConcurrency(batch, policy.concurrency, async (item: any, index: number) => {
        const providerName = String(item.provider || body.provider || '').toLowerCase();
        const stage = resolveStageKey({ stage: item.stage ?? batchStage, batch_mode: batchMode, task: item.task ?? body.task });
        const stageProvider = normalizeProviderLabel(providerName);
        incrementCounter('anime_stage_requests_total', { stage, provider: stageProvider });
        if (animeFlags.stageProviderPolicy) stageProviderAudit(stage, providerName, item.body?.model);
        const providerRequest = buildProviderRequest({
          provider: providerName,
          path: item.path,
          body: item.body,
          apiKey: apiKeyFor(providerName),
        });
        const messages = Array.isArray(item.body?.messages) ? item.body.messages : [];
        const inputText = messages.length > 0
          ? messages.map((message: any) => String(message?.content || '')).join('\n')
          : JSON.stringify(item.body || {});
        const maxTokens = Number(item.body?.max_tokens || item.body?.generationConfig?.maxOutputTokens || 512);
        const budgetTokens = estimateTokens(inputText) + Math.min(maxTokens, 2048);
        let reserved = false;
        let providerText = '';
        let completed = false;
        let requestBody: any = item.body;
        let fallbackTried = false;

        for (let attempt = 1; attempt <= policy.maxAttempts; attempt += 1) {
          if (!reserved) {
            if (!reserveTokenBudget(budgetTokens)) {
              incrementCounter('anime_llm_gateway_failures_total', { status: 429, reason: 'LOCAL_BUDGET', stage, provider: stageProvider });
              if (attempt < policy.maxAttempts) {
                await sleep(llmBackoffDelayMs(attempt, policy.backoffBaseMs, policy.backoffMaxMs));
                continue;
              }
              throw new AnimeError({ code: AnimeErrorCode.QUOTA_DEFERRED, message: `LLM batch item ${index + 1} token budget exceeded.`, httpStatus: 429, retryable: true });
            }
            reserved = true;
          }

          let response: Response;
          if (providerName === 'groq' && nextGroqRequestAt > Date.now()) {
            await sleep(nextGroqRequestAt - Date.now());
          }
          try {
            response = await fetch(providerRequest.url, {
              method: 'POST',
              headers: providerRequest.headers,
              body: JSON.stringify(requestBody),
            });
          } catch {
            incrementCounter('anime_llm_gateway_failures_total', { status: 503, reason: 'NETWORK', stage, provider: stageProvider });
            if (attempt < policy.maxAttempts) {
              await sleep(llmBackoffDelayMs(attempt, policy.backoffBaseMs, policy.backoffMaxMs));
              continue;
            }
            throw new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message: `LLM batch item ${index + 1} provider request failed.`, httpStatus: 503, retryable: true });
          }

          providerText = await response.text();
          if (providerName === 'groq') {
            const resetDelayMs = parseRateLimitResetMs(response.headers.get('x-ratelimit-reset-tokens'));
            if (resetDelayMs > 0) {
              nextGroqRequestAt = Math.max(nextGroqRequestAt, Date.now() + resetDelayMs + 250);
            }
            if (response.status === 429) {
              const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
              if (retryAfterMs > 0) {
                nextGroqRequestAt = Math.max(nextGroqRequestAt, Date.now() + retryAfterMs + 250);
                if (retryAfterMs > 60000) {
                  const fallback = resolveGroqStage1ModelFallback({
                    provider: providerName,
                    batchMode,
                    status: response.status,
                    retryAfterMs,
                    currentModel: requestBody?.model,
                    fallbackModel: animeEnv.GROQ_STAGE1_FALLBACK_MODEL,
                    alreadyTried: fallbackTried,
                  });
                  if (fallback.useFallback) {
                    fallbackTried = true;
                    const nextBody: Record<string, any> = { ...(requestBody || {}), model: fallback.model };
                    if (fallback.stripResponseFormat) delete nextBody.response_format;
                    requestBody = nextBody;
                    incrementCounter('anime_stage1_fallback_total', { from: String(item.body?.model || 'unknown'), to: String(fallback.model || 'unknown'), stage, provider: stageProvider });
                    attempt -= 1;
                    continue;
                  }
                  incrementCounter('anime_llm_gateway_failures_total', { status: 429, reason: 'QUOTA_DEFERRED', stage, provider: stageProvider });
                  throw new AnimeError({ code: AnimeErrorCode.QUOTA_DEFERRED, message: `LLM batch item ${index + 1} quota deferred for ${Math.ceil(retryAfterMs / 1000)} seconds.`, httpStatus: 429, retryable: true });
                }
              }
            }
          }
          if (response.status === 413) {
            incrementCounter('anime_llm_gateway_failures_total', { status: 413, reason: 'INPUT_TOO_LARGE', stage, provider: stageProvider });
            throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM batch item ${index + 1} exceeded provider token limit.`, httpStatus: 413, retryable: false });
          }
          if (response.status === 429 || response.status === 503) {
            incrementCounter('anime_llm_gateway_failures_total', {
              status: response.status,
              reason: response.status === 429 ? 'QUOTA_DEFERRED' : 'PROVIDER_UNAVAILABLE',
              stage,
              provider: stageProvider,
            });
            if (fallbackTried && response.status === 429) {
              throw new AnimeError({ code: AnimeErrorCode.QUOTA_DEFERRED, message: `LLM batch item ${index + 1} fallback model was rate limited.`, httpStatus: 429, retryable: true });
            }
            if (attempt < policy.maxAttempts) {
              const resetWaitMs = Math.max(0, nextGroqRequestAt - Date.now());
              await sleep(Math.max(llmBackoffDelayMs(attempt, policy.backoffBaseMs, policy.backoffMaxMs), resetWaitMs));
              continue;
            }
            if (response.status === 429) {
              throw new AnimeError({ code: AnimeErrorCode.QUOTA_DEFERRED, message: `LLM batch item ${index + 1} was rate limited.`, httpStatus: 429, retryable: true });
            }
            throw new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message: `LLM batch item ${index + 1} failed with status 503.`, httpStatus: 503, retryable: true });
          }
          if (!response.ok) {
            incrementCounter('anime_llm_gateway_failures_total', { status: response.status, reason: 'PROVIDER_ERROR', stage, provider: stageProvider });
            throw new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message: `LLM batch item ${index + 1} failed with status ${response.status}.`, httpStatus: response.status, retryable: response.status >= 500 });
          }
          completed = true;
          break;
        }

        if (!completed) {
          throw new AnimeError({ code: AnimeErrorCode.PROVIDER_UNAVAILABLE, message: `LLM batch item ${index + 1} did not complete.`, httpStatus: 503, retryable: true });
        }

        let providerJson: any;
        try {
          providerJson = JSON.parse(providerText);
        } catch {
          throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM batch item ${index + 1} returned invalid JSON.` });
        }
        if (String(providerJson?.choices?.[0]?.finish_reason || '').toLowerCase() === 'length') {
          throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM batch item ${index + 1} was truncated.` });
        }
        const content = providerJson?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM batch item ${index + 1} returned no content.` });
        }
        const clean = content.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        try {
          return JSON.parse(clean);
        } catch {
          throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: `LLM batch item ${index + 1} content is not valid JSON.` });
        }
      }, policy.interActDelayMs);
      if (batchMode === 'acts') {
        const combined = mergeActBatch(parsedResponses);
        reply.status(200).header('content-type', 'application/json; charset=utf-8');
        reply.send(JSON.stringify({ choices: [{ message: { content: JSON.stringify(combined) } }], batch: { count: combined.acts.length } }));
        return;
      }
      if (batchMode === 'scenes_merge') {
        const combined = mergeScenesBatch(body.base_scenes, parsedResponses);
        reply.status(200).header('content-type', 'application/json; charset=utf-8');
        reply.send(JSON.stringify({ choices: [{ message: { content: JSON.stringify(combined) } }], batch: { count: parsedResponses.length, enriched: combined.enriched_count } }));
        return;
      }
      const base = parsedResponses[0] && typeof parsedResponses[0] === 'object' ? { ...parsedResponses[0] } : {};
      const mergedScenes = parsedResponses.flatMap((item) => Array.isArray(item?.scenes) ? item.scenes : []);
      if (mergedScenes.length === 0) {
        throw new AnimeError({ code: AnimeErrorCode.OUTPUT_INVALID, message: 'LLM batch returned no scenes.' });
      }
      mergedScenes.forEach((scene: any, index: number) => {
        if (scene && typeof scene === 'object') scene.scene_order = index + 1;
      });
      base.scenes = mergedScenes;
      base.batch_count = parsedResponses.length;
      reply.status(200).header('content-type', 'application/json; charset=utf-8');
      reply.send(JSON.stringify({ choices: [{ message: { content: JSON.stringify(base) } }], batch: { count: parsedResponses.length } }));
      return;
    }

    const providerName = String(body.provider || '').toLowerCase();
    const providerRequest = buildProviderRequest({
      provider: providerName,
      path: body.path,
      body: body.body,
      apiKey: apiKeyFor(providerName),
    });
    const response = await fetch(providerRequest.url, {
      method: 'POST',
      headers: providerRequest.headers,
      body: JSON.stringify(body.body),
    });
    await proxyJson(reply, response);
  });
}
