'use strict';

process.env.AUDIO_STARTER_PACK_ENABLED = '1';
process.env.AUDIO_AUTOFETCH_ENABLED = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');
const { resolveAudioForScene } = H.dist('modules/anime/audio/audioResolver.service.js');
const {
  assertCc0Asset,
  buildCc0ProviderRequest,
  fetchCc0Asset,
  normalizeCc0License,
  validateCc0Url,
} = H.dist('modules/anime/audio/cc0Fetch.service.js');

function request(overrides = {}) {
  return {
    project_id: '11111111-1111-4111-8111-111111111111',
    user_id: 'user-1',
    tenant_id: null,
    kind: 'BGM',
    query: 'calm orchestral',
    medium_tags: ['ANIME'],
    tags: [],
    ...overrides,
  };
}

function asset(overrides = {}) {
  return {
    id: 'asset-1',
    kind: 'BGM',
    name: 'CC0 bed',
    medium_tags: [],
    tags: [],
    file_url: 'https://cdn.pixabay.com/audio/test.mp3',
    license: 'CC0',
    license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    attribution_required: false,
    source: 'starter_pack',
    ...overrides,
  };
}

test('hybrid resolver prefers user library over starter pack and fetch', async () => {
  let calls = [];
  const result = await resolveAudioForScene(request(), {
    lookupUserLibrary: async () => { calls.push('user'); return asset({ source: 'user_library' }); },
    lookupStarterPack: async () => { calls.push('starter'); return null; },
    fetchCc0: async () => { calls.push('fetch'); return null; },
  });
  assert.equal(result.source, 'user_library');
  assert.deepEqual(calls, ['user']);
});

test('hybrid resolver uses starter pack on user-library miss', async () => {
  const result = await resolveAudioForScene(request(), {
    lookupUserLibrary: async () => null,
    lookupStarterPack: async () => asset({ source: 'starter_pack' }),
    fetchCc0: async () => asset({ source: 'cc0:pixabay' }),
  });
  assert.equal(result.source, 'starter_pack');
  assert.equal(result.auto_fetched, false);
});

test('hybrid resolver persists and records strict CC0 auto-fetch result', async () => {
  const fetched = asset({ source: 'cc0:freesound', id: undefined });
  let persisted = false;
  let recorded = false;
  const result = await resolveAudioForScene(request(), {
    lookupUserLibrary: async () => null,
    lookupStarterPack: async () => null,
    fetchCc0: async () => fetched,
    persistFetchedAsset: async (value) => { persisted = true; return { ...value, id: 'new-asset' }; },
    recordUsage: async () => { recorded = true; },
  });
  assert.equal(result.source, 'auto_fetch');
  assert.equal(persisted, true);
  assert.equal(recorded, true);
});

test('hybrid resolver falls back cleanly when auto-fetch fails', async () => {
  const result = await resolveAudioForScene(request(), {
    lookupUserLibrary: async () => null,
    lookupStarterPack: async () => null,
    fetchCc0: async () => { throw new Error('network'); },
  });
  assert.equal(result.source, 'fallback');
  assert.equal(result.fallback, true);
});

test('strict CC0 license allowlist rejects non-CC0 and unknown licenses', () => {
  assert.equal(normalizeCc0License('Creative Commons 0', null), 'CC0');
  assert.equal(normalizeCc0License('CC BY-NC', 'https://creativecommons.org/licenses/by-nc/4.0/'), null);
  assert.throws(() => assertCc0Asset({ license: 'CC BY-SA', license_url: null }), /CC0/);
  assert.doesNotThrow(() => assertCc0Asset({ license: 'CC0', license_url: 'https://creativecommons.org/publicdomain/zero/1.0/' }));
});

test('CC0 fetch URLs reject non-allowlisted hosts', () => {
  assert.doesNotThrow(() => validateCc0Url('https://cdn.freesound.org/preview.mp3'));
  assert.throws(() => validateCc0Url('http://cdn.freesound.org/preview.mp3'), /HTTPS/);
  assert.throws(() => validateCc0Url('https://attacker.invalid/preview.mp3'), /host/);
});

test('Freesound request uses strict CC0 filter', () => {
  const built = buildCc0ProviderRequest(
    { kind: 'SFX', query: 'whoosh', apiKeys: { freesound: 'test-key' } },
    'freesound',
  );
  assert.match(built.url, /freesound\.org/);
  assert.match(built.url, /Creative(?:\+|%20)Commons(?:\+|%20)0/);
  assert.equal(built.headers.Authorization, 'Token test-key');
});

test('Freesound adapter accepts only explicit CC0 results', async () => {
  const payload = {
    results: [{
      id: 11,
      name: 'CC0 whoosh',
      license: 'Creative Commons 0',
      duration: 1.2,
      previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/preview/11.mp3' },
      url: 'https://freesound.org/people/test/sounds/11/',
    }],
  };
  const fakeFetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });
  const result = await fetchCc0Asset({ provider: 'freesound', kind: 'SFX', query: 'whoosh', apiKeys: { freesound: 'test-key' } }, fakeFetch);
  assert.equal(result.license, 'CC0');
  assert.equal(result.source, 'cc0:freesound');
  assert.equal(result.file_url, 'https://cdn.freesound.org/preview/11.mp3');
});
