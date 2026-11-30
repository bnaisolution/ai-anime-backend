'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');

const {
  TENANT_DATA_TABLES,
  TENANT_PROJECT_TABLES,
  TENANT_SCHEMA_SQL,
  TENANT_SCHEMA_VERSION,
} = H.dist('modules/anime/tenant/tenantSchema.js');
const { PROJECT_TABLES } = H.dist('modules/anime/internal/workflowGateway.db.js');

test('tenant schema covers every gateway project table', () => {
  assert.equal(TENANT_SCHEMA_VERSION, 5);
  assert.equal(TENANT_DATA_TABLES.length, 32);
  assert.equal(TENANT_PROJECT_TABLES.size, 32);
  for (const table of PROJECT_TABLES) {
    assert.ok(TENANT_PROJECT_TABLES.has(table), `missing tenant table ${table}`);
  }
  for (const table of TENANT_DATA_TABLES) {
    assert.match(TENANT_SCHEMA_SQL, new RegExp(`CREATE TABLE IF NOT EXISTS anime_data\\.${table} \\(`));
  }
});

test('tenant schema is idempotent and season aware', () => {
  assert.doesNotMatch(TENANT_SCHEMA_SQL, /\bpublic\./);
  assert.doesNotMatch(TENANT_SCHEMA_SQL, /\bDROP\b/);
  assert.doesNotMatch(TENANT_SCHEMA_SQL, /\bREFERENCES\b/);
  assert.match(TENANT_SCHEMA_SQL, /CREATE UNIQUE INDEX IF NOT EXISTS episodes_project_season_ep_uidx/);
  assert.match(TENANT_SCHEMA_SQL, /CREATE UNIQUE INDEX IF NOT EXISTS scene[^\n]*season_ep/);
  assert.match(TENANT_SCHEMA_SQL, /ALTER TABLE anime_data\.projects ADD COLUMN IF NOT EXISTS tenant_id uuid/);
  assert.match(TENANT_SCHEMA_SQL, /INSERT INTO anime_data\.schema_migrations \(version\) VALUES \(2\)/);
  assert.match(TENANT_SCHEMA_SQL, /INSERT INTO anime_data\.schema_migrations \(version\) VALUES \(3\)/);
  assert.match(TENANT_SCHEMA_SQL, /INSERT INTO anime_data\.schema_migrations \(version\) VALUES \(4\)/);
  assert.match(TENANT_SCHEMA_SQL, /INSERT INTO anime_data\.schema_migrations \(version\) VALUES \(5\)/);
});

test('tenant schema mirrors audio_library_items for BYOD parity', () => {
  assert.match(TENANT_SCHEMA_SQL, /CREATE TABLE IF NOT EXISTS anime_data\.audio_library_items \(/);
  assert.match(TENANT_SCHEMA_SQL, /audio_library_items_source_source_id_uidx/);
  assert.match(TENANT_SCHEMA_SQL, /audio_library_items_tenant_content_hash_uidx/);
  assert.match(TENANT_SCHEMA_SQL, /CHECK \(kind IN \('BGM', 'SFX'\)\)/);
});

test('tenant schema mirrors VFX transition contract columns for BYOD parity', () => {
  assert.match(TENANT_SCHEMA_SQL, /ALTER TABLE anime_data\.scenes ADD COLUMN IF NOT EXISTS transition_in text/);
  assert.match(TENANT_SCHEMA_SQL, /ALTER TABLE anime_data\.scenes ADD COLUMN IF NOT EXISTS transition_out text/);
  assert.match(TENANT_SCHEMA_SQL, /ALTER TABLE anime_data\.clips ADD COLUMN IF NOT EXISTS transition_in text/);
  assert.match(TENANT_SCHEMA_SQL, /ALTER TABLE anime_data\.clips ADD COLUMN IF NOT EXISTS transition_out text/);
});

test('tenant schema mirrors Phase C audio usage and voice continuity columns', () => {
  assert.match(TENANT_SCHEMA_SQL, /CREATE TABLE IF NOT EXISTS anime_data\.voice_continuity_log \(/);
  assert.match(TENANT_SCHEMA_SQL, /reference_hash text,\s+pitch numeric\(8,3\),\s+rate numeric\(8,3\),\s+duration_sec numeric\(8,3\)/);
  assert.match(TENANT_SCHEMA_SQL, /audio_engine text,\s+audio_license text,\s+tts_cache_key text/);
  assert.match(TENANT_SCHEMA_SQL, /tts_engine text,\s+reference_version integer DEFAULT 1/);
  assert.match(TENANT_SCHEMA_SQL, /scene_order integer,\s+license text,\s+engine text,\s+selection_reason text/);
  assert.match(TENANT_SCHEMA_SQL, /idx_anime_data_audio_usage_log_project_created/);
  assert.match(TENANT_SCHEMA_SQL, /idx_anime_data_voice_continuity_log_project_character/);
});
