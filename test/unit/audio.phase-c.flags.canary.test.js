'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.AUDIO_ROLLOUT_MODE = 'canary';
process.env.TTS_ENGINE_MODE = 'svara';

const H = require('../helpers/env');
const { animeFlags } = H.dist('modules/anime/config/anime.env.js');

test('Phase C canary rollout mode is accepted without enabling any CPU TTS fallback', () => {
  assert.equal(animeFlags.audioRolloutMode, 'canary');
  assert.equal(animeFlags.ttsEngineMode, 'svara');
});
