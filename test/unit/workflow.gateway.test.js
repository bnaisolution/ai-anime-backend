'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');

const { buildScopedDbRequest } = H.dist('modules/anime/internal/workflowGateway.db.js');
const { buildProviderRequest } = H.dist('modules/anime/internal/workflowGateway.llm.js');
const { verifyGatewayHeaders, clearGatewayNonceCacheForTests } = H.dist('modules/anime/internal/workflowGateway.auth.js');
const { mergeActBatch, mergeScenesBatch, resolveLlmBatchPolicy, llmBackoffDelayMs, parseRateLimitResetMs } = H.dist('modules/anime/internal/workflowGateway.routes.js');

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = 'user-1';

test('database gateway scopes projects by id and other tables by project_id', () => {
  const project = buildScopedDbRequest({ path: '/rest/v1/projects?select=id,name', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID });
  assert.match(project.path, new RegExp(`id=eq\\.${PROJECT_ID}`));
  assert.doesNotMatch(project.path, /project_id=/);
  const episode = buildScopedDbRequest({ path: '/rest/v1/episodes?select=id', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID });
  assert.match(episode.path, new RegExp(`project_id=eq\\.${PROJECT_ID}`));
});

test('database gateway rejects a mismatched project filter', () => {
  assert.throws(() => buildScopedDbRequest({ path: `/rest/v1/projects?id=eq.${OTHER_PROJECT_ID}`, method: 'GET', project_id: PROJECT_ID, user_id: USER_ID }), /does not match/);
  assert.throws(() => buildScopedDbRequest({ path: `/rest/v1/projects?project_id=eq.${PROJECT_ID}`, method: 'GET', project_id: PROJECT_ID, user_id: USER_ID }), /scoped by id/);
});

test('database gateway rejects disallowed tables and methods', () => {
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/secrets', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID }), /not allowed/);
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/projects', method: 'DELETE', project_id: PROJECT_ID, user_id: USER_ID }), /Unsupported/);
});

test('database gateway keeps global catalogs read-only', () => {
  const scoped = buildScopedDbRequest({ path: '/rest/v1/voice_catalog?is_active=eq.true', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID });
  assert.equal(scoped.table, 'voice_catalog');
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/voice_catalog', method: 'POST', body: {}, project_id: PROJECT_ID, user_id: USER_ID }), /read-only/);
});

test('database gateway scopes Kaggle sessions to the command user', () => {
  const scoped = buildScopedDbRequest({ path: '/rest/v1/kaggle_sessions?select=*', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID });
  assert.match(scoped.path, /user_id=eq\.user-1/);
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/kaggle_sessions?user_id=eq.other', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID }), /does not match/);
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/kaggle_sessions?or=(user_id.eq.other,session_name.eq.x)', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID }), /Compound/);
});

test('database gateway injects project and audit user into writes', () => {
  const scoped = buildScopedDbRequest({ path: '/rest/v1/audit_log', method: 'POST', body: { action: 'X' }, project_id: PROJECT_ID, user_id: USER_ID });
  assert.equal(scoped.body.project_id, PROJECT_ID);
  assert.equal(scoped.body.user_id, USER_ID);
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/projects', method: 'PATCH', body: { id: OTHER_PROJECT_ID }, project_id: PROJECT_ID, user_id: USER_ID }), /does not match/);
  const projectWrite = buildScopedDbRequest({ path: '/rest/v1/projects', method: 'PATCH', body: { name: 'Renamed' }, project_id: PROJECT_ID, user_id: USER_ID });
  assert.equal(projectWrite.body.id, PROJECT_ID);
  assert.equal(projectWrite.body.project_id, undefined);
});

test('database gateway separates system and project scopes', () => {
  const projectScoped = buildScopedDbRequest({ path: '/rest/v1/episode_states?current_state=eq.FAILED', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID });
  assert.equal(projectScoped.table, 'episode_states');
  const systemScoped = buildScopedDbRequest({ path: '/rest/v1/episode_states?current_state=eq.FAILED', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID, system: true });
  assert.equal(systemScoped.table, 'episode_states');
  const systemWrite = buildScopedDbRequest({ path: '/rest/v1/pending_actions', method: 'POST', body: { project_id: OTHER_PROJECT_ID, status: 'PENDING' }, project_id: PROJECT_ID, user_id: USER_ID, system: true });
  assert.equal(systemWrite.body.project_id, OTHER_PROJECT_ID);
  assert.throws(() => buildScopedDbRequest({ path: '/rest/v1/projects', method: 'GET', project_id: PROJECT_ID, user_id: USER_ID, system: true }), /System workflows/);
});

test('database gateway scopes record_audio_usage RPC rows', () => {
  const scoped = buildScopedDbRequest({
    path: '/rest/v1/rpc/record_audio_usage',
    method: 'POST',
    body: { p_rows: [{ episode_no: 1, audio_type: 'BGM', asset_id: 'asset-1' }] },
    project_id: PROJECT_ID,
    user_id: USER_ID,
  });
  assert.equal(scoped.path, '/rest/v1/rpc/record_audio_usage');
  assert.equal(scoped.table, 'audio_usage_log');
  assert.equal(scoped.centralOnly, true);
  assert.equal(scoped.body.p_rows[0].project_id, PROJECT_ID);
  assert.throws(() => buildScopedDbRequest({
    path: '/rest/v1/rpc/record_audio_usage',
    method: 'POST',
    body: { p_rows: [{ project_id: OTHER_PROJECT_ID }] },
    project_id: PROJECT_ID,
    user_id: USER_ID,
  }), /does not match/);
  assert.throws(() => buildScopedDbRequest({
    path: '/rest/v1/rpc/record_audio_usage',
    method: 'GET',
    project_id: PROJECT_ID,
    user_id: USER_ID,
  }), /Unsupported/);
  assert.throws(() => buildScopedDbRequest({
    path: '/rest/v1/rpc/record_audio_usage',
    method: 'POST',
    body: {},
    project_id: PROJECT_ID,
    user_id: USER_ID,
  }), /p_rows/);
  assert.throws(() => buildScopedDbRequest({
    path: '/rest/v1/rpc/record_audio_usage',
    method: 'POST',
    body: { p_rows: [] },
    project_id: PROJECT_ID,
    user_id: USER_ID,
    system: true,
  }), /System workflows/);
});

test('provider gateway injects backend keys and rejects unsafe paths', () => {
  const groq = buildProviderRequest({ provider: 'groq', path: '/openai/v1/chat/completions', body: { model: 'x' }, env: { GROQ_API_KEY: 'g-key' } });
  assert.equal(groq.headers.Authorization, 'Bearer g-key');
  assert.match(groq.url, /^https:\/\/api\.groq\.com\/openai\/v1\/chat\/completions/);
  const gemini = buildProviderRequest({ provider: 'gemini', path: '/v1beta/models/gemini-2.0-flash:generateContent', body: { contents: [] }, env: { GEMINI_API_KEY: 'gem-key' } });
  assert.match(gemini.url, /key=gem-key/);
  assert.throws(() => buildProviderRequest({ provider: 'groq', path: '/openai/v1/../../secrets', body: {}, env: { GROQ_API_KEY: 'g' } }), /not allowed/);
  assert.throws(() => buildProviderRequest({ provider: 'unknown', path: '/v1/x', body: {}, env: {} }), /Unsupported/);
});

test('provider gateway prefers a user BYOK key over the platform env key', () => {
  const request = buildProviderRequest({ provider: 'groq', path: '/openai/v1/chat/completions', body: { model: 'x' }, env: { GROQ_API_KEY: 'platform-key' }, apiKey: 'user-key' });
  assert.equal(request.headers.Authorization, 'Bearer user-key');
});

test('provider gateway fails closed without a configured key', () => {
  assert.throws(() => buildProviderRequest({ provider: 'groq', path: '/openai/v1/chat/completions', body: {}, env: {} }), /not configured/);
});

test('gateway auth rejects wrong, expired, and replayed requests', () => {
  clearGatewayNonceCacheForTests();
  const now = 1_700_000_000_000;
  assert.throws(() => verifyGatewayHeaders({ token: 'bad', expectedToken: 'good', timestamp: String(now), nonce: 'n1', nowMs: now }), /Invalid/);
  assert.throws(() => verifyGatewayHeaders({ token: 'good', expectedToken: 'good', timestamp: String(now - 400_000), nonce: 'n2', nowMs: now }), /outside/);
  verifyGatewayHeaders({ token: 'good', expectedToken: 'good', timestamp: String(now), nonce: 'n3', nowMs: now });
  assert.throws(() => verifyGatewayHeaders({ token: 'good', expectedToken: 'good', timestamp: String(now), nonce: 'n3', nowMs: now }), /replay/);
});


test('act batch merges act scripts and globally renumbers grounded beats', () => {
  const merged = mergeActBatch([
    { title: 'T', act_text: 'ACT ONE', beats: [{ beat_order: 1, dialogue_text: 'a' }, { beat_order: 2, dialogue_text: 'b' }] },
    { act_text: 'ACT TWO', beats: [{ beat_order: 1, dialogue_text: 'c' }] },
  ]);
  assert.equal(merged.full_script_text, 'ACT ONE\n\nACT TWO');
  assert.deepEqual(merged.acts.map((act) => act.act_index), [1, 2]);
  assert.deepEqual(merged.acts[0].beat_orders, [1, 2]);
  assert.deepEqual(merged.acts[1].beat_orders, [3]);
  assert.deepEqual(merged.beats.map((beat) => beat.beat_order), [1, 2, 3]);
  assert.equal(merged.beats[2].dialogue_text, 'c');
});

test('act batch fails closed on an empty act or missing beats', () => {
  assert.throws(() => mergeActBatch([{ act_text: '', beats: [{ beat_order: 1 }] }]), /empty act/);
  assert.throws(() => mergeActBatch([{ act_text: 'ACT', beats: [] }]), /no beats/);
});

test('act batch policy is sequential with spacing and bounded exponential backoff', () => {
  const policy = resolveLlmBatchPolicy('acts', {
    concurrency: 8,
    inter_act_delay_ms: 7000,
    max_attempts: 4,
    backoff_base_ms: 1500,
    backoff_max_ms: 9000,
  });
  assert.equal(policy.concurrency, 1);
  assert.equal(policy.interActDelayMs, 7000);
  assert.equal(policy.maxAttempts, 4);
  assert.equal(llmBackoffDelayMs(1, 1500, 9000), 1500);
  assert.equal(llmBackoffDelayMs(2, 1500, 9000), 3000);
  assert.equal(llmBackoffDelayMs(3, 1500, 9000), 6000);
  assert.equal(llmBackoffDelayMs(4, 1500, 9000), 9000);
  assert.equal(resolveLlmBatchPolicy('acts').concurrency, 1);
  assert.ok(resolveLlmBatchPolicy('acts').interActDelayMs > 0);
  assert.equal(resolveLlmBatchPolicy('scenes_merge').concurrency, 2);
});

test('Groq token reset headers pace the next batch request', () => {
  assert.equal(parseRateLimitResetMs('31.98s'), 31980);
  assert.equal(parseRateLimitResetMs('500ms'), 500);
  assert.equal(parseRateLimitResetMs('1m'), 60000);
  assert.equal(parseRateLimitResetMs(''), 0);
  assert.equal(parseRateLimitResetMs('bogus'), 0);
});

test('scene merge replaces only enriched scenes and preserves base order', () => {
  const base = [
    { scene_order: 1, voice_text: 'first' },
    { scene_order: 2, voice_text: 'second' },
    { scene_order: 3, voice_text: 'third' },
  ];
  const merged = mergeScenesBatch(base, [{ scenes: [{ scene_order: 2, voice_text: 'expanded second' }] }]);
  assert.equal(merged.scenes.length, 3);
  assert.deepEqual(merged.scenes.map((scene) => scene.scene_order), [1, 2, 3]);
  assert.equal(merged.scenes[0].voice_text, 'first');
  assert.equal(merged.scenes[1].voice_text, 'expanded second');
  assert.equal(merged.scenes[2].voice_text, 'third');
  assert.equal(merged.enriched_count, 1);
  assert.throws(() => mergeScenesBatch([], [{ scenes: [] }]), /requires base scenes/);
  assert.throws(() => mergeScenesBatch(base, [{ scenes: [] }]), /no enriched scenes/);
});
