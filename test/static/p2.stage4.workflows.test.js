'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const workflowsDir = path.join(root, 'n8n-workflows');

function load(name) {
  const filePath = path.join(workflowsDir, name);
  const raw = fs.readFileSync(filePath, 'utf8');
  return { raw, workflow: JSON.parse(raw) };
}

function nodeByName(workflow, name) {
  const node = workflow.nodes.find((candidate) => candidate.name === name);
  assert.ok(node, `missing node: ${name}`);
  return node;
}

test('WF-03 scene manifest passes first/last frame URLs without GPU interpolation', () => {
  const { workflow } = load('storywf03.json');
  assert.equal(workflow.nodes.length, 56);
  const selector = nodeByName(workflow, 'Audio Selector (3-Tier Fallback) & Scene Merge Gate');
  assert.equal(selector.id, 'aea83634-e2aa-450d-bd71-926f4db5effd');
  const code = selector.parameters.jsCode;
  assert.match(code, /sceneAssemblyManifest\.push\(\{/);
  assert.match(code, /first_frame_url:\s*sc\.first_frame_url\s*\|\|\s*null/);
  assert.match(code, /last_frame_url:\s*sc\.last_frame_url\s*\|\|\s*null/);
  assert.doesNotMatch(code, /viMaxInterpolate|GPU_VFX_INTERPOLATION|interpolat/i);
});

test('WF-11 advanced QC gates are default off and inspect explicit fields only', () => {
  const { workflow } = load('Storywf11.json');
  assert.equal(workflow.nodes.length, 18);
  const inspector = nodeByName(workflow, 'Automated QC Inspector');
  assert.equal(inspector.id, 'b93e8586-34d7-4a33-a9a2-7e68c8aba4bb');
  const code = inspector.parameters.jsCode;

  for (const flag of ['QC_ADVANCED_ENABLED', 'QC_AUDIO_CHECK_ENABLED', 'QC_VISUAL_CHECK_ENABLED', 'QC_CONTINUITY_CHECK_ENABLED']) {
    assert.match(code, new RegExp(`\\$env\\.${flag}`), `${flag} must be read from n8n env`);
  }
  assert.match(code, /__advancedEnabled\s*=\s*__qcFlagTruthy\(\$env\.QC_ADVANCED_ENABLED\)/);
  assert.match(code, /__audioCheckEnabled\s*=\s*__advancedEnabled\s*&&\s*__qcFlagTruthy\(\$env\.QC_AUDIO_CHECK_ENABLED\)/);
  assert.match(code, /__visualCheckEnabled\s*=\s*__advancedEnabled\s*&&\s*__qcFlagTruthy\(\$env\.QC_VISUAL_CHECK_ENABLED\)/);
  assert.match(code, /__continuityCheckEnabled\s*=\s*__advancedEnabled\s*&&\s*__qcFlagTruthy\(\$env\.QC_CONTINUITY_CHECK_ENABLED\)/);
  for (const gate of ['__audioCheckEnabled', '__visualCheckEnabled', '__continuityCheckEnabled']) {
    assert.match(code, new RegExp(`if \\(${gate}\\)`), `${gate} must guard its checks`);
  }

  for (const field of [
    'outputMedia.audio_stats', 'audioStats.integrated_lufs', 'audioStats.I', 'audioStats.lufs',
    'audioStats.true_peak_dbtp', 'audioStats.sample_peak_dbfs', 'audioStats.clipping_detected',
    'outputMedia.visual_qc', 'visualQc.black_frame_detected', 'visualQc.frozen_frame_detected',
    'visualQc.subtitle_sync_delta_sec', 'scene_state_json', 'camera_json', 'continuity_json',
    'shot_manifest', 'continuity_violation', 'state_mismatch', 'unexplained_state_change'
  ]) {
    assert.ok(code.includes(field), `missing explicit QC field: ${field}`);
  }
  assert.match(code, /integratedLufs < -19 \|\| integratedLufs > -13/);
  assert.match(code, /truePeakDbtp > -1\.0/);
  assert.match(code, /subtitleSyncDelta > 2/);
  assert.match(code, /clipping_detected === true/);
  assert.match(code, /black_frame_detected === true/);
  assert.match(code, /frozen_frame_detected === true/);
  assert.match(code, /continuity_violation === true/);
  assert.match(code, /state_mismatch === true/);
  assert.match(code, /unexplained_state_change === true/);

  assert.match(code, /SKIP_QC/);
  assert.match(code, /__applySafeAutoApprove/);
  assert.match(code, /QC_REJECTED_AUTO_HEAL/);
  assert.doesNotMatch(code, /viMaxInterpolate|GPU_VFX_INTERPOLATION|interpolat/i);
});

test('canonical StoryWF workflow count remains 14', () => {
  const names = fs.readdirSync(workflowsDir).filter((name) => /^storywf/i.test(name) && name.toLowerCase().endsWith('.json'));
  assert.equal(names.length, 14);
});

test('workflow JSON parses and embedded code strings compile', () => {
  for (const name of ['storywf03.json', 'Storywf11.json']) {
    const { raw, workflow } = load(name);
    assert.ok(Array.isArray(workflow.nodes));
    assert.doesNotMatch(raw, /viMaxInterpolate|GPU_VFX_INTERPOLATION|interpolat/i);
    let compiled = 0;
    for (const node of workflow.nodes) {
      for (const [key, value] of Object.entries(node.parameters || {})) {
        if (key !== 'jsCode' && key !== 'code') continue;
        if (typeof value !== 'string' || value.trim() === '') continue;
        assert.doesNotThrow(
          () => new Function(`return (async () => {\n${value}\n})`),
          `${name}:${node.name}:${key} must compile`
        );
        compiled += 1;
      }
    }
    assert.ok(compiled > 0, `${name} has embedded code`);
  }
});
