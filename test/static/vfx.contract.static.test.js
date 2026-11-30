const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '../..');
const readProjectFile = (relativePath) => fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
const readJson = (relativePath) => JSON.parse(readProjectFile(relativePath));
const findNode = (workflow, name) => {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  assert.ok(node, `missing workflow node: ${name}`);
  return node.parameters.jsCode;
};

const allowedTransitions = ['CUT', 'FADE', 'DISSOLVE', 'WIPE_LEFT', 'WIPE_RIGHT', 'SLIDE_UP', 'SLIDE_DOWN', 'FLASH', 'WHIP_PAN'];
const cameraKeys = ['start_zoom', 'end_zoom', 'pan_x', 'pan_y', 'shake', 'focus', 'speed'];

test('vfx contract migration adds transition columns to public and tenant tables', () => {
  const sql = readProjectFile('supabase/migrations/029_vfx_contract.sql');

  for (const table of ['public.scenes', 'public.clips', 'anime_data.scenes', 'anime_data.clips']) {
    assert.match(sql, new RegExp(`ALTER TABLE ${table.replace('.', '\\.')}[\\s\\S]*transition_in[\\s\\S]*transition_out`));
  }
  assert.match(sql, /camera_json jsonb DEFAULT '\{\}'::jsonb/);
  for (const constraint of [
    'scenes_vfx_transition_in_check',
    'scenes_vfx_transition_out_check',
    'clips_vfx_transition_in_check',
    'clips_vfx_transition_out_check',
  ]) {
    assert.ok(sql.includes(constraint), `missing constraint: ${constraint}`);
  }
  for (const transition of allowedTransitions) {
    assert.ok(sql.includes(`'${transition}'`), `missing transition enum: ${transition}`);
  }
});

test('vfx contract rollback preserves camera_json from 024', () => {
  const rollback = readProjectFile('supabase/migrations/029_vfx_contract_rollback.sql');

  assert.match(rollback, /ALTER TABLE public\.scenes[\s\S]*DROP COLUMN IF EXISTS transition_in[\s\S]*DROP COLUMN IF EXISTS transition_out/);
  assert.match(rollback, /ALTER TABLE public\.clips[\s\S]*DROP COLUMN IF EXISTS transition_in[\s\S]*DROP COLUMN IF EXISTS transition_out/);
  assert.match(rollback, /ALTER TABLE anime_data\.scenes[\s\S]*DROP COLUMN IF EXISTS transition_in/);
  assert.match(rollback, /ALTER TABLE anime_data\.clips[\s\S]*DROP COLUMN IF EXISTS transition_out/);
  assert.doesNotMatch(rollback, /DROP COLUMN IF EXISTS camera_json/);
});

test('tenant schema bumps version and mirrors VFX transition columns', () => {
  const schema = readProjectFile('src/modules/anime/tenant/tenantSchema.ts');

  assert.match(schema, /export const TENANT_SCHEMA_VERSION = 5;/);
  assert.match(schema, /ALTER TABLE anime_data\.scenes ADD COLUMN IF NOT EXISTS transition_in text;/);
  assert.match(schema, /ALTER TABLE anime_data\.scenes ADD COLUMN IF NOT EXISTS transition_out text;/);
  assert.match(schema, /ALTER TABLE anime_data\.clips ADD COLUMN IF NOT EXISTS transition_in text;/);
  assert.match(schema, /ALTER TABLE anime_data\.clips ADD COLUMN IF NOT EXISTS transition_out text;/);
  assert.match(schema, /INSERT INTO anime_data\.schema_migrations \(version\) VALUES \(5\)/);
});

test('WF-02 prompt and validator enforce the explicit VFX contract', () => {
  const workflow = readJson('n8n-workflows/storywf02.json');
  const promptCode = findNode(workflow, 'Stage 1 Parser & Stage 2 Prompt Builder');
  const validatorCode = findNode(workflow, 'Output Validator, Rule 37 & JSON Sanitizer');

  assert.match(promptCode, /VFX_CONTRACT:/);
  assert.match(promptCode, /transition_in, transition_out, camera_json/);
  for (const transition of allowedTransitions) {
    assert.ok(promptCode.includes(transition), `Stage-2 prompt missing transition: ${transition}`);
  }

  assert.match(validatorCode, /const ALLOWED_TRANSITIONS = new Set\(\[/);
  assert.match(validatorCode, /function normalizeTransition\(value\)/);
  assert.match(validatorCode, /function normalizeCameraJson\(value\)/);
  assert.match(validatorCode, /transition_in, transition_out, camera_json, routing_type/);
  assert.match(validatorCode, /transition_in: cleanScene\.transition_in/);
  assert.match(validatorCode, /transition_out: cleanScene\.transition_out/);
  assert.match(validatorCode, /camera_json: cleanScene\.camera_json/);
  assert.match(validatorCode, /CPU fallback will apply/);
  for (const key of cameraKeys) {
    assert.ok(validatorCode.includes(key), `WF-02 validator missing camera key: ${key}`);
  }
});

test('WF-03 passes explicit VFX fields through to the CPU render payload', () => {
  const workflow = readJson('n8n-workflows/storywf03.json');
  const assemblyCode = findNode(workflow, 'Audio Selector (3-Tier Fallback) & Scene Merge Gate');
  const dispatch = workflow.nodes.find((node) => node.name === 'Branch F: GitHub CPU FFmpeg Assembly & Audio Mixing');

  assert.ok(dispatch, 'missing CPU dispatch node');
  assert.match(dispatch.parameters.jsonBody, /\/v1\/ffmpeg\/render-episode/);
  assert.match(dispatch.parameters.jsonBody, /ffmpeg_cpu_payload/);
  assert.match(assemblyCode, /emotion: sc\.emotion \|\| null/);
  assert.match(assemblyCode, /visual_medium: sc\.visual_medium \|\| base\.visual_medium \|\| null/);
  assert.match(assemblyCode, /transition_in: sc\.transition_in \?\? null/);
  assert.match(assemblyCode, /transition_out: sc\.transition_out \?\? null/);
  assert.match(assemblyCode, /camera_json: sc\.camera_json \|\| null/);
  assert.match(assemblyCode, /scenes_manifest: sceneAssemblyManifest/);
});
