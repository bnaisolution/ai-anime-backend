# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-12-04 Current Snapshot
- Batch 1 (P0) complete: duration contract + A/V sync, real shot-level assembly, camera_json choreography, Git hygiene. Tracker: `docs/VIMAX_UPGRADE_TRACKER.md`.
- Batch 2 (P1) complete: GPU1 animation memory offload/preflight/reset, IP-Adapter identity telemetry + env enable, MuseTalk/LivePortrait pinned runtime bootstrap + health preflight.
- Commits: `ai-backend` `2a6d845` (Batch 2), `1eaeb91` (Batch 1 docs), `c3264c5` (WF-03 payload), `78d9e9b` (merge), `9224371` (live fixes); `ai-cpu-worker` `a77f804` (shot assembly + camera zoom/pan).
- Deployed image `anime-backend:2a6d845`; container `ai-backend` recreated on `ec2-user_default` with `backend` alias, `--env-file .env`, `127.0.0.1:3000`; backend `/health=200`; `ENABLE_SDXL_IP_ADAPTER=true` inside container.
- WF-03 live `s4RGuFSDlevgD5nC`: active=1, 56 nodes, 0 param diffs vs repo; regular mode needs import -> `n8n publish:workflow --id=...` -> restart (not `--activeState=fromJson`).
- CPU worker capability (unchanged): scene duration from `shot_manifest`; visual extended to voice (cap `MAX_SCENE_EXTENSION_SEC=60`); `-shortest` mux; reports `planned/actual/av_drift/shots_rendered`; per-shot segments when `shot_level_assembly`.
- Batch 1 local synthetic proof (no Kaggle/render): 2 scenes x 3 shots -> `shots_rendered=6`; video `14.166667s`, audio `14.151s`, `av_drift=0.0157`, `PASS`; camera pan emitted; `pytest -q` 62 passed.
- Batch 2 verification: embedded Python `py_compile` OK; `npm run build` exit 0; `npm run test:safe` 267/268 (sole failure is pre-existing `.env` `AI_TPM_BUDGET=120000`; low-TPM test passes 4/4 with `AI_TPM_BUDGET=6000`); no Kaggle push/render triggered.
- S1E1 `6414c9e0-7413-490b-bf09-c7bb73f47a60` remains previous 70s master (`MIXED`, `qc_status=PENDING`); no new episode/batch/render created.
- Kaggle GPU session unchanged; worker `/health` fields will populate only after the next approved Kaggle worker start.

## Constraints
- Never force push, print secrets, or modify unrelated dirty files/containers.
- Never build Android/JVM locally; never inspect/modify AI Assistant or AI App Factory.
- No new episode/batch/render without user approval; do not trigger Kaggle/WF-03 for config-only batches.

## Pending / Next Steps
1. With explicit approval, start one Kaggle worker and verify `/health`: `sdxl_device`, `animatediff_device`, `ip_adapter_used`, `animation_memory_error`, `musetalk_ready`, `liveportrait_ready`.
2. Then run one real WF-03 render; verify 300s target, A/V drift, per-shot artifacts, and non-empty `ip_adapter_error` only on real failure.
3. Batch 3 (P2): photoreal checkpoint + `KEYFRAME_CANDIDATES=3`, SFX autofetch, VFX CUT/transition cap polish.
