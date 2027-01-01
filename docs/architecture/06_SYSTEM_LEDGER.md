# SYSTEM STATE LEDGER (Single Source of Truth)

## 2027-01-01 Batch 1 Local Changes (Uncommitted)
- Scope: local edits only in `ai-backend` and `ai-cpu-worker`; no commit, push, live n8n overwrite, DB migration, or Kaggle/GPU action.
- WF-03 (56 nodes): Audio Selector now optionally POSTs `/v1/anime/internal/audio/fetch-on-miss` before CPU dispatch; best-effort, max 16 unique misses, HTTPS + license allowlist, fallback candidates rejected, `audio_fetch_summary` emitted. Uses the existing Code node; no node-count change.
- WF-02 (33 nodes): Context/Parser now throw `EPISODE_DURATION_MISSING`; residual `|| 24` duration fallbacks removed.
- CPU worker: removed MMS/VITS, `/v1/tts/supertonic`, and `DEV_TEST`; `/v1/tts/svara` requires `SVARA_ENGINE_MODE=FULL_LLM` and Hindi, else fail closed. Health reports `SVARA_ONLY`/`TTS_DISABLED_FAIL_CLOSED` and `tts_ready`.
- Verification: backend build exit 0; backend `test:safe` with local test overrides `AI_TPM_BUDGET=6000 AUTH_INTERNAL_JWT_ENABLED=true ANIME_BYOD_ENABLED=false ANIME_BYOD_FIRST_ENABLED=false` -> 268/268 unit, 116/116 routes, 198/199 static (only pre-existing Android `SceneDto.scene_state_json`), total 582/583.
- CPU `pytest`: 67 passed. Local `.env` production-like flags otherwise cause unrelated unit/route failures; tests were run with the overrides above.
- Batch 2 live GPU/Kaggle work not started; requires explicit approval.

## 2026-12-05 Current Snapshot
- Batches 1-3 complete; tracker `docs/VIMAX_UPGRADE_TRACKER.md` has evidence and commit hashes.
- Batch 3 code: `ai-backend` `ca5e8e1`; `ai-cpu-worker` `e9b3147`; Batch 2 docs `0922016`, code `2a6d845`.
- Deployed image `anime-backend:ca5e8e1`; container `ai-backend` on `ec2-user_default` with `backend` alias, `--env-file .env`, `127.0.0.1:3000`; `/health=200`.
- Keyframe candidates: `KEYFRAME_CANDIDATE_COUNT=3`, scored 1-3 candidates, selected best; optional CLIP off by default.
- Photoreal routing: `REAL_HUMAN`/`LIVE_ACTION` use `REAL_HUMAN_SDXL_MODEL` when set; safe lightning fallback + `sdxl_model_used`/`sdxl_routing_error` telemetry.
- WF-02 `sfx_hints`: planner emits snake_case cues; validator derives non-empty scene + shot hints; audio flags enabled in `.env`.
- VFX: explicit CUT stays hard cut, explicit FADE/WIPE survives cap; `VFX_MAX_TRANSITIONS` defaults full=8/safe=6.
- Live n8n: WF-02 `qRUdhg1PNDK2wJk6` 33 nodes active=true; WF-03 `s4RGuFSDlevgD5nC` 56 nodes active=true; 0 param/connection diffs.
- Verification: worker `pytest` 65 passed; backend build exit 0; embedded Python `py_compile` OK; `test:safe` 581/582 (only pre-existing Android `SceneDto.scene_state_json` contract gap).
- Live S1E1 validation blocked: fresh push 2026-12-04 05:40-05:52 stayed `queued`; manual session briefly `active` then `/health=502`; DB now `stopped`, `api_endpoint=null`, `last_ping=2026-12-02T11:19:50Z`, kernel `queued`; 4-min poll 2026-12-05 00:52 still no endpoint. No WF-03/render triggered.
- S1E1 `6414c9e0-7413-490b-bf09-c7bb73f47a60` unchanged: previous 70s master (`MIXED`, `qc_status=PENDING`), 14/14 clips `COMPLETED` with image/audio/video; episode `updated_at=2026-12-02T13:05:04Z`.

## Constraints
- Never force push, print secrets, or modify unrelated dirty files/containers.
- Never build Android/JVM locally; never inspect/modify AI Assistant or AI App Factory.
- No new episode/batch/render without user approval; keep `/tmp` above 500MB.

## Pending / Next Steps
1. User must start/refresh the manual interactive Kaggle T4x2 session; do not push/restart/`ensureKaggleWorkerForUser()`. Wait for `api_endpoint` and `/health`.
2. Then record preflight, trigger WF-03 SAVE for S1E1, and verify 300s target, A/V drift, shot artifacts, SFX, and photoreal telemetry. WF-03 has no `force_regenerate`; it reuses checkpointed clips unless a stage reset is explicitly approved.
