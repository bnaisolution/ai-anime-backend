'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.AUDIO_ROLLOUT_MODE = 'mms';
process.env.TTS_ENGINE_MODE = 'edge';

const H = require('../helpers/env');
const { animeFlags } = H.dist('modules/anime/config/anime.env.js');

test('invalid Phase C rollout flags fall back to the safe GPU Svara defaults', () => {
  assert.equal(animeFlags.audioRolloutMode, 'gpu_primary');
  assert.equal(animeFlags.ttsEngineMode, 'svara');
});
