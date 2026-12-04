# VIMAX Upgrade Tracker

**Source:** 2026-12-03 full-system audit (S1E1 reference render).
**Purpose:** Continuity for fresh sessions. Every claim must have `file:line` or executable proof.
**Scope:** `ai-backend`, `ai-cpu-worker`, live n8n WF-02/WF-03, live GPU worker (embedded `infrastructure.routes.ts`).

---

## Batch 1 — P0 (Current)

**Goal:** Make duration contract and A/V sync correct, execute real shot-level assembly, and stop camera choreography suppression.

### 1.1 Git sync hygiene (`ai-backend`)
- [ ] Reconcile dirty working tree with `origin/feat/vimax-wf02-multishot` and live n8n.
- [ ] Preserve live EC2 fixes: Svara per-band decode, `infrastructure.routes.ts`, Kaggle token fallback, active WF-02/WF-03 logic.
- [ ] Move/remove `.bak-*` files; never commit them.

### 1.2 Duration contract + A/V sync (`storywf03.json` + `ai-cpu-worker/main.py`)
- [ ] WF-03 assembly must not read non-existent `sc.duration_sec`; compute from `shot_manifest` sum / clip / episode target.
- [ ] Propagate `target_duration_sec` into CPU payload and job result.
- [ ] CPU: if TTS voice is longer than planned visual, extend visual to voice instead of capping `atempo` at 1.25.
- [ ] Final mux: align audio/video (`-shortest`/`-t`), measure actual MP4 duration via `ffprobe` and bytes via `os.path.getsize`.
- [ ] Report `duration_sec`, `target_duration_sec`, `duration_status` from actual measured duration.

### 1.3 Real shot-level assembly (`ai-cpu-worker/main.py`)
- [ ] When `shot_level_assembly=true` and `shot_manifest` has shots, render + concatenate shot segments.
- [ ] Fallback to scene-level when `shot_manifest` empty/absent.
- [ ] Report true `shots_rendered` (sum of rendered shots).

### 1.4 Camera choreography vs KEN_BURNS (`ai-cpu-worker/vfx_engine.py`)
- [ ] Fix `"zoompan" in base_filter` guard that discards `camera_json`.
- [ ] When `camera_json` has pan/zoom/tilt, drive `zoompan` from it instead of default KEN_BURNS.

### Batch 1 evidence (fill on completion)
- Commits:
- `shots_rendered` proof:
- `ffprobe` A/V drift proof:
- `camera_json` filter proof:
- Backend/n8n health:

---

## Batch 2 — P1 (Next)

- [ ] Kaggle GPU memory sequencing: unload SDXL before AnimateDiff to stop GPU1 OOM (14.56 GiB card, 12.85 GiB in use, 1.71 GiB free at audit).
- [ ] Enable `ENABLE_SDXL_IP_ADAPTER=true` + wire auto-reference image into final generation.
- [ ] Restore MuseTalk & LivePortrait inference scripts and add preflight path checks:
  - `/kaggle/input/datasets/neerajbehra/anime-engine-models-v1/musetalk/scripts/inference.py`
  - `/kaggle/input/datasets/neerajbehra/anime-engine-models-v1/liveportrait/inference.py`

---

## Batch 3 — P2 (Final)

- [ ] Photoreal checkpoint + real `KEYFRAME_CANDIDATES=3` scoring/selection (currently candidates=1, selected=0 no-op).
- [ ] Planner `sfx_hints` emission + `AUDIO_AUTOFETCH_ENABLED=true` (SFX executed 0 at audit).
- [ ] `vfx_engine.py` CUT/transition cap polish (currently CUT forced to dissolve; cap=4 in scene order).

---

## Standing Constraints
- Read-only audit unless a batch explicitly authorizes writes.
- Never print tokens/JWTs/keys/DSNs.
- No Kaggle push or WF-03 render trigger during config-only batches.
- `docker exec ... node -` scripts must call `process.exit(0)`.
- Success requires concrete proof: diffs, test output, ffprobe, health, commit hashes.
