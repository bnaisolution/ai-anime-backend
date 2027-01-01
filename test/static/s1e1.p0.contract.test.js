'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
function read(relative) { return fs.readFileSync(path.join(root, relative), 'utf8'); }
function workflow(name) { return JSON.parse(read(`n8n-workflows/${name}`)); }
function node(workflowJson, name) { return workflowJson.nodes.find((item) => item.name === name); }

test('WF-02 requires the runtime contract and fails closed on strict gates', () => {
  const wf = workflow('storywf02.json');
  const normalize = node(wf, 'Normalize Input & Lock SAVE Mode');
  const context = node(wf, 'Context Assembly & Prompt Constructor');
  const parser = node(wf, 'Stage 1 Parser & Stage 2 Prompt Builder');
  const validator = node(wf, 'Output Validator, Rule 37 & JSON Sanitizer');
  assert.match(normalize.parameters.jsCode, /RUNTIME_CONTRACT_MISSING/);
  assert.match(normalize.parameters.jsCode, /EPISODE_DURATION_MISSING/);
  for (const code of ['STAGE1_TPM_EXCEEDED', 'STAGE1_BEAT_COUNT_LOW', 'STAGE1_WORD_COUNT_LOW']) {
    assert.match(parser.parameters.jsCode, new RegExp(code));
  }
  assert.doesNotMatch(normalize.parameters.jsCode, /episode_duration_min \|\| 24/);
  for (const target of [context, parser]) {
    assert.doesNotMatch(target.parameters.jsCode, /episode_duration_min \|\| 24/);
    assert.doesNotMatch(target.parameters.jsCode, /Math\.max\(60,\s*Number\(ctx\.series_config\.episode_duration_min/);
    assert.match(target.parameters.jsCode, /EPISODE_DURATION_MISSING/);
  }
  assert.match(context.parameters.jsCode, /const __targetMin = __targetMinRaw;/);
  assert.match(parser.parameters.jsCode, /const __targetMin = __targetMinRaw;/);
  assert.match(validator.parameters.jsCode, /S1E1_STRICT_GATE_FAILED/);
  assert.match(validator.parameters.jsCode, /STAGE2_SCENE_ROUTER_FAILED/);
  assert.doesNotMatch(validator.parameters.jsCode, /rawScenes = \(stage1\.beats/);
  assert.match(validator.parameters.jsCode, /beat_count: __beatCount/);
  assert.match(validator.parameters.jsCode, /updated_at: new Date\(\)\.toISOString\(\)/);
  assert.match(read('src/modules/anime/internal/workflowGateway.llm.ts'), /LLM provider is required/);
});

test('WF-02 emits terminal scene-plan callbacks', () => {
  const wf = workflow('storywf02.json');
  const success = node(wf, 'Backend: Success Callback');
  const error = node(wf, 'Backend: Error Callback');
  assert.equal(success.executeOnce, true);
  assert.equal(error.executeOnce, true);
  assert.match(success.parameters.jsonBody, /completion_scope: "SCENE_PLAN_ONLY"/);
  assert.match(success.parameters.jsonBody, /terminal: true/);
  assert.match(error.parameters.jsonBody, /completion_scope: "SCENE_PLAN_ONLY"/);
});

test('WF-03 fetches once and emits one terminal episode callback', () => {
  const wf = workflow('storywf03.json');
  for (const name of [
    'Normalize Input & Enforce SAVE Mode',
    'Supabase: Worker Health & Session Gate',
    'Supabase: Fetch Episode Scenes',
    'Supabase: Fetch Clips & Checkpoints',
    'Supabase: Fetch Characters & DNA',
    'Supabase: Fetch Scene Library Cache',
    'Supabase: Fetch Motion Library Cache',
    'Supabase: Fetch BGM Library',
    'Supabase: Fetch SFX Library',
    'Cache Evaluator & Stage Resolver',
  ]) {
    assert.equal(node(wf, name).executeOnce, true, `${name} must execute once`);
  }
  const cache = node(wf, 'Cache Evaluator & Stage Resolver');
  assert.match(cache.parameters.jsCode, /\$\(nodeName\)\.all\(\)/);
  assert.doesNotMatch(cache.parameters.jsCode, /\$\(nodeName\)\.first\(\)\.json/);
  assert.match(cache.parameters.jsCode, /SCENE_MANIFEST_MISSING/);
  assert.doesNotMatch(cache.parameters.jsCode, /LOC_001_DEFAULT/);
  assert.ok(node(wf, 'Split In Batches (One Scene)'));
  const split = node(wf, 'Split In Batches (One Scene)');
  assert.equal(split.parameters.batchSize, 1);
  for (const name of ['Backend: Success Callback', 'Backend: Error Callback']) {
    const callback = node(wf, name);
    assert.equal(callback.executeOnce, true);
    assert.match(callback.parameters.jsonBody, /completion_scope: "EPISODE"/);
    assert.match(callback.parameters.jsonBody, /terminal: true/);
  }
});

test('backend blocks production success without media and bounds LLM batch dispatch', () => {
  const supervisor = read('src/modules/anime/supervisor/supervisor.service.ts');
  assert.match(supervisor, /COMMAND_SUCCESS_BLOCKED_NO_MEDIA/);
  assert.match(supervisor, /OUTPUT_MEDIA_MISSING/);
  assert.match(supervisor, /SCENE_PLAN_ONLY/);
  const gateway = read('src/modules/anime/internal/workflowGateway.routes.ts');
  assert.match(gateway, /batch_mode/);
  assert.match(gateway, /mapWithConcurrency/);
  assert.match(gateway, /QUOTA_DEFERRED/);
  assert.match(gateway, /response\.status === 413/);
  assert.match(gateway, /resolveLlmBatchPolicy/);
  assert.match(gateway, /llmBackoffDelayMs/);
  assert.match(gateway, /response\.status === 429 \|\| response\.status === 503/);
  assert.match(gateway, /policy\.interActDelayMs/);
  assert.match(gateway, /finish_reason/);
  assert.match(gateway, /x-ratelimit-reset-tokens/);
  assert.match(gateway, /parseRateLimitResetMs/);
  assert.match(gateway, /parseRetryAfterMs/);
});

test('WF-02 Stage-1 uses act-wise batching with explicit output budget', () => {
  const wf = workflow('storywf02.json');
  const context = node(wf, 'Context Assembly & Prompt Constructor');
  const stage1a = node(wf, 'Stage 1A: Groq Outline & Script Writer');
  const stage1b = node(wf, 'Stage 1B: Gemini Fallback Script Writer');
  assert.match(context.parameters.jsCode, /batch_mode: 'acts'/);
  assert.match(context.parameters.jsCode, /batch_policy: stage1BatchPolicy/);
  assert.match(context.parameters.jsCode, /inter_act_delay_ms: 12000/);
  assert.match(context.parameters.jsCode, /max_attempts: 5/);
  assert.match(context.parameters.jsCode, /max_tokens: 8192/);
  assert.match(context.parameters.jsCode, /stage1Batch/);
  assert.match(context.parameters.jsCode, /stage1FallbackBatch/);
  assert.doesNotMatch(context.parameters.jsCode, /max_tokens: 8192, response_format: \{ type: 'json_object' \}, messages: \[ \{ role: 'system', content: stage1SystemFor/);
  assert.match(context.parameters.jsCode, /JSON\.stringify\(seriesConfig\)\.slice\(0, 1600\)/);
  assert.match(context.parameters.jsCode, /__beatsPerActLow/);
  assert.match(context.parameters.jsCode, /__wordsPerActLow/);
  assert.equal(stage1a.parameters.options.timeout, 600000);
  assert.equal(stage1b.parameters.options.timeout, 600000);
  const repairBuilder = node(wf, 'Stage 1C Repair Request Builder');
  const repairHttp = node(wf, 'Stage 1C: Expand Short Acts');
  assert.match(repairBuilder.parameters.jsCode, /llm_stage1_repair_request_body/);
  assert.match(repairBuilder.parameters.jsCode, /batch_mode: 'acts'/);
  assert.match(repairBuilder.parameters.jsCode, /inter_act_delay_ms: 5000/);
  assert.match(repairHttp.parameters.jsonBody, /llm_stage1_repair_request_body/);
  assert.equal(repairHttp.parameters.options.timeout, 600000);
  const restoreBeats = node(wf, 'Stage 1C Restore Beats');
  assert.match(restoreBeats.parameters.jsCode, /originalActs\[index\]\?\.beat_orders/);
  assert.match(restoreBeats.parameters.jsCode, /STAGE1_REPAIR_BEAT_RESTORE_FAILED/);
  assert.match(restoreBeats.parameters.jsCode, /__trimActText/);
  assert.match(restoreBeats.parameters.jsCode, /script_word_count/);
  const repairRequest = node(wf, 'Stage 1C Repair Request Builder');
  assert.doesNotMatch(repairRequest.parameters.jsCode, /Math\.max\(500/);
  assert.match(repairRequest.parameters.jsCode, /wordRange\[0\] \/ acts\.length/);
  const parser = node(wf, 'Stage 1 Parser & Stage 2 Prompt Builder');
  assert.match(parser.parameters.jsCode, /Every speaking voice_text must be 40-55 words and unique/);
  assert.ok(!wf.nodes.some((item) => item.name === 'Stage 2A: Groq Section 14A Scene Router'));
  assert.ok(!wf.nodes.some((item) => item.name === 'If Stage 2 Groq Failed'));
  const stage2 = node(wf, 'Stage 2: Gemini Scene Router');
  assert.match(stage2.parameters.jsonBody, /llm_stage2_request_body/);
  assert.ok(!parser.parameters.jsCode.slice(parser.parameters.jsCode.indexOf('const __stage2Messages')).includes("provider: 'groq'"));
  const enrichBuilder = node(wf, 'Stage 2 Enrich Request Builder');
  const enrichHttp = node(wf, 'Stage 2 Dialogue Enrichment');
  assert.match(enrichBuilder.parameters.jsCode, /batch_mode: 'scenes_merge'/);
  assert.match(enrichBuilder.parameters.jsCode, /shortScenes/);
  assert.match(enrichBuilder.parameters.jsCode, /stage2_enrich_needed: false/);
  assert.match(enrichBuilder.parameters.jsCode, /stage2_enrich_needed: true/);
  assert.match(enrichBuilder.parameters.jsCode, /Do not copy, recycle, or repeat lines across scenes/);
  const enrichIf = node(wf, 'If Stage 2 Enrich Needed');
  assert.match(enrichIf.parameters.conditions.boolean[0].value1, /stage2_enrich_needed/);
  assert.equal(enrichIf.parameters.conditions.boolean[0].value2, true);
  assert.equal(wf.connections['Stage 2 Enrich Request Builder'].main[0][0].node, 'If Stage 2 Enrich Needed');
  assert.equal(wf.connections['If Stage 2 Enrich Needed'].main[1][0].node, 'Output Validator, Rule 37 & JSON Sanitizer');
  assert.match(enrichHttp.parameters.jsonBody, /llm_stage2_enrich_request_body/);
  assert.equal(enrichHttp.parameters.options.timeout, 600000);
  const codeNodes = wf.nodes.filter((item) => item.type === 'n8n-nodes-base.code');
  assert.ok(codeNodes.every((item) => !item.parameters.jsCode.includes('pool[cursor % pool.length]')));
  assert.ok(codeNodes.every((item) => !item.parameters.jsCode.includes('durationDelta')));
});

test('P0 migration and rollback exist', () => {
  for (const migration of [
    'supabase/migrations/023_s1e1_integrity.sql',
    'supabase/migrations/023_s1e1_integrity_rollback.sql',
  ]) {
    assert.ok(fs.existsSync(path.join(root, migration)), `${migration} must exist`);
  }
  assert.match(read('supabase/migrations/023_s1e1_integrity.sql'), /beat_count/);
  assert.match(read('supabase/migrations/023_s1e1_integrity.sql'), /target_duration_sec/);
});
