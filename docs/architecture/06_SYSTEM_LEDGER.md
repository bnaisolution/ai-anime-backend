# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-11-30 Backend Branch Sync + Contract Repair
- Backend `origin/main` baseline: `693aa339ef34648051e6a73be9aa12874167d502`.
- Isolated merge commit: `81ac2c7230cb62be02641122ff4bca84becaa999` (`Merge feat/p1-wiring into main`).
- Contract repair commit: `c451569b8f668362d8c6c335f4039ab44b4d6781`.
- Repaired: `REAL_HUMAN` + `ANIMATEDIFF` compatibility guard, worker route tests for durable pull queue, WF-03 cast select, tenant schema version 5, WF-02 `inter_act_delay_ms: 12000`, and WF-03 recent-audio HTTP error callback path.
- Verification in temp worktree: `npm run build` green; `npm run test:safe` green; static suite 192/192. Primary backend dirty files were not touched.
- Pushed to `origin/main` as `f665ec442de25c3d8cb896ecdc84c7eb8e384ed6`; remote SHA verified.

## Current Heads & Dirty Boundaries
- Backend primary: `feat/p1-wiring` @ `8349ab6`; dirty docs/env/gateway/test files preserved.
- CPU worker primary: `remediation/2026-11-23` @ `093d921`; dirty `main.py` and `tests/test_audio_selection.py` preserved. CPU `origin/main` @ `2021386`.
- Android primary: local work preserved; no local JVM/Android builds.

## Active Architecture
- CPU exposure is a pull model: backend enqueues `worker_jobs`; the CPU worker claims over outbound HTTPS and posts completion. No inbound worker URL or quick tunnel is used for CPU.
- Canonical n8n workflows route database/provider traffic through the backend gateway and CPU traffic through the worker gateway.
- Tenant schema source of truth is `src/modules/anime/tenant/tenantSchema.ts`, currently version 5.
- WF-03 has explicit VFX fields, async CPU jobs, and error callbacks on HTTP failure paths.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions.
- Do not trigger a full/live episode render during sync or seed work.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate, not `--activeState=fromJson`.

## Pending / Next Steps
1. Sync CPU worker from `origin/main` using an isolated worktree; keep Phase-A audio code and add only remediation VFX hunks/files.
2. Add migration `030` for `bgm_library.license_url` and `sfx_library.license_url`, then seed CC0 starter pack and verify counts 16/37/46.
3. Import/update canonical n8n WF-02 and WF-03 from repo JSON, preserve active flags, and verify live node hashes.
