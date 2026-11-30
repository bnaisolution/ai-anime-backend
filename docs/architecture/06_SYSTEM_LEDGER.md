# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-11-30 Current Snapshot
- Worktree `/tmp/opencode/backend-main-merge` on `opencode/main-sync-backend`; code commit `9bbbaf3`, docs commits `80e20f8` and `3b5a6ec`.
- Primary backend stays on `feat/p1-wiring` @ `8349ab6`; dirty files preserved. CPU primary stays on `remediation/2026-11-23` @ `093d921`; dirty files preserved. CPU `origin/main` `fe667671`.
- Live backend image `anime-backend:9bbbaf3`, container id `cc3fd861168b`, network `ec2-user_default`, alias `backend`, restart `unless-stopped`; `/health` returned `200 {"status":"ok"}`.
- Live WF03 `s4RGuFSDlevgD5nC`: active=true, hash `1ccafba2897a`, nodes=55. Before import hash was `219eb4ae050d`; backup `/tmp/opencode/wf03-before-p2-import.json`.
- Live WF11 `baRqhI9JSob9m5oD`: active=true, hash `70a4142d49aa`, nodes=18. Before import hash was `d9599a1eccac`; backup `/tmp/opencode/wf11-before-p2-import.json`.
- WF11 advanced QC flags are unset in the n8n container: `QC_ADVANCED_ENABLED`, `QC_AUDIO_CHECK_ENABLED`, `QC_VISUAL_CHECK_ENABLED`, `QC_CONTINUITY_CHECK_ENABLED`. Advanced QC remains default off.
- Kaggle kernel `neerajbehra/anime-gpu-worker-primary` remains `queued` (HTTP 200, no failureMessage); `kaggle_sessions.status=starting`, `api_endpoint=null`. No Stage 3 trigger after `e38bbad`.
- Validation: build green; `test:safe` 116/116 + 197/197; `test:regression` 22/22; P2 unit 5/5; WF03/WF11 embedded code compiles.
- Validation symlinks: `/tmp/opencode/backend-main-merge/node_modules`, `/tmp/opencode/ai-anime-android`, `/tmp/opencode/ai-cpu-worker`, `/tmp/opencode/anime-cpu-worker`. `node_modules` is untracked; never stage it.
- No secret values printed; no new episode, batch, render, duplicate GPU launch, or ViMax execution started.

## Runtime Evidence
- WF02 dry execution `136545`: `script_words=257`, `scene_count=3`, `can_proceed=true`; command stayed `QUEUED`, episode `SCENE_PLAN_READY`, clips=0.
- Stage 3 execution `136560` failed `SVARA_DEPS_MISSING`; `136562` failed `SVARA_EMPTY_AUDIO`. `e38bbad` canonical Svara/SNAC fix is deployed but runtime-unverified because no healthy GPU endpoint exists.

## Stage 4/P2 Implementation
- Added default-off stage provider policy, low-cardinality stage metrics, callback/scene-count/duplicate metrics, media attempt denominator, GPU queue gauges, Prometheus alert rules, WF03 frame pass-through, and WF11 default-off advanced QC gates.
- Stage 4 code is live in backend image and both updated workflows are active in n8n.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions. Never inspect/modify AI Assistant or AI App Factory.
- Do not create a new episode, batch, or render; only re-trigger WF03 on the existing payload after a healthy GPU worker exists.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate.

## Pending / Next Steps
1. Wait for Kaggle kernel to leave `queued`; verify `api_endpoint` non-null and worker `/health` plus `/v1/tts/svara`.
2. Trigger WF03 once on the same 3-scene payload using the current active hash `1ccafba2897a`; collect Svara, CPU, VFX, callback, and Supabase evidence.
3. Report final Stage 3 runtime result and any remaining blockers.
