'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../helpers/env');

function source(relativePath) {
  return fs.readFileSync(path.join(H.backendRoot, 'src', relativePath), 'utf8');
}

test('starter pack directory contains metadata only', () => {
  const dir = path.join(H.backendRoot, 'assets', 'audio', 'starter_pack_v1');
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['manifest.json']);
});

test('starter pack seed is idempotent and never writes binaries to Supabase storage', () => {
  const script = source('scripts/seed-audio-starter-pack.ts');
  assert.match(script, /resolveAssetBaseUrl\(manifest\)/);
  assert.match(script, /starterPackAssetUrl/);
  assert.match(script, /upsert\(libraryRows, \{ onConflict: 'source,source_id' \}\)/);
  assert.doesNotMatch(script, /storage\.from\(/);
  assert.doesNotMatch(script, /\.upload\(/);
  assert.doesNotMatch(script, /console\.log\([^)]*(token|secret|key)/i);
});

test('starter pack flag remains wired to resolver', () => {
  const resolver = source('modules/anime/audio/audioResolver.service.ts');
  assert.match(resolver, /animeFlags\.audioStarterPackEnabled/);
});
