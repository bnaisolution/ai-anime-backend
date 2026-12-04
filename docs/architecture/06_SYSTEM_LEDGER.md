# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-12-04 Current Snapshot
- Batch 1 (P0) complete: duration contract + A/V sync, real shot-level assembly, camera_json choreography, Git hygiene. Tracker: `docs/VIMAX_UPGRADE_TRACKER.md`.
- Commits: `ai-backend` `9224371` (live fixes + tracker), `78d9e9b` (merge `f6fdfaf`), `c3264c5` (WF-03 shot/duration payload); `ai-cpu-worker` `a77f804` (shot assembly + duration + camera zoom/pan).
- WF-03 live `s4RGuFSDlevgD5nC`: active=1, 56 nodes, 0 param diffs vs repo; imported then published with `n8n publish:workflow` and restarted (regular mode rejects `--activeState=fromJson`).
- CPU worker now: computes scene duration from `shot_manifest` sum; extends visual to voice (cap `MAX_SCENE_EXTENSION_SEC=60`) before atempo; final mux `-shortest`; reports `planned/actual/av_drift/shots_rendered`; renders per-shot segments when `shot_level_assembly`.
- Local synthetic proof (no Kaggle/render trigger): 2 scenes x 3 shots -> `shots_rendered=6`; 9s voice vs 5s planned -> shots `3.66/3.66/1.83`; final video `14.166667s`, audio `14.151s`, `av_drift=0.0157`, `PASS`; camera pan filter emitted.
- Verification: `pytest -q` 62 passed; `npm run build` exit 0; backend `/health` 200; n8n `/healthz` 200.
- S1E1 `6414c9e0-7413-490b-bf09-c7bb73f47a60` remains previous 70s master (`MIXED`, `qc_status=PENDING`); no new episode/batch/render created.
- Kaggle GPU session state unchanged by this batch; no GPU ensure/push performed.

## Constraints
- Never force push, print secrets, or modify unrelated dirty files/containers.
- Never build Android/JVM locally; never inspect/modify AI Assistant or AI App Factory.
- No new episode/batch/render without user approval; do not trigger Kaggle/WF-03 for config-only batches.

## Pending / Next Steps
1. Batch 2 (P1): Kaggle GPU memory sequencing (unload SDXL before AnimateDiff), enable IP-Adapter reference wiring, restore MuseTalk/LivePortrait inference + preflight paths.
2. After Batch 2: rerun a real WF-03 render only with explicit user approval; verify 300s target, A/V drift, and per-shot artifacts from `output_media`.
3. Batch 3 (P2): photoreal checkpoint + `KEYFRAME_CANDIDATES=3` scoring, SFX autofetch, VFX CUT/transition cap polish.
