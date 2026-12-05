# SYSTEM STATE LEDGER (Single Source of Truth)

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
