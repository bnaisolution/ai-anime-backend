'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../helpers/env');
const {
  REQUIRED_GENRES,
  REQUIRED_MEDIUMS,
  STARTER_PACK_LICENSE_URL,
  resolveAssetBaseUrl,
  starterPackAssetUrl,
  validateStarterPackManifest,
} = H.dist('modules/anime/audio/starterPack.service.js');

const manifestPath = path.join(H.backendRoot, 'assets', 'audio', 'starter_pack_v1', 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const baseUrl = resolveAssetBaseUrl(manifest, { [manifest.asset_base_url_env]: 'https://release.invalid/starter-pack-v1/' });

test('starter pack covers 14 genres and 8 mediums with strict CC0 metadata', () => {
  const result = validateStarterPackManifest(manifest, baseUrl);
  assert.equal(result.bgm_count, 14);
  assert.equal(result.sfx_count, 32);
  assert.deepEqual(result.genres, REQUIRED_GENRES);
  assert.deepEqual(result.mediums, REQUIRED_MEDIUMS);
  assert.equal(manifest.license, 'CC0');
  assert.equal(manifest.license_url, STARTER_PACK_LICENSE_URL);
});

test('starter pack asset URLs resolve from configured release base only', () => {
  const url = starterPackAssetUrl(baseUrl, 'bgm_action_drive.mp3');
  assert.equal(url, 'https://release.invalid/starter-pack-v1/bgm_action_drive.mp3');
  assert.throws(() => starterPackAssetUrl(baseUrl, '../secret.mp3'), /invalid/);
  assert.throws(() => resolveAssetBaseUrl(manifest, {}), /required/);
});

test('starter pack manifest has no embedded credentials or Supabase binary paths', () => {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  assert.doesNotMatch(raw, /(token|secret|password|api[_-]?key)/i);
  assert.doesNotMatch(raw, /supabase/i);
});
