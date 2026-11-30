# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-11-30 Current Snapshot
- Worktree `/tmp/opencode/backend-main-merge` on `opencode/main-sync-backend`; code commit `9bbbaf3`, docs commits through `23363dc`.
- Primary backend stays on `feat/p1-wiring` @ `8349ab6`; dirty files preserved. CPU primary stays on `remediation/2026-11-23` @ `093d921`; dirty files preserved. CPU `origin/main` `fe667671`.
- Live backend recreated from same image `anime-backend:9bbbaf3`, container `51a70d90ca54`, network `ec2-user_default`, alias `backend`, restart `unless-stopped`, published `127.0.0.1:3000->3000/tcp`; `/health` returned `{"status":"ok"}`.
- Live WF03 `s4RGuFSDlevgD5nC`: active=true, hash `1ccafba2897a`, nodes=55. Live WF11 `baRqhI9JSob9m5oD`: active=true, hash `70a4142d49aa`, nodes=18. WF11 QC flags remain unset/default-off.
- Stale Kaggle session was force-stopped (`200 ok`) and fresh `gpu ensure` returned `200 starting` / `Kaggle kernel pushed; waiting for the tunnel.` at DB update `2026-11-30T14:18:08.986+00:00`.
- After 10-minute poll: Kaggle `kernels/status` = `queued`, no failureMessage; status API exposes only `status/failureMessage/hasFailureMessage` (no version). Kernel list `lastRunTime` stayed `2026-11-30T12:35:44.95Z`.
- `kaggle_sessions.status=starting`, `api_endpoint=null`, `last_ping=2026-11-20T17:42:05+00:00`. Worker `/health` and `/v1/tts/svara` were not verifiable.
- WF03 was NOT triggered; no new Stage 3 execution, episode, batch, render, duplicate GPU launch, or ViMax execution started. No secret values printed.
- Stopped cleanly per user rule for a fresh push stuck in `queued`.

## Runtime Evidence
- WF02 dry execution `136545`: `script_words=257`, `scene_count=3`, `can_proceed=true`; command stayed `QUEUED`, episode `SCENE_PLAN_READY`, clips=0.
- Stage 3 execution `136560` failed `SVARA_DEPS_MISSING`; `136562` failed `SVARA_EMPTY_AUDIO`. `e38bbad` canonical Svara/SNAC fix is deployed but runtime-unverified because no healthy GPU endpoint exists.

## Stage 4/P2 Implementation
- Default-off stage provider policy, low-cardinality stage metrics, callback/scene-count/duplicate metrics, media attempt denominator, GPU queue gauges, Prometheus alert rules, WF03 frame pass-through, and WF11 default-off advanced QC gates are live.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions. Never inspect/modify AI Assistant or AI App Factory.
- Do not create a new episode, batch, or render; only re-trigger WF03 on the existing payload after a healthy GPU worker exists.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate.

## Pending / Next Steps
1. Wait for Kaggle `queued` to become `running`/`complete` and for `kaggle_sessions.api_endpoint` to become non-null.
2. Verify worker `/health` (`ok`, `svara_loaded=true`, `active_jobs<=1`) and `/openapi.json` includes `/v1/tts/svara`.
3. Trigger WF03 once on the same 3-scene payload only after worker health passes; collect full runtime evidence.
