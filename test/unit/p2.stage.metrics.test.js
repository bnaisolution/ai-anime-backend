'use strict';

delete process.env.STAGE_PROVIDER_POLICY;

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const H = require('../helpers/env');

const { animeFlags } = H.dist('modules/anime/config/anime.env.js');
const { incrementCounter, setGauge, renderPrometheusMetrics, resetMetricsForTests } = H.dist('modules/anime/observability/metrics.js');
const {
  normalizeModelLabel,
  normalizeProviderLabel,
  resolveStageKey,
  resolveStageProviderPolicy,
  stageProviderAudit,
} = H.dist('modules/anime/platform/stageProviderPolicy.js');

test('stage provider policy maps each stage to a catalog-backed task, provider, and model', () => {
  const expected = {
    STAGE1: { task: 'chat', provider: 'groq', model: 'llama-3.3-70b-versatile' },
    STAGE2: { task: 'chat', provider: 'gemini', model: 'gemini-2.0-flash' },
    WF03_IMAGE: { task: 'image', provider: 'custom_gpu', model: 'sdxl-lightning' },
    WF03_VOICE: { task: 'voice', provider: 'github_actions', model: 'svara-tts' },
    WF03_ASSEMBLY: { task: 'ffmpeg', provider: 'github_actions', model: 'ffmpeg-render' },
    WF11_QC: { task: 'ffmpeg', provider: 'custom_cpu', model: 'ffmpeg-render' },
  };
  for (const [stage, want] of Object.entries(expected)) {
    const policy = resolveStageProviderPolicy(stage);
    assert.ok(policy, `missing policy for ${stage}`);
    assert.equal(policy.stage, stage);
    assert.equal(policy.task, want.task);
    assert.equal(policy.provider, want.provider);
    assert.equal(policy.model, want.model);
    assert.ok(policy.capabilities.length > 0);
  }
  assert.equal(resolveStageProviderPolicy('NOT_A_STAGE'), null);
  assert.equal(resolveStageKey({ batch_mode: 'acts' }), 'STAGE1');
  assert.equal(resolveStageKey({ batch_mode: 'scenes_merge' }), 'STAGE2');
  assert.equal(resolveStageKey({ stage: 'WF03_VIDEO' }), 'WF03_ASSEMBLY');
  assert.equal(resolveStageKey({ stage: 'stage-1' }), 'STAGE1');
  assert.equal(resolveStageKey({ task: 'voice' }), 'WF03_VOICE');
});

test('provider and model labels are bounded to catalog identifiers', () => {
  assert.equal(normalizeProviderLabel('groq'), 'groq');
  assert.equal(normalizeProviderLabel('custom_gpu'), 'custom_gpu');
  assert.equal(normalizeProviderLabel('user-supplied-provider'), 'other');
  assert.equal(normalizeModelLabel('svara-tts'), 'svara-tts');
  assert.equal(normalizeModelLabel('secret-model-name'), 'other');
});

test('STAGE_PROVIDER_POLICY is off by default and audit records disabled', () => {
  assert.equal(animeFlags.stageProviderPolicy, false);
  assert.equal(resolveStageProviderPolicy('STAGE1').enabled, false);
  resetMetricsForTests();
  stageProviderAudit('STAGE1', 'groq', 'llama-3.3-70b-versatile');
  const text = renderPrometheusMetrics();
  assert.match(text, /anime_stage_provider_audit_total\{enabled="false",model="llama-3\.3-70b-versatile",provider="groq",stage="STAGE1"\} 1/);
  resetMetricsForTests();
});

test('STAGE_PROVIDER_POLICY enables the policy when set', () => {
  const helper = path.join(H.backendRoot, 'test', 'helpers', 'env.js');
  const script = `const H = require(${JSON.stringify(helper)}); const { animeFlags } = H.dist('modules/anime/config/anime.env.js'); const { resolveStageProviderPolicy } = H.dist('modules/anime/platform/stageProviderPolicy.js'); process.stdout.write(JSON.stringify({ flag: animeFlags.stageProviderPolicy, enabled: resolveStageProviderPolicy('STAGE1').enabled }));`;
  const output = execFileSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: { ...process.env, STAGE_PROVIDER_POLICY: '1' },
  });
  assert.deepEqual(JSON.parse(output), { flag: true, enabled: true });
});

test('new P2 metrics render with bounded labels and no identifiers', () => {
  resetMetricsForTests();
  incrementCounter('anime_stage_requests_total', { stage: 'STAGE1', provider: 'groq' });
  incrementCounter('anime_stage1_fallback_total', { from: 'model-a', to: 'model-b', stage: 'STAGE1', provider: 'groq' });
  incrementCounter('anime_llm_gateway_failures_total', { status: 429, reason: 'QUOTA_DEFERRED', stage: 'STAGE2', provider: 'gemini' });
  incrementCounter('anime_wf_callback_total', { wf: 'WF03', stage: 'WF03_IMAGE', status: 'SUCCESS', terminal: 'true' });
  incrementCounter('anime_callback_duplicate_total', { wf: 'WF03', stage: 'WF03_IMAGE' });
  incrementCounter('anime_media_attempt_total', { wf: 'WF03' });
  incrementCounter('anime_media_success_total', { wf: 'WF03' });
  setGauge('anime_wf03_scene_count', 5, { status: 'SUCCESS' });
  setGauge('anime_gpu_queue_depth', 4);
  setGauge('anime_gpu_pool_used', 3, { resource: 'gpu', provider_id: 'custom_gpu' });
  const text = renderPrometheusMetrics();
  assert.match(text, /anime_stage_requests_total\{provider="groq",stage="STAGE1"\} 1/);
  assert.match(text, /anime_stage1_fallback_total\{from="model-a",provider="groq",stage="STAGE1",to="model-b"\} 1/);
  assert.match(text, /anime_llm_gateway_failures_total\{provider="gemini",reason="QUOTA_DEFERRED",stage="STAGE2",status="429"\} 1/);
  assert.match(text, /anime_wf_callback_total\{stage="WF03_IMAGE",status="SUCCESS",terminal="true",wf="WF03"\} 1/);
  assert.match(text, /anime_callback_duplicate_total\{stage="WF03_IMAGE",wf="WF03"\} 1/);
  assert.match(text, /anime_media_attempt_total\{wf="WF03"\} 1/);
  assert.match(text, /anime_media_success_total\{wf="WF03"\} 1/);
  assert.match(text, /anime_wf03_scene_count\{status="SUCCESS"\} 5/);
  assert.match(text, /anime_gpu_queue_depth 4/);
  assert.match(text, /anime_gpu_pool_used\{provider_id="custom_gpu",resource="gpu"\} 3/);
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-/);
  resetMetricsForTests();
});
