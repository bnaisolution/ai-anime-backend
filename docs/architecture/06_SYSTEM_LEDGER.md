# SYSTEM STATE LEDGER (Single Source of Truth)

## 2026-11-30 Branch Syncs + Starter Pack + n8n
- Backend primary stays on `feat/p1-wiring` @ `8349ab6`; dirty files preserved; diff guard `2e0e34e95b76633e6ccbebf0d42602b398aa880f`.
- CPU primary stays on `remediation/2026-11-23` @ `093d921`; dirty `main.py` and `tests/test_audio_selection.py` preserved; diff guard `ef629a7d6491f0d757c8c5a2d29721b39769951a`.
- CPU `origin/main` synced from `2021386` to `fe667671a30980885ba337a62629d212f3dd45dc`; Phase-A audio kept, VFX remediation added; pytest `60 passed`.
- Backend `origin/main` synced and repaired: `81ac2c7` merge, `c451569` contract repair, `f665ec4` ledger, `3c99478` push confirm, `b04bd70` migration 030, `d28f40d` migration 031, `994fa3e` migration 032.
- Contract repairs: pull-queue worker routes, restored `REAL_HUMAN`/`ANIMATEDIFF` route guard, tenant schema 5, WF-02 `inter_act_delay_ms: 12000`, WF-03 cast `tts_engine`, WF-03 HTTP error callback.
- Backend verification: build green, `test:safe` green, static suite 192/192. Primary dirty files and temp symlink clean boundaries preserved.
- Migrations applied to central anime DB: 030 adds `bgm_library.license_url` + `sfx_library.license_url`; 031 adds `audio_library_items_source_source_id_uidx`; 032 converts that index to non-partial for PostgREST `onConflict`.
- Starter pack seeded idempotently with `ANIME_STARTER_PACK_ASSET_BASE_URL=https://raw.githubusercontent.com/bnaisolution/anime-audio-assets/main`; counts: `bgm_library=16`, `sfx_library=37`, `audio_library_items=46`, `starter_pack_v1_bgm=14`, `starter_pack_v1_sfx=32`, `starter_pack_v1_library=46`.
- Starter-pack binaries are not yet in the public assets repo, so seeded metadata URLs currently 404 until upload; no binaries were stored in Supabase.
- Canonical n8n WF-02 (`qRUdhg1PNDK2wJk6`) and WF-03 (`s4RGuFSDlevgD5nC`) updated via deactivate -> PUT -> activate; both remain `active=true`; verified live hashes `c53889e0bc0c` and `92ad1768e220`.
- No secret values printed and no full/live episode render triggered.

## Active Architecture
- CPU exposure is a durable pull model: backend enqueues `worker_jobs`; CPU worker claims over outbound HTTPS and posts completion.
- Canonical n8n workflows route database/provider traffic through the backend gateway and CPU traffic through the worker gateway.
- Tenant schema source of truth is `src/modules/anime/tenant/tenantSchema.ts`, currently version 5.
- WF-03 uses explicit VFX fields, async CPU jobs, and error callbacks on HTTP failure paths.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions.
- Do not trigger a full/live episode render during sync or seed work.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate, not `--activeState=fromJson`.

## Pending / Next Steps
1. Upload the 46 `starter_pack_v1` binaries to `bnaisolution/anime-audio-assets` so seeded metadata URLs resolve.
2. Confirm n8n executions after the next real run; this sync intentionally triggered no render.
