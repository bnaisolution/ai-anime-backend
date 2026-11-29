'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const wf02 = require('../../n8n-workflows/storywf02.json');
const wf03 = require('../../n8n-workflows/storywf03.json');
const wf11 = require('../../n8n-workflows/Storywf11.json');

function codeFor(workflow, name) {
  const node = workflow.nodes.find((entry) => entry.name === name);
  assert.ok(node, `missing node: ${name}`);
  return node.parameters.jsCode;
}

test('WF-02 carries project format, language, season context, and target episode count', () => {
  const normalize = codeFor(wf02, 'Normalize Input & Lock SAVE Mode');
  assert.match(normalize, /project_format/);
  assert.match(normalize, /languageName/);
  assert.match(normalize, /target_episode_count/);

  const context = codeFor(wf02, 'Context Assembly & Prompt Constructor');
  assert.match(context, /PROJECT FORMAT RULES/);
  assert.match(context, /Dialogue Language/);
  assert.match(context, /seasonContextText/);
  assert.doesNotMatch(context, /Write a complete Hindi\/Hinglish episode/);

  const stage2 = codeFor(wf02, 'Stage 1 Parser & Stage 2 Prompt Builder');
  assert.match(stage2, /__stage2Context/);
  assert.match(stage2, /STAGE1_SUMMARY/);
  assert.match(stage2, /DIALOGUE_LANGUAGE/);

  const characters = wf02.nodes.find((entry) => entry.name === 'Supabase: Fetch Characters & Voice Config');
  assert.match(characters.parameters.jsonBody, /voice_config,tts_engine,reference_version/);
  const wf02Context = codeFor(wf02, 'Context Assembly & Prompt Constructor');
  assert.match(wf02Context, /tts_engine: String\(ch\.tts_engine \|\| vc\.tts_engine \|\| 'svara'\)/);
  assert.match(wf02Context, /license: String\(vc\.license \|\| 'CC0'\)/);
  const validator = codeFor(wf02, 'Output Validator, Rule 37 & JSON Sanitizer');
  assert.match(validator, /engine: 'svara', tts_engine: 'svara'/);
  assert.match(validator, /audio_engine: cleanScene\.voice_modifiers\?\.engine \|\| 'svara'/);
  assert.match(validator, /audio_license: cleanScene\.voice_modifiers\?\.license \|\| 'CC0'/);
});

test('WF-03 carries language into image and TTS requests', () => {
  const normalize = codeFor(wf03, 'Normalize Input & Enforce SAVE Mode');
  assert.match(normalize, /const language =/);
  assert.match(normalize, /project_format/);

  const cache = codeFor(wf03, 'Cache Evaluator & Stage Resolver');
  assert.match(cache, /visualDnaPrompt/);
  assert.match(cache, /identityLock/);
  assert.match(cache, /language, language_name: languageName/);

  const svara = wf03.nodes.find((entry) => entry.name === 'Branch B1: GPU Svara TTS Primary');
  assert.ok(svara, 'WF-03 GPU Svara TTS node exists');
  assert.match(svara.parameters.url, /primary_gpu_url \}\}\/v1\/tts\/svara/);
  assert.match(svara.parameters.jsonBody, /text: \$json\.voice_text/);
  assert.match(svara.parameters.jsonBody, /language: \$json\.language/);
  assert.match(svara.parameters.jsonBody, /request_id:/);
  assert.equal(wf03.nodes.some((entry) => String(entry.parameters?.url || '').includes('/v1/tts/supertonic')), false);
  assert.equal(wf03.nodes.some((entry) => String(entry.parameters?.jsonBody || '').includes("worker_kind: 'cpu'") && String(entry.parameters?.jsonBody || '').includes('/v1/tts/svara')), false);

  assert.match(cache, /AUDIO_ROLLOUT_MODE/);
  assert.match(cache, /TTS_ENGINE_MODE/);
  assert.match(cache, /requestedTtsEngine !== 'svara'/);
  assert.match(cache, /ALLOWED_TTS_LICENSE\.test\(requestedTtsLicense\)/);
  assert.match(cache, /tts_reference_hash/);
  assert.equal(wf03.nodes.some((entry) => entry.name === 'Branch B1: GitHub Svara TTS Primary'), false);

  const validated = codeFor(wf03, 'Validate Audio Integrity & Checkpoint');
  assert.match(validated, /responseEngine !== 'svara'/);
  assert.match(validated, /AUDIO_READY/);
  assert.match(validated, /tts_duration_sec/);

  const checkpoint = wf03.nodes.find((entry) => entry.name === 'Supabase: Update Checkpoint AUDIO_READY');
  assert.match(checkpoint.parameters.jsonBody, /audio_engine: 'svara'/);
  assert.match(checkpoint.parameters.jsonBody, /audio_license: \$json\.tts_license/);
  assert.match(checkpoint.parameters.jsonBody, /tts_cache_key: \$json\.tts_reference_hash/);

  assert.ok(wf03.nodes.some((entry) => entry.name === 'If Voice Continuity Log Needed'));
  const continuity = wf03.nodes.find((entry) => entry.name === 'Supabase: Insert Voice Continuity Log');
  assert.ok(continuity, 'WF-03 voice continuity writer exists');
  assert.match(continuity.parameters.jsonBody, /path: \"\/rest\/v1\/voice_continuity_log\"/);
  assert.match(continuity.parameters.jsonBody, /engine: 'svara'/);
  assert.match(continuity.parameters.jsonBody, /reference_hash: \$json\.tts_reference_hash/);

  const usage = wf03.nodes.find((entry) => entry.name === 'Supabase: Insert Audio Usage Log');
  assert.match(usage.parameters.jsonBody, /selection_reason: r\.selection_reason \|\| 'phase_c_audio_selection'/);
  assert.match(codeFor(wf03, 'Audio Selector (3-Tier Fallback) & Scene Merge Gate'), /audio_rollout_mode/);
});

test('WF-11 never auto-approves a failed QC result', () => {
  const code = codeFor(wf11, 'Automated QC Inspector');
  assert.match(code, /outObj\.qc_passed !== true/);
  assert.match(code, /__failures\.length > 0/);
  const unsafe = code.match(/qc_passed: true,[\s\S]{0,200}qc_failures: Array\.isArray\(outObj\.qc_failures\)/g) || [];
  assert.equal(unsafe.length, 0);
});
