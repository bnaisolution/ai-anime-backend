'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');
const { animeEnv, animeFlags } = H.dist('modules/anime/config/anime.env.js');

test('Phase C rollout flags default to GPU Svara primary', () => {
  assert.equal(animeEnv.AUDIO_ROLLOUT_MODE, 'gpu_primary');
  assert.equal(animeEnv.TTS_ENGINE_MODE, 'svara');
  assert.equal(animeFlags.audioRolloutMode, 'gpu_primary');
  assert.equal(animeFlags.ttsEngineMode, 'svara');
});
