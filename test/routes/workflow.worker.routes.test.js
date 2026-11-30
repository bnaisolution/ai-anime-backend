'use strict';

process.env.ANIME_ENCRYPTION_KEY = 'stage3-test-anime-encryption-key-32chars';
process.env.ANIME_WORKER_JOB_TOKEN_SECRET = 'stage3-test-worker-service-secret-32chars';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');
const { installFakeSupabase } = require('../helpers/fake-supabase');

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const COMMAND_ID = '33333333-3333-4333-8333-333333333333';
const TOKEN = process.env.ANIME_WORKFLOW_GATEWAY_TOKEN;
const WORKER_SERVICE_SECRET = process.env.ANIME_WORKER_JOB_TOKEN_SECRET;

function handler(call) {
  if (call.table === 'api_commands') {
    if (call.filters.some((filter) => filter.col === 'project_id' && filter.value !== PROJECT_ID)) return { data: null, error: null };
    return { data: { id: COMMAND_ID, project_id: PROJECT_ID, user_id: 'user-1' }, error: null };
  }
  if (call.table === 'kaggle_sessions' && call.action === 'upsert') {
    global.__lastSessionUpsert = call;
    return { data: null, error: null };
  }
  return { data: null, error: null };
}

async function buildWorkerApp(rpcHandler) {
  global.__workerSupabaseState = installFakeSupabase(handler, rpcHandler);
  const Fastify = require('fastify');
  const app = Fastify({ logger: false });
  const { animeRequestIdHook } = H.dist('modules/anime/middleware/request-id.js');
  const { animeErrorHandler } = H.dist('modules/anime/errors/anime.errors.js');
  const { registerAnimeWorkflowWorkerRoutes } = H.dist('modules/anime/internal/workflowWorker.routes.js');
  const { clearGatewayNonceCacheForTests } = H.dist('modules/anime/internal/workflowGateway.auth.js');
  clearGatewayNonceCacheForTests();
  app.addHook('onRequest', animeRequestIdHook);
  app.setErrorHandler(animeErrorHandler);
  await app.register(registerAnimeWorkflowWorkerRoutes);
  await app.ready();
  return app;
}

function headers(nonce, extra = {}) {
  return { 'x-anime-workflow-token': TOKEN, 'x-anime-timestamp': String(Date.now()), 'x-anime-nonce': nonce, ...extra };
}

function body(path = '/v1/tts/svara', extra = {}) {
  return {
    worker_kind: 'cpu',
    path,
    body: { project_id: PROJECT_ID, episode_no: 1, scene_order: 1, voice_text: 'hello' },
    command_id: COMMAND_ID,
    project_id: PROJECT_ID,
    ...extra,
  };
}

test('worker gateway rejects missing tokens and disallowed paths', async () => {
  const app = await buildWorkerApp();
  const missing = await app.inject({ method: 'POST', url: '/v1/anime/internal/workflow/worker', payload: body() });
  assert.equal(missing.statusCode, 401);
  const disallowed = await app.inject({ method: 'POST', url: '/v1/anime/internal/workflow/worker', headers: headers('w1'), payload: body('/v1/generate-image') });
  assert.equal(disallowed.statusCode, 401);
  await app.close();
});

test('worker gateway enqueues a durable CPU worker job for TTS', async () => {
  const app = await buildWorkerApp();
  const originalFetch = global.fetch;
  let fetchCalled = false;
  global.fetch = async () => {
    fetchCalled = true;
    throw new Error('CPU worker URL must not be called directly');
  };
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/anime/internal/workflow/worker',
      headers: headers('w2'),
      payload: body('/v1/tts/svara', { async: true }),
    });
    assert.equal(response.statusCode, 202);
    assert.equal(response.json().status, 'queued');
    const insert = global.__workerSupabaseState.state.calls.find((call) => call.table === 'worker_jobs' && call.action === 'insert');
    assert.ok(insert);
    assert.equal(insert.payload.path, '/v1/tts/svara');
    assert.equal(insert.payload.status, 'queued');
    assert.equal(insert.payload.command_id, COMMAND_ID);
    assert.equal(insert.payload.project_id, PROJECT_ID);
    assert.equal(insert.payload.user_id, 'user-1');
    assert.equal(insert.payload.payload.voice_text, 'hello');
    assert.match(insert.payload.payload.job_id, /^[0-9a-f]{8}-/);
    assert.equal(fetchCalled, false);
  } finally {
    global.fetch = originalFetch;
    await app.close();
  }
});

test('worker gateway enqueues render requests for the CPU worker', async () => {
  const app = await buildWorkerApp();
  const response = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/workflow/worker',
    headers: headers('w3'),
    payload: body('/v1/ffmpeg/render-episode', { async: true }),
  });
  assert.equal(response.statusCode, 202);
  const insert = global.__workerSupabaseState.state.calls.find((call) => call.table === 'worker_jobs' && call.action === 'insert');
  assert.ok(insert);
  assert.equal(insert.payload.path, '/v1/ffmpeg/render-episode');
  await app.close();
});

test('worker gateway rejects command project mismatches', async () => {
  const app = await buildWorkerApp();
  const mismatch = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/workflow/worker',
    headers: headers('w4'),
    payload: { ...body(), project_id: '22222222-2222-4222-8222-222222222222' },
  });
  assert.equal(mismatch.statusCode, 403);
  await app.close();
});

test('worker jobs claim requires a worker service token', async () => {
  const jobId = '44444444-4444-4444-8444-444444444444';
  const rpcHandler = () => ({
    data: [{ id: jobId, command_id: COMMAND_ID, project_id: PROJECT_ID, user_id: 'user-1', tenant_id: null, path: '/v1/tts/svara', payload: {}, attempts: 0 }],
    error: null,
  });
  const unauthenticated = await buildWorkerApp();
  const unauthorized = await unauthenticated.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/jobs/claim',
    payload: { worker_id: 'cpu-worker-1' },
  });
  assert.equal(unauthorized.statusCode, 401);
  await unauthenticated.close();

  const app = await buildWorkerApp(rpcHandler);
  const response = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/jobs/claim',
    headers: { Authorization: `Bearer ${WORKER_SERVICE_SECRET}` },
    payload: { worker_id: 'cpu-worker-1' },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().job.id, jobId);
  assert.equal(global.__workerSupabaseState.state.rpcCalls[0].name, 'claim_worker_job');
  await app.close();
});

test('gpu worker session registration is scoped to the worker token user', async () => {
  const app = await buildWorkerApp();
  const { mintWorkerJobToken } = H.dist('modules/anime/workers/workerToken.js');
  global.__lastSessionUpsert = null;
  const token = mintWorkerJobToken({
    job_id: 'gpu-session:kaggle_story_engine:user-1',
    project_id: 'gpu-session',
    tenant_id: 'tenant-1',
    user_id: 'user-1',
    scope: ['gpu_session'],
    ttl_seconds: 21600,
  });
  const response = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/session',
    headers: { Authorization: `Bearer ${token}` },
    payload: { session_name: 'kaggle_story_engine', api_endpoint: 'https://abc.trycloudflare.com/', gpu_id: 'T4x2' },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { data: { ok: true, session_name: 'kaggle_story_engine' } });
  assert.equal(global.__lastSessionUpsert.payload.user_id, 'user-1');
  assert.equal(global.__lastSessionUpsert.payload.tenant_id, 'tenant-1');
  assert.equal(global.__lastSessionUpsert.payload.api_endpoint, 'https://abc.trycloudflare.com');
  assert.equal(global.__lastSessionUpsert.upsertOptions.onConflict, 'user_id,session_name');
  await app.close();
});

test('gpu worker session registration rejects command tokens and unsafe endpoints', async () => {
  const app = await buildWorkerApp();
  const { mintWorkerJobToken } = H.dist('modules/anime/workers/workerToken.js');
  const commandToken = mintWorkerJobToken({
    job_id: COMMAND_ID,
    project_id: PROJECT_ID,
    user_id: 'user-1',
    scope: ['tts'],
  });
  const wrongScope = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/session',
    headers: { Authorization: `Bearer ${commandToken}` },
    payload: { session_name: 'kaggle_story_engine', api_endpoint: 'https://abc.trycloudflare.com' },
  });
  assert.equal(wrongScope.statusCode, 401);
  const sessionToken = mintWorkerJobToken({
    job_id: 'gpu-session', project_id: 'gpu-session', user_id: 'user-1', scope: ['gpu_session'],
  });
  const insecure = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/session',
    headers: { Authorization: `Bearer ${sessionToken}` },
    payload: { session_name: 'kaggle_story_engine', api_endpoint: 'http://abc.trycloudflare.com' },
  });
  assert.equal(insecure.statusCode, 401);
  const untrusted = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/session',
    headers: { Authorization: `Bearer ${sessionToken}` },
    payload: { session_name: 'kaggle_story_engine', api_endpoint: 'https://evil.example.com' },
  });
  assert.equal(untrusted.statusCode, 401);
  const badName = await app.inject({
    method: 'POST',
    url: '/v1/anime/internal/worker/session',
    headers: { Authorization: `Bearer ${sessionToken}` },
    payload: { session_name: 'attacker-controlled', api_endpoint: 'https://abc.trycloudflare.com' },
  });
  assert.equal(badName.statusCode, 401);
  await app.close();
});
