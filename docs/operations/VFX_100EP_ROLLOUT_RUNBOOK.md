# VFX 100-Episode Integration, Canary, and Rollout Runbook

Date: 2026-11-30
Status: Offline implementation complete; live rollout and canary blocked pending owner approval.
Scope: Universal Audio/VFX Plan Stage 6. No GPU VFX, no live n8n import, and no live DB migration in this phase.

## 1. Safety Rules

1. Do not print, commit, or paste secrets, tokens, DSNs, worker URLs, or env values.
2. Local commits only until owner approval. Do not push, open a PR, or trigger GitHub Actions without approval.
3. Do not apply `029_vfx_contract.sql` to a live database. Use a scratch database and take a backup first.
4. Do not import edited workflows into live n8n without a snapshot and owner approval.
5. Do not start Kaggle/GPU workers. CPU FFmpeg VFX is the only execution path here.
6. Stage only intended files. Never use `git add .`.
7. Keep `VFX_ENABLED=false` rollback available at every step.

## 2. Offline Baseline (Complete)

| Item | Result |
|---|---|
| Backend Stage 5 commit | `6adc74f feat(vfx): add explicit VFX workflow contract` |
| CPU Stage 5 commits | `0f5e846 test(cpu): cover stage5 VFX contract fallback`, `093d921 test(cpu): assert legacy VFX plan parity` |
| CPU Stage 4 commit | `c0a485a fix(cpu): preserve VFX duration and verify render gates` |
| Backend build | `npm run build` passes |
| Focused backend contract tests | `10 tests, 10 pass, 0 fail` |
| Backend unit suite | `263 tests, 262 pass, 1 fail` (pre-existing low-TPM budget failure) |
| Backend static suite | `192 tests, 188 pass, 4 fail` (pre-existing stale WF-03 select/WF-02 pacing/schema-version/reliability assertions) |
| CPU tests | `59 passed` via `.venv/bin/python -m pytest -q tests` |
| CPU render harness | `PASS 121 0`, report at `ai-cpu-worker/docs/evidence/vfx_stage4_report.json` |
| Git push | Not performed |
| Live DB/n8n/Kaggle/Actions | Not touched |

## 3. Gate 0 — Code Freeze and Local Verification

```bash
cd /home/ec2-user/ai-backend
git log --oneline -5
npm run build
node --test test/unit/tenant.schema.test.js test/static/vfx.contract.static.test.js
node --test test/unit/*.test.js
node --test test/static/*.test.js
git status --short
```

Expected: build passes; focused tests pass; pre-existing unit/static failures remain the only failures.

```bash
cd /home/ec2-user/ai-cpu-worker
.venv/bin/python -m pytest -q tests
.venv/bin/python tests/verify_vfx_render_samples.py
git status --short
git log --oneline -5
```

Expected: `59 passed`; render harness reports `PASS 121 0`; unrelated untracked tool/venv/cache files remain unstaged.

## 4. Gate 1 — Scratch DB Migration Dry Run

Owner approval and scratch DB backup required.

```bash
cd /home/ec2-user/ai-backend
psql "$SCRATCH_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/027_audio_library_items.sql
psql "$SCRATCH_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/028_audio_phase_c.sql
psql "$SCRATCH_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/029_vfx_contract.sql
psql "$SCRATCH_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/029_vfx_contract_rollback.sql
psql "$SCRATCH_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/029_vfx_contract.sql
```

Acceptance:

- `transition_in` and `transition_out` exist on `public.scenes`, `public.clips`, `anime_data.scenes`, and `anime_data.clips`.
- `camera_json` still exists after rollback because it belongs to migration `024`.
- Transition CHECK constraints reject unknown non-null values.
- BYOD `TENANT_SCHEMA_VERSION = 5` and migration row `5` are present.
- No live database is touched.

## 5. Gate 2 — Workflow Snapshot and Offline Diff

Live n8n import requires owner approval and an existing workflow snapshot.

```bash
cd /home/ec2-user/ai-backend
python3 - <<'PY'
import json
for name in ('storywf02.json', 'storywf03.json'):
    with open('n8n-workflows/' + name, encoding='utf-8') as handle:
        payload = json.load(handle)
    path = 'n8n-workflows/' + name
    with open(path, encoding='utf-8') as original_file:
        original = original_file.read()
    round_trip = json.dumps(payload, indent=2, ensure_ascii=False) + '\n'
    print(name, 'nodes=' + str(len(payload['nodes'])), 'round_trip_stable=' + str(round_trip == original))
PY
```

Acceptance:

- WF-02 has 33 nodes and WF-03 has 55 nodes.
- JSON round-trip is stable; diffs are limited to the intended node `jsCode` fields.
- WF-02 Stage-2 emits and validates `transition_in`, `transition_out`, and `camera_json`.
- WF-02 persists those fields into scene and clip DB batches.
- WF-03 passes `emotion`, `visual_medium`, `transition_in`, `transition_out`, and `camera_json` into `ffmpeg_cpu_payload.scenes_manifest`.
- CPU dispatch remains `worker_kind: cpu`, `path: /v1/ffmpeg/render-episode`, `async: true`.

## 6. Gate 3 — CPU Regression and Rollback

```bash
cd /home/ec2-user/ai-cpu-worker
VFX_ENABLED=false .venv/bin/python -m pytest -q tests
VFX_ENABLED=true VFX_PRESET_MODE=safe .venv/bin/python -m pytest -q tests
```

Acceptance:

- With `VFX_ENABLED=false`, render planning is `concat`, transition count `0`, and no per-scene VFX filters are applied.
- With `VFX_ENABLED=true`, explicit DB fields override Sub-Phase 1 defaults.
- Null explicit fields produce the same render plan as legacy Sub-Phase 1 scenes.
- Duration stays within `max(5s, target_duration_sec * 0.02)`; loudness remains `-16 LUFS` / `-1.5 dBTP` target.
- No GPU calls are introduced.

## 7. Gate 4 — Integration Matrix (Owner Approval Required)

Run only after Gates 0–3 pass and snapshots/backups are recorded.

| Check | Input | Required evidence |
|---|---|---|
| Medium matrix | 8 mediums, VFX off and on, starter pack audio | Duration, `integrated_lufs`, `true_peak_db`, render mode `concat`/`xfade`, no clipping |
| Forced miss | User audio item absent, BYOD key configured only in backend | `fetch-on-miss` resolution chain, `license=CC0`, no key in CPU worker |
| No-key fallback | No BYOD key, no user item | Starter pack → platform CC0 → silence fallback; render completes |
| BYOD tenant DB | Tenant DB with schema `5` and `audio_library_items` | New columns readable/writable, storage cache hit on second run |
| Usage audit | Every episode in matrix | `audio_usage_log`, `audio_library_items.usage_count`, `license`, `tier_used` |

Do not print raw URLs, tokens, or provider keys in evidence. Store resolved codes and hashes only.

## 8. Gate 5 — Canary 1 → 3 → 100 (Owner Approval Required)

1. Canary 1: one episode from the medium matrix; verify all Gate 4 evidence fields.
2. Canary 3: three episodes including one forced miss and one BYOD tenant; verify no silent fallback.
3. Canary 100: batch run only after 1 and 3 are green; sample audit 10% of episodes.
4. Stop conditions: duration drift above tolerance, loudness outside gate, missing usage log, unknown license, non-CC0 asset, CPU worker error, or any GPU call.

## 9. Rollback

Order:

1. Set `VFX_ENABLED=false`; CPU returns to `concat`.
2. Set `AUDIO_AUTOFETCH_ENABLED=false`; resolver uses starter pack only.
3. Set `AUDIO_STARTER_PACK_ENABLED=false`; resolver uses the legacy global catalog only.
4. Restore the pre-change WF-02/WF-03 snapshots in n8n.
5. Apply `supabase/migrations/029_vfx_contract_rollback.sql` on the target database after backup.
6. Do not drop `camera_json`; it belongs to migration `024`.
7. Restart CPU worker only from the known-good commit; do not push new code during rollback.

## 10. Evidence to Record Before Any Live Gate

- Backup IDs/timestamps for DB and n8n.
- Deployed commit hashes per repository.
- Workflow node counts and version labels.
- Scratch migration apply/rollback logs.
- Stage 4 render report path and result.
- Gate 4 audit rows by episode/scene without secrets.
