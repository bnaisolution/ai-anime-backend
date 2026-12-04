'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');

const { applyMemoryBudget } = H.dist('modules/anime/intelligence/memory.service.js');
const { resolveKeyframeCandidateCount, selectKeyframeCandidate } = H.dist('modules/anime/infrastructure/infrastructure.routes.js');
const { resolveGroqStage1ModelFallback } = H.dist('modules/anime/internal/workflowGateway.routes.js');

test('applyMemoryBudget truncates rows to the configured token budget', () => {
  const rows = [
    { id: 'a', content: 'x'.repeat(40) },
    { id: 'b', content: 'y'.repeat(40) },
  ];
  const out = applyMemoryBudget(rows, 5);
  assert.equal(out.length, 1);
  assert.equal(out[0].content.length, 20);
  assert.equal(out[0].memory_budget_truncated, true);
});

test('applyMemoryBudget preserves rows that already fit the budget', () => {
  const rows = [{ id: 'a', content: 'short memory' }];
  assert.deepEqual(applyMemoryBudget(rows, 1200), rows);
  assert.deepEqual(applyMemoryBudget(rows, 0), []);
  assert.deepEqual(applyMemoryBudget([], 1200), []);
});

test('resolveKeyframeCandidateCount supports up to three configurable candidates', () => {
  assert.equal(resolveKeyframeCandidateCount(2, true), 2);
  assert.equal(resolveKeyframeCandidateCount('2', true), 2);
  assert.equal(resolveKeyframeCandidateCount(3, true), 3);
  assert.equal(resolveKeyframeCandidateCount(5, true), 3);
  assert.equal(resolveKeyframeCandidateCount(1, true), 1);
  assert.equal(resolveKeyframeCandidateCount(2, false), 1);
  assert.equal(resolveKeyframeCandidateCount(undefined, true), 2);
  assert.equal(resolveKeyframeCandidateCount(undefined, true, 3), 3);
});

test('selectKeyframeCandidate picks the highest scoring candidate', () => {
  const candidates = [
    { id: 'a', score: 0.2 },
    { id: 'b', score: 0.9 },
    { id: 'c', score: 0.5 },
  ];
  assert.equal(selectKeyframeCandidate(candidates, (candidate) => candidate.score)?.id, 'b');
  assert.equal(selectKeyframeCandidate([], () => 1), null);
});

test('resolveGroqStage1ModelFallback switches only on long Groq acts quota resets', () => {
  const base = {
    provider: 'groq',
    batchMode: 'acts',
    status: 429,
    retryAfterMs: 120000,
    currentModel: 'openai/gpt-oss-120b',
    fallbackModel: 'llama-3.3-70b-versatile',
  };
  assert.deepEqual(resolveGroqStage1ModelFallback(base), {
    useFallback: true,
    model: 'llama-3.3-70b-versatile',
    stripResponseFormat: true,
  });
  assert.equal(resolveGroqStage1ModelFallback({ ...base, alreadyTried: true }).useFallback, false);
  assert.equal(resolveGroqStage1ModelFallback({ ...base, retryAfterMs: 1000 }).useFallback, false);
  assert.equal(resolveGroqStage1ModelFallback({ ...base, batchMode: 'scenes' }).useFallback, false);
  assert.equal(resolveGroqStage1ModelFallback({ ...base, provider: 'gemini' }).useFallback, false);
  assert.equal(resolveGroqStage1ModelFallback({ ...base, fallbackModel: base.currentModel }).useFallback, false);
});
