'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../helpers/env');

function source(relativePath) {
  return fs.readFileSync(path.join(H.backendRoot, 'src', relativePath), 'utf8');
}

test('hybrid audio gateway allowlists user-scoped library without project_id injection', () => {
  const db = source('modules/anime/internal/workflowGateway.db.ts');
  assert.match(db, /USER_SCOPED_TABLES = new Set\(\['audio_library_items'\]\)/);
  assert.match(db, /injectUserIntoBody/);
  assert.match(db, /if \(!input\.system && isUser\) body = injectUserIntoBody/);
  assert.doesNotMatch(db, /injectProjectIntoBody\(body, input\.project_id, input\.user_id, 'audio_library_items'\)/);
});

test('audio fetch route is registered and workflow-token protected', () => {
  const routes = source('modules/anime/internal/audioFetch.routes.ts');
  const index = source('modules/anime/index.ts');
  assert.match(routes, /\/v1\/anime\/internal\/audio\/fetch-on-miss/);
  assert.match(routes, /verifyWorkflowGatewayRequest\(request, false\)/);
  assert.match(index, /registerAnimeAudioFetchRoutes/);
  assert.doesNotMatch(routes, /console\.(log|info|warn|error)/);
});

test('WF-03 pre-resolves fetch-on-miss candidates before CPU dispatch with best-effort fallback', () => {
  const workflow = JSON.parse(fs.readFileSync(path.join(H.backendRoot, 'n8n-workflows/storywf03.json'), 'utf8'));
  const selector = workflow.nodes.find((item) => item.name === 'Audio Selector (3-Tier Fallback) & Scene Merge Gate');
  assert.ok(selector);
  const code = selector.parameters.jsCode;
  assert.match(code, /\/v1\/anime\/internal\/audio\/fetch-on-miss/);
  assert.match(code, /x-anime-workflow-token/);
  assert.match(code, /x-anime-timestamp/);
  assert.match(code, /x-anime-nonce/);
  assert.match(code, /this\.helpers\.httpRequest/);
  assert.match(code, /audio_fetch_summary/);
  assert.match(code, /best_effort: true/);
  assert.match(code, /data\.fallback === true/);
  assert.match(code, /audioFetchHttpUrl/);
  assert.match(code, /audioFetchLicenseAllowed/);
});

test('CC0 adapters restrict providers and never store binaries in Supabase', () => {
  const cc0 = source('modules/anime/audio/cc0Fetch.service.ts');
  const adapters = source('modules/anime/audio/audio.adapters.ts');
  for (const host of ['pixabay.com', 'freesound.org', 'archive.org']) {
    assert.match(cc0, new RegExp(host.replaceAll('.', '\\.')));
  }
  assert.match(cc0, /CC0_URL = 'creativecommons\.org\/publicdomain\/zero\/1\.0'/);
  assert.match(adapters, /putForUser/);
  assert.match(adapters, /from\('audio_library_items'\)/);
  assert.doesNotMatch(adapters, /storage\.from\('audio-library'\)/);
});

test('VFX preset mode flag is present', () => {
  const env = source('modules/anime/config/anime.env.ts');
  assert.match(env, /VFX_PRESET_MODE: z\.enum\(\['safe', 'full'\]\)/);
  assert.match(env, /vfxPresetMode: animeEnv\.VFX_PRESET_MODE/);
});
