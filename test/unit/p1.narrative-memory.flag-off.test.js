'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../helpers/env');
const { installFakeSupabase } = require('../helpers/fake-supabase');

const { animeFlags } = H.dist('modules/anime/config/anime.env.js');
const { reconcileCommand } = H.dist('modules/anime/supervisor/supervisor.service.js');

const PROJECT = '11111111-1111-4111-8111-111111111111';
const COMMAND = '22222222-2222-4222-8222-222222222222';

function install() {
  return installFakeSupabase(async (call) => {
    if (call.table === 'api_commands' && call.action === 'select') {
      return {
        data: {
          id: COMMAND,
          project_id: PROJECT,
          user_id: 'user-1',
          status: 'DISPATCHED',
          intent: 'GENERATE_EPISODE',
          payload: { episode_no: 1, season_no: 1 },
          created_at: new Date().toISOString(),
        },
        error: null,
      };
    }
    if (call.table === 'episode_states' && call.action === 'select') {
      return { data: { current_state: 'MIXED', episode_no: 1 }, error: null };
    }
    if (call.table === 'pending_actions' && call.action === 'select') return { data: [], error: null };
    if (call.table === 'episodes' && call.action === 'select') return { data: { output_media: {} }, error: null };
    return { data: null, error: null };
  }, () => ({ data: { id: COMMAND }, error: null }));
}

test('NARRATIVE_MEMORY off keeps terminal success free of memory writes', async () => {
  assert.equal(animeFlags.narrativeMemory, false);
  const { state } = install();
  const result = await reconcileCommand({
    project_id: PROJECT,
    command_id: COMMAND,
    callback_payload: {
      status: 'COMPLETED',
      terminal: true,
      completion_scope: 'EPISODE',
      wf_key: 'WF-03',
      final_video_url: 'https://cdn/master.mp4',
      duration_sec: 600,
    },
  });
  assert.equal(result.next_status, 'SUCCEEDED');
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(state.calls.some((call) => call.table === 'memory_knowledge' && call.action === 'insert'), false);
});
