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

## 2026-11-30 WF-02 Stage 1C Restore Beats
- Execution 136532 failed because Stage 1B fallback was skipped; `Stage 1C Restore Beats` parsed an empty Gemini response with `JSON.parse('')`.
- `Stage 1C Restore Beats` now prefers executed Stage 1A output, then Stage 1B, then current input; tolerant JSON extraction/repair is marked recovered and never overrides a valid original script.
- Malformed/truncated repair output falls back to the original script with `stage1_recovery` metadata; no `Unexpected end of JSON input` is thrown.
- Replayed execution inputs: acts=1, beats=5, beat_orders=[1,2,3,4,5], recovery reason `ok`; truncated/missing-input simulations used original fallback.
- Verification: `npm run build` green, `test:safe` 192/192 after contract marker restore.
- WF02 repo hash changed to `59b96671da27`; live WF02 re-imported and restored to `active=true` with that hash after dry-checks.
- Retry 136536 reached `Stage 1C Restore Beats` successfully: recovery reason `ok`, acts=1, beats=5, beat_orders=[1,2,3,4,5]. It then failed at Stage 2 enrichment with `401 AUTH_INVALID: Unsupported LLM provider`; WF03 executions=0.
- Retry 136537 bypassed Stage 2 enrichment in-memory only; Stage 1C succeeded, then `Output Validator` failed with `S1E1_STRICT_GATE_FAILED: screenplay_words=795, expected=220..264`; WF03 dispatch not reached, WF03 executions=0.
- Existing command stayed `QUEUED`; episode stayed `SCRIPT_DRAFT` with scenes=3, clips=0, outbox_pending=6. No new episode, render, or WF03 execution was started.

## 2026-11-30 WF-02 Stage 2 + Word Gate
- Stage 2 `401` root cause: `If Stage 2 Enrich Needed` lacked `value2: true`, so `false` took the HTTP branch and sent no provider; backend missing-provider guard now fails closed with `OUTPUT_INVALID LLM provider is required.`
- Strict gate stays `220..264`; repair prompt derives its target from `runtime_contract.screenplay_word_range`; `Stage 1C Restore Beats` clamps restored `act_text` and defines `ctx` before use.
- Verification: `node --check`, build, `test:safe` 116/116 + 192/192 green; commits `fc47681fb44e049c3530e5318f490d01af9005cb`, `0e47196dbe0ff89a4352a65e74f4fa439981cefe`, `d9a55a3dafaf15f62af53816cd6e3aa68514d7d3`; live WF02 `active=true hash=aebb18a34975 nodes=33`.
- Dry execution `136545` final_status `success`: Stage 1C recovery `ok`, `script_words=257`; Stage 2 `enrich_needed=false` and HTTP absent; Output Validator `can_proceed=true`, `word_count=257`, `scene_count=3`; WF-03 Dispatch present, Execute WF-03 absent; WF03 max still `136426`.
- Existing command stayed `QUEUED`; episode `SCENE_PLAN_READY`, `qc_status=PENDING`, scenes=3, clips=0; outbox pending 6, event `b59cccf2-44c9-40fa-a129-50a64fc3fa8d` still pending. No new episode or render.

## Active Architecture
- CPU exposure is a durable pull model: backend enqueues `worker_jobs`; CPU worker claims over outbound HTTPS and posts completion.
- Canonical n8n workflows route database/provider traffic through the backend gateway and CPU traffic through the worker gateway.
- Tenant schema source of truth is `src/modules/anime/tenant/tenantSchema.ts`, currently version 5.
- WF-03 uses explicit VFX fields, async CPU jobs, and error callbacks on HTTP failure paths.

## Constraints
- Never force push, print secrets, or modify unrelated dirty primary-repo files.
- Never build Android locally; verify with GitHub Actions.
- Do not trigger a full/live episode render or a new episode during WF-02 repair checks.
- n8n canonical ids are authoritative; update active workflows via deactivate -> PUT -> activate, not `--activeState=fromJson`.

## Pending / Next Steps
1. Upload the 46 `starter_pack_v1` binaries to `bnaisolution/anime-audio-assets` so seeded metadata URLs resolve.
2. Stage 2 provider `401` and strict-gate word mismatch are fixed and dry-verified; do not start WF03 or a full render without explicit approval.
3. On approval, run the real WF02 continuation and confirm command/episode/outbox state plus WF03 execution.
