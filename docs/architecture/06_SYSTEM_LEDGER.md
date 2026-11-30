# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-11-30 Current Snapshot
- Worktree `/tmp/opencode/backend-main-merge` on `opencode/main-sync-backend`; Stage 3 commits: `04da642` Svara endpoint, `245f5e2` SNAC install, `e38bbad` canonical Svara prompt/SNAC decode.
- Primary backend stays on `feat/p1-wiring` @ `8349ab6`; dirty files preserved. CPU primary stays on `remediation/2026-11-23` @ `093d921`; dirty files preserved. CPU `origin/main` is `fe667671`.
- Modified Stage 3 files: `src/modules/anime/infrastructure/infrastructure.routes.ts`, `test/static/gpu.worker.static.test.js`; WF03 repo/live hash `219eb4ae050d`, active=true, 55 nodes.
- Verification: build green, `test:safe` 116/116 + 193/193, generated Kaggle Python compiles, 14 WF03 JS code blocks compile, no MMS/Edge/Supertonic fallback.
- Live backend image `anime-backend:e38bbad`, container `ai-backend`, network `ec2-user_default`, alias `backend`; `/health` returns `{"status":"ok"}`.
- No secret values printed; no new episode, batch, or full render started.

## WF-02 Repair (verified)
- Stage 1C prefers executed Stage 1A output, tolerates malformed repair JSON, and never overrides a valid original script.
- Stage 2 root cause was `If Stage 2 Enrich Needed` missing `value2: true`; backend now fails closed on missing LLM provider. Strict gate stays `220..264`; restored `act_text` is clamped and `ctx` is defined before use.
- Dry execution `136545` passed: `script_words=257`, `scene_count=3`, `can_proceed=true`, WF03 dispatch present but Execute WF-03 absent. Existing command stayed `QUEUED`; episode `SCENE_PLAN_READY`, scenes=3, clips=0.

## WF-03 Stage 3 Attempts
- Target command `cmd_4e239caa-bedd-4f3d-87c8-e73a16e167a3`, episode 1, season 1, 3 scenes. WF03 has no webhook trigger; wrapper uses alias node `When Executed by Another Workflow` and `typeVersion=1`.
- Before Stage 3: command `QUEUED`, episode `SCENE_PLAN_READY`, clips=0, outbox pending 6 with event `b59cccf2-44c9-40fa-a129-50a64fc3fa8d`.
- Execution `136560` failed at B1 with `SVARA_DEPS_MISSING: No module named 'snac'`; `245f5e2` added lazy `pip install snac`.
- Execution `136562` failed at B1 with `SVARA_EMPTY_AUDIO`; `e38bbad` added canonical Svara token-ID prompt, raw-token mapper, sliding SNAC windows, and `2048:4096` decode slice.
- After `e38bbad`, `gpu stop` and `gpu ensure` returned 200, but Kaggle row stayed `status=starting` with `api_endpoint=null`; Kaggle kernel status is `queued`. Do not re-push or duplicate launch.

## Active Architecture
- CPU exposure is a durable pull model: backend enqueues `worker_jobs`; CPU worker claims over outbound HTTPS and posts completion.
- Canonical n8n workflows route database/provider traffic through the backend gateway and CPU traffic through the worker gateway.
- Tenant schema source of truth is `src/modules/anime/tenant/tenantSchema.ts`, currently version 5.
- WF-03 uses explicit VFX fields, async CPU jobs, and error callbacks on HTTP failure paths.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions. Never inspect/modify AI Assistant or AI App Factory.
- Do not create a new episode, batch, or render; only re-trigger WF03 on the existing payload after a healthy GPU worker exists.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate.

## Pending / Next Steps
1. Wait for Kaggle kernel `neerajbehra/anime-gpu-worker-primary` to leave `queued`; verify session active and `/v1/tts/svara` on the worker.
2. Re-trigger WF03 once on the same 3-scene payload; diagnose the next exact error; collect Svara license, CPU LUFS/cooldown, VFX, media/callback, and Supabase evidence.
3. Update ledger/learnings with final evidence and report Stage 4 ViMax blockers without starting ViMax.
