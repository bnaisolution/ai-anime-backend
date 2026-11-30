# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-11-30 Current Snapshot
- Worktree `/tmp/opencode/backend-main-merge` on `opencode/main-sync-backend`; `origin/main` advanced to `9bbbaf3` with P2/Stage 4 code. Earlier Stage 3 commits: `04da642`, `245f5e2`, `e38bbad`; docs `80e20f8`.
- Primary backend stays on `feat/p1-wiring` @ `8349ab6`; dirty files preserved. CPU primary stays on `remediation/2026-11-23` @ `093d921`; dirty files preserved. CPU `origin/main` `fe667671`.
- Stage 3 files: `src/modules/anime/infrastructure/infrastructure.routes.ts`, `test/static/gpu.worker.static.test.js`; WF03 repo/live hash `219eb4ae050d`, active=true, 55 nodes. No WF03 re-trigger after `e38bbad`.
- Stage 4/P2 files: `stageProviderPolicy.ts`, `anime.env.ts`, `workflowGateway.routes.ts`, `callbacks.handler.ts`, `supervisor.service.ts`, `platform.routes.ts`, `config/prometheus/anime-stage-alerts.yml`, WF03/WF11 JSON, new P2 tests.
- Verification: `npm run build` green; `test:safe` 116/116 + 197/197; `test:regression` 22/22; P2 unit 5/5; WF03/WF11 JSON parses and 17 embedded code blocks compile.
- Validation symlinks: `/tmp/opencode/backend-main-merge/node_modules`, `/tmp/opencode/ai-anime-android`, `/tmp/opencode/ai-cpu-worker`, `/tmp/opencode/anime-cpu-worker`. `node_modules` is untracked; never stage it.
- Live backend image remains `anime-backend:e38bbad`; `9bbbaf3` code is committed/pushed but not rebuilt into a new live image.
- No secret values printed; no new episode, batch, render, or ViMax execution started.

## WF-02/WF-03 Runtime Evidence
- WF02 dry execution `136545`: `script_words=257`, `scene_count=3`, `can_proceed=true`; command stayed `QUEUED`, episode `SCENE_PLAN_READY`, clips=0.
- Stage 3 execution `136560` failed `SVARA_DEPS_MISSING`; `136562` failed `SVARA_EMPTY_AUDIO`; `e38bbad` applied canonical Svara prompt/SNAC decode fix but is unverified at runtime.
- Kaggle kernel `neerajbehra/anime-gpu-worker-primary` remains `queued` with no failure message; `kaggle_sessions.status=starting`, `api_endpoint=null`. Do not re-push or duplicate launch.

## Stage 4/P2 Implementation
- Added stage/provider policy with default-off `STAGE_PROVIDER_POLICY`, low-cardinality stage metrics, callback/scene-count/duplicate metrics, media attempt denominator, GPU queue gauges, and Prometheus alert rules.
- WF03 now passes `first_frame_url`/`last_frame_url` into CPU manifest only; no GPU-cost-increasing interpolation enabled.
- WF11 advanced QC checks are default off via `QC_ADVANCED_ENABLED` + per-check flags; missing metadata never fails QC.
- Repo workflow changes are not imported live; live WF03 hash remains `219eb4ae050d`.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions. Never inspect/modify AI Assistant or AI App Factory.
- Do not create a new episode, batch, or render; only re-trigger WF03 on the existing payload after a healthy GPU worker exists.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate.

## Pending / Next Steps
1. Wait for Kaggle kernel to leave `queued`; verify session active, worker `/health`, and `/v1/tts/svara`.
2. Re-trigger WF03 once on the same 3-scene payload; if repo workflows are imported first, update the trigger hash assertion.
3. Rebuild/redeploy `9bbbaf3`, import WF03/WF11 when approved, then finalize Stage 3 and Stage 4 evidence.
