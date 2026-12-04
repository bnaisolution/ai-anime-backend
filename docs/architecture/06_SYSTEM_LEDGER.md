# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-12-01 Current Snapshot
- S1E1 `6414c9e0-7413-490b-bf09-c7bb73f47a60` finalized: 14/14 scenes, master 70s, 5,088,152 bytes, episode `MIXED`, `qc_status=PENDING`, `output_media` set, `telegram_file_id` set.
- Duration gate: target 300s, actual 70s, delta -230s, `OUT_OF_TOLERANCE`; user approved 70s cut; manual finalization after WF-03 timed out.
- WF-03 `s4RGuFSDlevgD5nC` patched: `Cache Evaluator` uses `.all().map(i=>i.json)`; versionCounter 36; active version patched.
- Kaggle env: `KAGGLE_IDLE_SHUTDOWN_SECONDS=7200`, `KAGGLE_MAX_LIFETIME_SECONDS=21600`; `ai-backend` recreated; backup `.env.bak.before-kaggle-ttl`.
- GPU session `e17f5d17-a618-4aba-85e3-9aea511539bd` (`kaggle_story_engine`) active; endpoint `opponent-split-forth-leaders.trycloudflare.com`.
- Assembly job `16702e3e-eaaa-4a59-98e5-df546089c3da` completed 2026-12-01T17:15:26Z via GitHub worker `gh-46700191622`; 14 shots, 70s, HTTP 200.
- Worker workflow hardened: commit `ea4b636` on `anime-cpu-worker/main`; apt Acquire timeouts/retries, `DEBIAN_FRONTEND=noninteractive`, `fonts-noto-core` + `fonts-deva`.
- GitHub run `46700191622` claimed the job; prior runs `46692898835`/`46696227611` hung on apt.
- Playback verified: signed `/v1/media/telegram/<file_id>` URL HTTP 200 `video/mp4`; token 1h, not stored in repo.
- Backend live: `ai-backend` container, network `ec2-user_default`, alias `backend`, `127.0.0.1:3000`; n8n `2.43.7`.
- No backend/n8n code changes beyond approved WF-03 `unpackRows` fix; no new episode/batch created.

## Runtime Evidence
- Router `136740` success -> WF-02 `136744` success -> WF-03 `136746` error at 16:49:38 (CPU wait timeout before worker claimed job).
- WF-03 `136732` failed `TTS_WORKER_TOKEN_MISSING` (dead session); `136739` failed when old Kaggle session died.
- WF-03 `136746` produced 14/14 `VIDEO_READY` clips; `aud=1` (scene 1 voice), `mixed=0` pre-finalize.
- Manual finalize: clips `MIXED`/`COMPLETED` (14), episode `MIXED`/`PENDING`, episode_states `MIXED`, audit_log `PRODUCTION_COMPLETE` (`manual:16702e3e...`).

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions. Never inspect/modify AI Assistant or AI App Factory.
- No new episode/batch/render unless user approves; 300s cut requires scene-plan change or clip looping.

## Pending / Next Steps
1. If a true 300s cut is required: adjust scene plan/durations (14x~21.4s loop or ~60 scenes) and re-run WF-03; current 70s cut is delivered.
2. Optionally re-mint playback URL on demand (1h TTL); final video file id is in `episodes.telegram_file_id`.
3. Consider fixing WF-03 wait timeout and duration gate behavior (workflow change requires approval).
