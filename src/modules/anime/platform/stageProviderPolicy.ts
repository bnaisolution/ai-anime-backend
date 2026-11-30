import { animeFlags } from '../config/anime.env';
import { incrementCounter } from '../observability/metrics';
import { listModels, type ModelTask } from '../platform/modelCatalog';
import { listProviders } from '../platform/providerRegistry';

export type StageKey = 'STAGE1' | 'STAGE2' | 'WF03_IMAGE' | 'WF03_VOICE' | 'WF03_ASSEMBLY' | 'WF11_QC';

export interface StageProviderPolicy {
  stage: StageKey;
  task: ModelTask;
  provider: string;
  model: string;
  capabilities: string[];
  enabled: boolean;
}

const STAGE_POLICIES: Record<StageKey, Omit<StageProviderPolicy, 'enabled'>> = {
  STAGE1: { stage: 'STAGE1', task: 'chat', provider: 'groq', model: 'llama-3.3-70b-versatile', capabilities: ['script', 'structured_json'] },
  STAGE2: { stage: 'STAGE2', task: 'chat', provider: 'gemini', model: 'gemini-2.0-flash', capabilities: ['scene_plan', 'dialogue_enrichment', 'structured_json'] },
  WF03_IMAGE: { stage: 'WF03_IMAGE', task: 'image', provider: 'custom_gpu', model: 'sdxl-lightning', capabilities: ['keyframe', 'image_generation'] },
  WF03_VOICE: { stage: 'WF03_VOICE', task: 'voice', provider: 'github_actions', model: 'svara-tts', capabilities: ['tts', 'voice_clone'] },
  WF03_ASSEMBLY: { stage: 'WF03_ASSEMBLY', task: 'ffmpeg', provider: 'github_actions', model: 'ffmpeg-render', capabilities: ['video_assembly', 'scene_render'] },
  WF11_QC: { stage: 'WF11_QC', task: 'ffmpeg', provider: 'custom_cpu', model: 'ffmpeg-render', capabilities: ['final_qc', 'loudness', 'subtitle_timing'] },
};

const STAGE_ALIASES: Record<string, StageKey> = {
  STAGE1: 'STAGE1', STAGE_1: 'STAGE1', S1: 'STAGE1', STAGE1_SCRIPT: 'STAGE1', SCRIPT: 'STAGE1', ACTS: 'STAGE1', ACT: 'STAGE1',
  STAGE2: 'STAGE2', STAGE_2: 'STAGE2', S2: 'STAGE2', STAGE2_ENRICH: 'STAGE2', SCENES: 'STAGE2', SCENES_MERGE: 'STAGE2', SCENE_PLAN: 'STAGE2', DIALOGUE: 'STAGE2',
  WF03_IMAGE: 'WF03_IMAGE', IMAGE: 'WF03_IMAGE', KEYFRAME: 'WF03_IMAGE',
  WF03_VOICE: 'WF03_VOICE', VOICE: 'WF03_VOICE', TTS: 'WF03_VOICE',
  WF03_VIDEO: 'WF03_ASSEMBLY', VIDEO: 'WF03_ASSEMBLY', WF03_ASSEMBLY: 'WF03_ASSEMBLY', ASSEMBLY: 'WF03_ASSEMBLY', RENDER: 'WF03_ASSEMBLY',
  WF11_QC: 'WF11_QC', WF11: 'WF11_QC', QC: 'WF11_QC', FINAL_QC: 'WF11_QC',
};

const PROVIDER_IDS = new Set(listProviders().map((provider) => provider.id));
const MODEL_IDS = new Set(listModels().map((model) => model.id));

function normalizeToken(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function normalizeStageLabel(stage: unknown): StageKey | 'UNKNOWN' {
  return STAGE_ALIASES[normalizeToken(stage)] ?? 'UNKNOWN';
}

export function resolveStageKey(input: { stage?: unknown; batch_mode?: unknown; task?: unknown } = {}): StageKey | 'UNKNOWN' {
  const explicit = normalizeStageLabel(input.stage);
  if (explicit !== 'UNKNOWN') return explicit;
  const batchMode = normalizeStageLabel(input.batch_mode);
  if (batchMode !== 'UNKNOWN') return batchMode;
  return normalizeStageLabel(input.task);
}

export function normalizeProviderLabel(provider: unknown): string {
  const id = String(provider ?? '').trim().toLowerCase();
  return PROVIDER_IDS.has(id) ? id : 'other';
}

export function normalizeModelLabel(model: unknown): string {
  const id = String(model ?? '').trim();
  return MODEL_IDS.has(id) ? id : 'other';
}

export function resolveStageProviderPolicy(stage: unknown): StageProviderPolicy | null {
  const key = normalizeStageLabel(stage);
  if (key === 'UNKNOWN') return null;
  return { ...STAGE_POLICIES[key], enabled: animeFlags.stageProviderPolicy };
}

export function stageProviderAudit(stage: unknown, provider: unknown, model: unknown): void {
  const policy = resolveStageProviderPolicy(stage);
  incrementCounter('anime_stage_provider_audit_total', {
    stage: policy?.stage ?? 'UNKNOWN',
    provider: normalizeProviderLabel(provider ?? policy?.provider),
    model: normalizeModelLabel(model ?? policy?.model),
    enabled: policy?.enabled ? 'true' : 'false',
  });
}
