# VIMAX Upgrade Tracker

**Source:** 2026-12-03 full-system audit (S1E1 reference render).
**Purpose:** Continuity for fresh sessions. Every claim must have `file:line` or executable proof.
**Scope:** `ai-backend`, `ai-cpu-worker`, live n8n WF-02/WF-03, live GPU worker (embedded `infrastructure.routes.ts`).

---

## Batch 1 — P0 (Complete)

**Goal:** Make duration contract and A/V sync correct, execute real shot-level assembly, and stop camera choreography suppression.

### 1.1 Git sync hygiene (`ai-backend`)
- [x] Reconcile dirty working tree with `origin/feat/vimax-wf02-multishot` and live n8n.
- [x] Preserve live EC2 fixes: Svara per-band decode, `infrastructure.routes.ts`, Kaggle token fallback, active WF-02/WF-03 logic.
- [x] Move/remove `.bak-*` files; never commit them.

### 1.2 Duration contract + A/V sync (`storywf03.json` + `ai-cpu-worker/main.py`)
- [x] WF-03 assembly must not read non-existent `sc.duration_sec`; compute from `shot_manifest` sum / clip / episode target.
- [x] Propagate `target_duration_sec` into CPU payload and job result.
- [x] CPU: if TTS voice is longer than planned visual, extend visual to voice instead of capping `atempo` at 1.25.
- [x] Final mux: align audio/video (`-shortest`/`-t`), measure actual MP4 duration via `ffprobe` and bytes via `os.path.getsize`.
- [x] Report `duration_sec`, `target_duration_sec`, `duration_status` from actual measured duration.

### 1.3 Real shot-level assembly (`ai-cpu-worker/main.py`)
- [x] When `shot_level_assembly=true` and `shot_manifest` has shots, render + concatenate shot segments.
- [x] Fallback to scene-level when `shot_manifest` empty/absent.
- [x] Report true `shots_rendered` (sum of rendered shots).

### 1.4 Camera choreography vs KEN_BURNS (`ai-cpu-worker/vfx_engine.py`)
- [x] Fix `"zoompan" in base_filter` guard that discards `camera_json`.
- [x] When `camera_json` has pan/zoom/tilt, drive `zoompan` from it instead of default KEN_BURNS.

### Batch 1 evidence (2026-12-04)
- **Commits:** `9224371` (live fixes + tracker), `78d9e9b` (merge `f6fdfaf`), `a77f804` (CPU worker), `c3264c5` (WF-03).
- **Tests:** `python3 -m pytest -q` -> `62 passed`; `npm run build` -> exit 0.
- **`shots_rendered` proof:** local synthetic 2 scenes x 3 shots, 9s voice vs 5s planned -> `shots_rendered=6`, scene-1 shots `3.66/3.66/1.83`, scene-2 shots `2/2/1`.
- **`ffprobe` A/V drift proof:** final MP4 video `14.166667s`, audio `14.151s`, `av_drift_sec=0.0157`; target `14.15s`, delta `0.02s`, `duration_status=PASS`; integrated loudness `-16.0 LUFS`.
- **`camera_json` filter proof:** `zoompan=z='1.000+(0.120)*(on/120)':x='(iw-iw/zoom)*min(max(0.5+(0.500)*(on/120),0),1)':y='ih/2-(ih/zoom/2)':d=120:s=1280x720:fps=24` (pan emitted; no default KEN_BURNS substitution).
- **Backend/n8n health:** `backend:3000/health=200`, `n8n:5678/healthz=200`; live WF-03 `s4RGuFSDlevgD5nC` active=1, 56 nodes, `0` param diffs vs repo.
- **n8n sync note:** `--activeState=fromJson` fails outside queue mode; import (deactivates) -> `n8n publish:workflow --id=...` -> restart.
- **Not triggered:** no Kaggle push, no WF-03 render; proof is local synthetic + live config sync only.

---

## Batch 2 — P1 (Complete)

- [x] Kaggle GPU memory sequencing: offload non-animation pipelines before AnimateDiff, `mem_get_info` free-VRAM preflight (`MIN_ANIMATION_FREE_VRAM_MB=3500`) with one clean retry, 16-frame chunks, VAE/attention slicing, and per-scene recoverable reset instead of a permanent disable.
- [x] `ENABLE_SDXL_IP_ADAPTER=true` (env + default-on) with `ip_adapter_ready/used/error` telemetry in health + job results; auto-reference now conditions final SDXL when IP-Adapter loads.
- [x] MuseTalk & LivePortrait runtime restore: prefer dataset scripts, otherwise seed weights into `/kaggle/working/{musetalk,liveportrait}_runtime`, fetch pinned repos (`MuseTalk@c7513c27`, `LivePortrait@9b294b3d`), safe tar extraction, and expose `*_ready`, `*_script_path`, `*_error` in worker health.
- [x] Verification: embedded Python `py_compile` OK; `npm run build` exit 0; `npm run test:safe` 267/268 (1 pre-existing `.env` `AI_TPM_BUDGET=120000` mismatch; passes 4/4 with `AI_TPM_BUDGET=6000`); backend `/health=200`; image `anime-backend:2a6d845` live via `ai-backend` container on `ec2-user_default` with `backend` alias.
- [x] Commit: `2a6d845`.

---

## Batch 3 — P2 (Complete)

- [x] Configurable keyframe candidates: `KEYFRAME_CANDIDATE_COUNT` env, backend payload `3` when enabled, worker generates 1-3 candidates, scores sharpness/contrast/exposure/identity (`_score_keyframe_candidate`), optional CLIP (`KEYFRAME_CLIP_SCORING`), and returns real `keyframe_candidates[]` + `selected_candidate_index`.
- [x] Photoreal routing: `REAL_HUMAN`/`LIVE_ACTION` use `REAL_HUMAN_SDXL_MODEL` with cached `get_photoreal_sdxl_pipeline`, 25-step/CFG 6 generation params, and safe `SDXL_LIGHTNING_FALLBACK` + `sdxl_routing_error` telemetry.
- [x] WF-02 `sfx_hints`: planner emits 1-3 snake_case cues per scene, validator normalizes/derives non-empty scene + shot hints; `.env` enables `AUDIO_ANTI_REPEAT_ENABLED`, `AUDIO_AUTOFETCH_ENABLED`, `AUDIO_STARTER_PACK_ENABLED`.
- [x] VFX: explicit `CUT` remains hard cut, explicit late `FADE`/`WIPE` survives the cap, `VFX_MAX_TRANSITIONS` defaults `full=8` / `safe=6`; 3 new tests.
- [x] WF-03 sync hardening: default candidate count `2`; `Supabase: Fetch Episode Duration` error output wired to `Backend: Error Callback`; canonical exports `active=false`.
- [x] Verification: worker `pytest` 65 passed; backend `npm run build` exit 0; embedded Python `py_compile` OK; `test:safe` 581/582 (sole failure is pre-existing Android `SceneDto.scene_state_json` contract gap); backend `/health=200`.
- [x] Live n8n: WF-02 `qRUdhg1PNDK2wJk6` 33 nodes active=true; WF-03 `s4RGuFSDlevgD5nC` 56 nodes active=true; 0 node/param/connection diffs.
- [x] Deployed image `anime-backend:ca5e8e1`; container recreated on `ec2-user_default` with `backend` alias; commits `ca5e8e1` (backend) and `e9b3147` (worker).

---

## Standing Constraints
- Read-only audit unless a batch explicitly authorizes writes.
- Never print tokens/JWTs/keys/DSNs.
- No Kaggle push or WF-03 render trigger during config-only batches.
- `docker exec ... node -` scripts must call `process.exit(0)`.
- Success requires concrete proof: diffs, test output, ffprobe, health, commit hashes.
