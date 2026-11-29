# 100-Episode Commercial-Safe Audio Upgrade — Svara-TTS + FFmpeg Mastering Plan

**Version:** v1.1  
**Date:** 2026-11-29  
**Status:** PHASE A IMPLEMENTED + SYNTHETIC E2E VERIFIED (2026-11-29); PHASE B WORKER + WF-03 WIRING IMPLEMENTED; PHASE C CODE + MIGRATION FILES + WF-02/WF-03 WIRING IMPLEMENTED (pending DB migration approval and live 1-episode verification gate).  
**Scope:** S1E1 P0/P1 progress audit, proof-based runtime model audit, Phase A/B/C implementation plan, gates, rollback, and verification.

> This file is the durable plan for the audio upgrade. Phase A must pass its gate before Phase B is touched. Phase B must pass before Phase C. P1/P2 remain gated until S1E1 replay P0 is cleanly locked.

---

## 0. Scope & Gate Policy

### 0.1 This phase is plan-only

- Allowed now: read-only inspection and this Markdown plan.
- Not allowed now: edits to `storywf02.json`, `storywf03.json`, backend TypeScript, CPU worker Python, Kaggle worker Python, SQL migrations, Docker/systemd config, or `.env`.
- No restarts, replays, destructive git commands, or secret printing.

### 0.2 Gate order

| Gate | Rule |
|---|---|
| **Phase A** | CPU FFmpeg mastering + authoritative anti-repeat BGM/SFX must pass its verification gate before Phase B starts. |
| **Phase B** | Kaggle GPU Svara-TTS runtime cache + fail-closed removal of MMS/`/v1/tts/supertonic` must pass before Phase C starts. |
| **Phase C** | End-to-end WF-02/WF-03/Supabase wiring + one test episode must pass before rollout. |
| **P1/P2** | P1/P2 expansion stays gated until P0 plan-only acceptance is recorded; full media proof remains required before production and before P1/P2 is called complete. |

### 0.3 Definition of “S1E1 replay P0 cleanly locked”

All must be true:

1. WF-02 strict gates pass with a valid 30-minute contract.
2. Stage-1 has the expected acts/beats; Stage-2 every scene is grounded.
3. No fail-open fallback, no short script, no fabricated scenes.
4. Exactly one terminal callback: success XOR error.
5. `SCENE_PLAN_READY` is not reported as production `SUCCEEDED`.
6. A production command is `SUCCEEDED` only when final media exists; otherwise it stays `RECONCILING`, `FAILED`, or `MANUAL_REVIEW`.
7. The replay is explicitly accepted either as plan-only scope or as a full media run — no ambiguity.

**Decision (2026-11-29):** S1E1 P0 is accepted as **plan-only** for Phase A gating. The generation gates are accepted; final media is NOT proven. This does not authorize production `SUCCEEDED` without media and does not prove P1/P2 media behavior. A full S1E1 media replay remains required before production rollout and before P1/P2 is called complete.

**Current verdict:** S1E1 P0 remains plan-only accepted; full media replay pending. Phase A synthetic E2E passed, but this does not prove S1E1 production media or P1/P2.

### 0.4 Non-goals

- No Chatterbox watermark in the production path.
- No public Kaggle dataset bloat.
- No MMS/Edge/non-commercial fallback in production.
- No new n8n workflow.
- No wholesale ViMax code copy.
- No P1/P2 completion claim while P0 media proof is pending.

---

## 1. S1E1 4-Phase Progress vs. Remaining Work + Proof-Based Model Audit

### 1.1 Audit basis

Inspected:

- `/home/ec2-user/ai-backend/docs/plans/S1E1_VIMAX_4_PHASE_IMPLEMENTATION_PLAN.md` (704 lines)
- `/home/ec2-user/ai-backend/docs/plans/PHASE0_ROLLBACK.md`
- `/home/ec2-user/ai-backend/n8n-workflows/storywf02.json`
- `/home/ec2-user/ai-backend/n8n-workflows/storywf03.json`
- `/home/ec2-user/ai-backend/src/modules/anime/**`
- `/home/ec2-user/ai-cpu-worker/main.py`
- `/home/ec2-user/ai-kaggle-worker/main.py`
- `/home/ec2-user/ai-backend/supabase/migrations/001_full_schema.sql`
- migrations `023`, `024`, `025` and rollback files
- live Supabase rows via `ANIME_SUPABASE_URL` (secrets never printed)
- git log/status on EC2

Audit limitation: live n8n API fetch from EC2 failed during this audit. Workflow state below is proven from canonical JSON + DB execution/audit rows, not from a live n8n API response.

### 1.2 Phase 0 — Safety net

**Status: COMPLETE.**

Proof:

- Backups exist: `/home/ec2-user/ai-backend/backups/phase0-2026-11-28/` contains `storywf02.json`, `storywf03.json`, `.env`.
- Flags exist in `src/modules/anime/config/anime.env.ts:16-23`.
- Rollback doc exists: `docs/plans/PHASE0_ROLLBACK.md`.
- `audit_log` has 4 `S1E1_VIMAX_PHASE0` rows dated 2026-11-28, including both commands, episode, and episode state.
- S1E1 preserved: 82 scenes + 82 clips.
- Both original S1E1 commands are `MANUAL_REVIEW`.
- `docs/audit/S1E1_VIMAX_4_PHASE_IMPLEMENTATION_PLAN.md` is **missing** on EC2; only `docs/plans/...` exists.

### 1.3 Phase 1 / P0 correctness

**Status: mostly implemented; replay not cleanly locked.**

| P0 item | Status | Proof |
|---|---|---|
| Runtime contract / 30-min config | **Partial** | `storywf02.json:568` still has fallback `episode_duration_min \|\| 24`; no `EPISODE_DURATION_MISSING` string found. Actual S1E1 payload has `episode_duration_min=30`, `target_duration_sec=1800`, `runtime_contract` v2 with 6 acts, 54-70 beats, 73-90 scenes, 6600-7920 words. |
| Stage-1 act grounding | **Done** | `storywf02.json:568` throws `STAGE1_ACT_GROUNDING_FAILED` when act count/grounded beats are wrong. |
| Hard quality gate | **Done** | `storywf02.json:628` throws `S1E1_STRICT_GATE_FAILED`; `S1E1_STRICT_GATES=true` in runtime env. |
| Stage-2 grounding | **Done** | `storywf02.json:568` builds act-wise Stage-2 prompts with act text + beats; `:628` refuses to derive scenes from Stage-1 beats when Stage-2 returns none. |
| Persistence integrity | **Done** | `supabase/migrations/023_s1e1_integrity.sql:3-15`; DB S1E1 `beat_count=56`, `updated_at` present; 82 scenes/clips with no duplicate counts. |
| WF-03 single pre-loop fetch | **Done** | `storywf03.json:130`, `:176` have `executeOnce: true`; `:414` uses `.first()`. |
| WF-03 one terminal callback | **Done** | Success callback `storywf03.json:1203`; error callback `:1249`; both `executeOnce: true`; callback IDs include success/failure scope. |
| GPU safety | **Done** | `src/modules/anime/infrastructure/infrastructure.routes.ts:300` `GPU_JOB_LOCK`; `:318` `BG_EXECUTOR(max_workers=1)`; `:387`, `:395` lock inside jobs. |
| Callback/status media gate | **Done** | `src/modules/anime/outbox/outbox.dispatcher.ts:51-54` keeps production intents `RECONCILING`; `supervisor.service.ts:260` blocks `SUCCEEDED` without `final_video_url`. |
| Bounded LLM/TPM | **Done** | `workflowGateway.routes.ts:180-196` bounded policies; `:378` `mapWithConcurrency`; `:473-488` 413 handling; `:436-468` 429 handling. |
| S1E1 replay generation | **Done** | DB: `script_words=7165`, `beat_count=56`, `script_json.scenes=82`, state `SCENE_PLAN_READY`. |
| S1E1 replay clean lock | **PLAN-ONLY ACCEPTED** | DB: `output_media={thumbnail_url:"", full_audio_url:"", final_video_url:""}`; 82 clips, 0 audio/image/video; command `19f91f95-7da5-40db-acfd-a635930314e2` is `MANUAL_REVIEW`; no `audio_usage_log` rows; no `voice_continuity_log` rows. Decision 2026-11-29: plan-only scope accepted for Phase A; production `SUCCEEDED` remains media-gated. |

**P0 remaining:**

1. **Resolved as plan-only (2026-11-29).** Full media replay remains a production gate, not a Phase A blocker. Do not call media cleanly locked until `output_media` is populated.
2. Add the missing `EPISODE_DURATION_MISSING` hard fail; remove/guard the remaining `24` fallback in the new P0 path.
3. Keep `SUCCEEDED` media-gated; the current `MANUAL_REVIEW` is correct, not a success.
4. Confirm the P0 replay has exactly one terminal callback and no duplicate WF-02; DB execution history shows `136420`/`136424`-family runs but final media is absent.

### 1.4 Phase 2 / P1 ViMax capabilities

**Status: code present, but not active/verified end-to-end.**

| P1 item | Status | Proof |
|---|---|---|
| Narrative memory retrieval | **Code done, data absent** | `commands.service.ts:827-845` retrieves when `animeFlags.narrativeMemory`; `:894` writes `narrative_memory`; `memory.service.ts:56-88`; `025_memory_rpc.sql:3-36`. Runtime `NARRATIVE_MEMORY=true`, but S1E1 payload `narrative_memory_count=0` and `memory_knowledge` count for project = 0. |
| Narrative memory write | **Not proven** | `supervisor.service.ts:310` writes memory only on final media path; S1E1 has no media, so nothing is written. |
| Shot/camera schema | **Done** | `024_visual_continuity.sql:3-15` adds shot/camera/continuity/keyframe/scene_state/artifact fields. |
| Shot/camera worker | **Done** | `ai-cpu-worker/main.py:127-139`, `:1037-1046`, `:1063`, `:1211-1227` support shot order, camera, transitions, frames, scene state, artifact manifest. |
| WF-03 shot pass-through | **Done** | `storywf03.json:414` passes `shot_manifest`, `camera_json`, `continuity_json`, `keyframe_url`, first/last frame, scene state. |
| WF-02 shot/camera write | **NOT DONE** | No `shot_manifest`/`camera_json`/`continuity_json`/`keyframe_url`/`scene_state_json` matches in `storywf02.json`. |
| Actual S1E1 shot metadata | **Empty defaults** | Clips rows have `shot_manifest=[]`, `camera_json={}`, `continuity_json={}`, `scene_state_json={}`, `keyframe_url=null`. |
| P1 flags | **OFF, contrary to plan** | Runtime `/proc/<node>/environ`: `SHOT_LEVEL_ASSEMBLY=false`, `KEYFRAME_CANDIDATES=false`. The 4-phase plan says P1 flags enabled. |
| Keyframe candidates | **Not active** | `commands.service.ts:896` sets count 1 when flag off; S1E1 `keyframe_candidate_count=1`; 0 `keyframe_url` rows. |
| Artifact manifest | **Not proven** | `episodes.artifact_manifest={}`; no media render. |
| Readiness UI | **Files present, not verified** | Android `SceneDetailScreen.kt`, `QCScreen.kt` exist; `ReviewInboxScreen.kt` unchanged since Nov 11; no build/runtime proof in this audit. |
| Multi-view references | **Not done** | No implementation found; plan itself lists as follow-up. |
| Advanced final QC | **Not done** | Basic duration/audio checks only; no advanced QC implementation found. |

**P1 remaining before calling it done:**

1. Enable and verify `SHOT_LEVEL_ASSEMBLY` and `KEYFRAME_CANDIDATES` in the actual runtime, not just code.
2. Make WF-02 emit shot/camera/continuity/scene-state data; currently the DB columns are empty defaults.
3. Generate and persist actual keyframes; `keyframe_url` is null for all 82 clips.
4. Prove artifact manifest persistence on a real render.
5. Prove narrative memory write/read with non-zero rows; current project memory is empty.
6. Build and verify Android readiness/QC UI against real P1 payloads.
7. Implement multi-view references and advanced QC only after P0 clean lock.

### 1.5 Phase 3 / P2 scale/observability

**Status: partial metrics only.**

- Metrics counters exist: `observability/metrics.ts`, `observability.routes.ts:42` (`/v1/anime/metrics`), counters in callbacks/supervisor/gateway.
- Alerts are not implemented: no alert rules/dashboards found.
- Provider capability registry is not implemented as a registry; only `capability_registry` health upsert at `brain.worker.ts:10`.
- Optional ViMax transitions and advanced final QC are not implemented.

**P2 remaining:** alert rules, provider capability metadata/routing, optional transitions behind GPU budget, advanced audio/video/subtitle QC, dashboards.

### 1.6 Proof-based runtime model audit

#### 1.6.1 Does the live system actually invoke Svara + SNAC, or fall back?

**Answer: it falls back to non-commercial MMS VITS in practice.**

Proof:

- CPU worker model IDs:
  - `SVARA_MODEL_ID=kenpath/svara-tts-v1` at `ai-cpu-worker/main.py:35`
  - `SNAC_MODEL_ID=hubertsiuzdak/snac_24khz` at `:36`
  - `VITS_HINDI_MODEL_ID=facebook/mms-tts-hin` at `:37`
  - `VITS_ENGLISH_MODEL_ID=facebook/mms-tts-eng` at `:38`
- Default engine mode: `SVARA_ENGINE_MODE=AUTO` at `main.py:40`.
- Svara is only attempted when Hindi and `FULL_LLM`, or `AUTO` + CUDA: `main.py:465-468`.
- On Svara exception it prints fallback and proceeds to VITS: `main.py:491-495`.
- The VITS path always loads MMS: `main.py:494-504`.
- The response license label proves which path ran: `main.py:570-582`.
- Runtime DB proof: 28/28 recent `/v1/tts/svara` `worker_jobs` completed with `license="CC-BY-NC-4.0 (MMS Hindi VITS; DEV/TEST ONLY)"`; zero Apache Svara licenses.
- Therefore the provider label `"Svara TTS"` in requests is misleading: the actual audio is MMS Hindi VITS.
- B2 GPU path is broken: `storywf03.json:665` calls `${primary_gpu_url}/v1/tts/supertonic`; Kaggle worker has no `/v1/tts` route (`ai-kaggle-worker/main.py:303` image, `:560` video, `:676` health only).
- CPU `/v1/tts/supertonic` is only an alias of the same pipeline: `main.py:607-609`.

#### 1.6.2 Exact models/URLs used in practice

| Use | Current actual path | License/status |
|---|---|---|
| Hindi dialogue | `facebook/mms-tts-hin` via CPU worker VITS | CC-BY-NC-4.0, dev/test only; 28/28 recent jobs |
| English dialogue | `facebook/mms-tts-eng` via same VITS path | CC-BY-NC-4.0, dev/test only; code path at `main.py:396-400` |
| Svara Hindi | `kenpath/svara-tts-v1` + `hubertsiuzdak/snac_24khz` | Code present at `main.py:364-385`; not used in recent runtime |
| GPU TTS | `/v1/tts/supertonic` on Kaggle | 404 — no route |
| BGM | `bgm_library` CC0 rows, e.g. `default_ambient.wav`, `battle_default.wav` | CC0; selector does not fetch license |
| BGM fallback | `https://raw.githubusercontent.com/bnaisolution/anime-audio-assets/main/bgm/default_ambient.wav` | CC0 default; `storywf03.json:902` |
| SFX | `sfx_library` CC0 rows: `rain_ambience`, `bell_toll`, `sword_draw`, `thunder_rumble`, `door_creak` | CC0; selector does not fetch license |
| SFX fallback | silence (`DEFAULT_SILENCE_00`) | No audio; `storywf03.json:902` |
| Voice default | `characters.voice_config` default Edge `hi-IN-MadhurNeural` | `001_full_schema.sql:5081`; not commercial-safe by policy |

Current BGM/SFX selector behavior:

- `storywf03.json:902` fetches only `file_url` via `unpackLibrary`; it ignores `license`, `attribution_required`, and `usage_count`.
- Tier 1/2 picks the first matching row; no anti-repeat.
- `audio_usage_log` is written at `storywf03.json:943`, but no read/cooldown/usage_count update.
- `audio_usage_log` count for S1E1 = 0; `voice_continuity_log` count = 0.
- `bgm_library`/`sfx_library` `usage_count` remains 0.

#### 1.6.3 Kaggle runtime cache for Svara + SNAC on shared GPU_1

**Constraint:** public Kaggle dataset `/kaggle/input/anime-engine-models-v1` already holds SDXL-Lightning, AnimateDiff, LivePortrait, MuseTalk; do not add TTS weights to it.

**Recommended runtime design:**

1. **No dataset writes.** Mount remains read-only: `DEFAULT_MOUNT_PATH="/kaggle/input/anime-engine-models-v1"` at `ai-kaggle-worker/main.py:45`.
2. **Ephemeral HF cache.** Set `HF_HOME=/kaggle/temp/hf`, `TRANSFORMERS_CACHE=/kaggle/temp/hf`, `HF_HUB_DISABLE_TELEMETRY=1`; fall back to `/root/.cache/huggingface` only if `/kaggle/temp` lacks space. Preflight `shutil.disk_usage` before download; fail closed with `TTS_CACHE_DISK_INSUFFICIENT`.
3. **Pinned revisions.** Download `kenpath/svara-tts-v1` + `hubertsiuzdak/snac_24khz` at pinned revisions into runtime cache; do not commit weights, do not write to dataset.
4. **Shared GPU_1 sequential mode.** Keep one `TTS_ONLY` worker mode. Before TTS: `del MODEL_CACHE["musetalk"/"liveportrait"]` if present, `gc.collect()`, `torch.cuda.empty_cache()`, then check `torch.cuda.mem_get_info(1)`. Load Svara+SNAC, run one request under a lock, then unload or keep only the active TTS model.
5. **One request at a time.** `TTS_LOCK` / single-flight queue; batch size 1; no concurrent visual + TTS on GPU_1. `batchSize: 1` remains.
6. **VRAM guard.** If free VRAM below threshold after unload, return `503 GPU_VRAM_INSUFFICIENT`; never fall back to MMS/CPU.
7. **Session lifecycle.** On session start, verify cache; on stop, clear TTS cache and `torch.cuda.empty_cache()`; `kaggle_sessions` heartbeat remains unchanged.
8. **No Chatterbox.** Do not add Chatterbox weights, perth watermark, or reference-audio conditioning in Phase B. Svara speaker tags are the primary voice path.
9. **No `/v1/tts/supertonic`.** Remove/return 404 after Phase B; no misleading alias.

---

## 2. Reference Pattern Extraction

### 2.1 ViMax orchestration/checkpoint/contract patterns

Repo: `https://github.com/HKUDS/ViMax`  
Commit: `01b4696ebb54805dc465f5f815f5ee87891909d8` (MIT)

Borrow only:

- `agents/character_extractor.py`: structured extraction with validation/retry.
- `pipelines/script2video_pipeline.py`: staged pipeline, artifact checkpointing, per-shot dependency events, reuse-if-exists.
- `interfaces/character.py`, `interfaces/shot_description.py`: typed contracts.
- `agents/storyboard_artist.py`, `agents/scene_extractor.py`: scene/shot planning.

Adaptation:

- Character portrait registry → durable **audio artifact registry** keyed by `project_id`, `season_no`, `episode_no`, `scene_order`, `engine`, `license`, `content_hash`.
- Local working-dir cache → DB/object-storage-backed manifest; no local-only state.
- Per-shot events → TTS-ready / render-ready checks in WF-03.
- Do not copy ViMax dependencies or its buggy pipeline wholesale.

### 2.2 FFmpeg mastering and anti-repeat

- Final integrated loudness: `-16 LUFS`.
- True peak: `<= -1.5 dBTP`.
- Per-clip voice headroom: `-18 LUFS` (not final `-16` at every clip).
- Final chain: EQ → light compression → `sidechaincompress` BGM ducking → `amix` → `alimiter` → `loudnorm=I=-16:TP=-1.5:LRA=11` → 48kHz.
- BGM/SFX selection must be license-aware, deterministic, cooldown-based, and logged.
- No repeated BGM URL within cooldown window; no repeated SFX beyond per-episode cap.
- No default BGM/SFX without a license record; fallback must be explicitly CC0 and logged.

### 2.3 Svara-TTS primary

- Svara + SNAC are the primary path: `kenpath/svara-tts-v1` + `hubertsiuzdak/snac_24khz`.
- Svara speaker tags from `VOICE_ACOUSTIC_MAP` (`main.py:46-82`).
- 24kHz SNAC output; CPU master resamples to 48kHz.
- No Chatterbox watermark in production.
- No Chatterbox dataset/cache bloat; no perth watermark dependency.
- Chatterbox reference-conditioning pattern may be studied later, but it is **out of Phase B scope**.

---

## 3. Phase A — CPU FFmpeg Mastering + Authoritative Anti-Repeat BGM/SFX

**Gate:** Phase A starts only after P0 scope is explicitly accepted. Phase A must pass before Phase B.

**Implementation status (2026-11-29):** Phase A code is implemented, deployed, and its synthetic end-to-end exit gate **PASSED**. Full S1E1 production media replay remains pending and is not part of this synthetic proof.

- A1/A2/A3/A4: implemented in CPU `main.py`, WF-03, migration `026_audio_usage_license.sql`, and the backend workflow DB RPC proxy.
- CPU `main` commits: `3237634`, `9442a88`, `b097ef5`, `89b1338`, `2021386`.
- Backend image deployed; live `storywf03` imported/published; n8n healthy.
- Synthetic E2E worker run `46281151636` from `2021386`; sample episode `9002` with BGM/SFX.
- Render result: HTTP `200`, `-16.0 LUFS` integrated, true peak `-3.1 dBTP`, AAC 48kHz stereo, 2.0s.
- Independent ffprobe/ebur128 on downloaded final media matched `-16.0 LUFS`, `-3.1 dBTP`, 48kHz.
- RPC `record_audio_usage` via backend returned `{"inserted":2,"bgm_updates":1,"sfx_updates":1}`; `audio_usage_log` rows and `usage_count` increments verified.
- Backward compatibility job `9001` omitted `audio_selection`, rendered HTTP `200`, `selection_rows=0`; silence-only audio was expected and not used for the loudness gate.
- Fixed `measure_audio_stats` in `2021386`: parse final ebur128 summary instead of first frame; report `sample_rate_hz`/`channels`.
- Cleanup completed: synthetic `audio_usage_log` rows deleted, `usage_count` reset, synthetic `worker_jobs` deleted, private storage object removed.

### 3.1 A1 — Selection contract (WF-03 → CPU worker)

Files:

- `/home/ec2-user/ai-backend/n8n-workflows/storywf03.json`
- `/home/ec2-user/ai-cpu-worker/main.py`
- new migration (see A4)

Changes:

- WF-03 fetches `license`, `attribution_required`, `usage_count` for BGM/SFX.
- Add optional `audio_selection` to `ffmpeg_cpu_payload`:
  - `bgm_candidates[]`: `track_name`, `genre`, `mood`, `file_url`, `license`, `usage_count`
  - `sfx_candidates[]`: `sfx_name`, `category`, `file_url`, `license`, `usage_count`
  - `recent_usage[]`: last N `audio_usage_log` rows
  - `cooldown_episodes`, `cooldown_scenes`, `license_allowlist`
- Keep old payload shape working if `audio_selection` is absent.
- Do not send unbounded library rows; filter by requested category/mood/category set.

### 3.2 A2 — CPU authoritative anti-repeat algorithm

Files:

- `/home/ec2-user/ai-cpu-worker/main.py`

Rules:

- License allowlist only: `CC0`, `public_domain`, `royalty_free`, approved commercial licenses.
- Reject `CC-BY-NC`, unknown, empty license.
- Exclude same `resolved_url` as previous scene.
- Exclude URLs used in last `cooldown_episodes` episodes.
- SFX per-episode repeat cap + cooldown.
- Score: license allowed → cooldown pass → `usage_count` ascending → deterministic hash tie-break.
- Fallback: default CC0 BGM allowed and marked `TIER_3`; SFX silence allowed; TTS never falls back.
- Return selected BGM/SFX + `selection_reason` + `license` in render response.

### 3.3 A3 — FFmpeg mastering

Files:

- `/home/ec2-user/ai-cpu-worker/main.py`

Changes:

- Per-clip voice: highpass 80Hz, presence EQ, light compression, `loudnorm=I=-18:TP=-2:LRA=11`.
- Final master: BGM base ~0.25, sidechain ducking `-8dB`, SFX controlled, `amix`, `alimiter`, `loudnorm=I=-16:TP=-1.5:LRA=11`, `aresample=48000`.
- Honor `crossfade_ms`; remove hardcoded `-14` master.
- Output AAC 192k, 48kHz.
- Do not double-normalize: per-clip headroom then final master.

### 3.4 A4 — Persistence

Files:

- new migration, e.g. `supabase/migrations/026_audio_usage_license.sql`
- `/home/ec2-user/ai-backend/n8n-workflows/storywf03.json`

Changes:

- `audio_usage_log`: add `scene_order`, `license`, `engine`, `selection_reason` if missing.
- Index: `(project_id, audio_type, resolved_url, created_at desc)`.
- On successful render: insert usage rows; atomically increment `bgm_library.usage_count` / `sfx_library.usage_count`.
- Do not increment on failed render.
- `voice_continuity_log` is Phase C, not A.

### 3.5 A5 — Verification gate

Must pass:

- License filter unit tests: CC0 allowed; CC-BY-NC rejected; missing license rejected.
- Cooldown simulation: 100 episodes with enough candidates for the 8-episode window (e.g., 40 BGM/40 SFX for 5 scenes x 8 episodes); no repeat inside window. With a 3-candidate pool, the algorithm must fall back to least-recent without crashing.
- Same scene repeated: no same BGM URL.
- FFmpeg sample: integrated loudness `-16 ±0.5 LUFS`, true peak `<= -1.5 dBTP`, 48kHz, no clipping.
- `audio_usage_log` rows + `usage_count` increments correct.
- Backward compatibility: old payload without `audio_selection` still renders.
- Rollback flag: `AUDIO_ANTI_REPEAT_ENABLED=false` restores old selection; `AUDIO_MASTER_LUFS` configurable.

**Verification result (2026-11-29): PASS**
- License/cooldown: `42 passed` local; remote Python 3.9 manual `7 passed`; CI `Worker Static Tests` success for `2021386`.
- 100-episode cooldown + exhausted-pool fallback: PASS.
- Same-scene repeat / license deny: PASS.
- FFmpeg sample: `-16.0 LUFS`, `TP -3.1 dBTP`, `48kHz`, stereo, no clipping.
- `audio_usage_log` + `usage_count`: PASS via live RPC.
- Backward compatibility: PASS (no `audio_selection`, render `200`).
- Rollback flag: `AUDIO_ANTI_REPEAT_ENABLED=false` unit-tested; `AUDIO_MASTER_LUFS` configurable.

**Phase A exit:** PASSED for synthetic E2E; no Phase B edits yet. Full S1E1 production media replay remains a separate production gate.

---

## 4. Phase B — Kaggle GPU Svara-TTS Runtime Cache + Fail-Closed Cleanup

**Gate:** Phase A passed. P0/P1 gates unchanged.

### 4.1 B1 — Runtime cache and GPU_1 lifecycle

Files:

- `/home/ec2-user/ai-kaggle-worker/main.py`

Changes:

- Add `TTS_ONLY` mode.
- Runtime cache: `HF_HOME=/kaggle/temp/hf`; pinned revisions; preflight disk; no dataset writes.
- GPU_1 sequential: unload MuseTalk/LivePortrait, `clear_vram(DEVICE_1)`, load Svara+SNAC, one request, unload.
- VRAM preflight and `503 GPU_VRAM_INSUFFICIENT`.
- No Chatterbox weights, no perth watermark, no reference-audio dependency.
- Health endpoint reports TTS loaded state + free VRAM + cache path.

### 4.2 B2 — Endpoints

Files:

- `/home/ec2-user/ai-kaggle-worker/main.py`
- `/home/ec2-user/ai-backend/n8n-workflows/storywf03.json`

Changes:

- Add `POST /v1/tts/svara` on Kaggle.
- Remove/404 `/v1/tts/supertonic`; no alias.
- Request: `text`, `voice_id`, `speaker_tag`, `language`, `emotion`, `pitch_multiplier`, `rate_multiplier`, `request_id`.
- Response: `ok`, `engine`, `license`, `language`, `duration_sec`, `audio_url`, `file_size_bytes`, `request_id`.
- Bearer auth aligned with `kaggle_sessions.worker_token`.
- Idempotency by `request_id`; one in-flight TTS per session.

### 4.3 B3 — WF-03 switch

Changes:

- B1 → GPU `/v1/tts/svara` with `primary_gpu_url`.
- B2 → fail closed; no broken `/v1/tts/supertonic` call.
- Remove CPU TTS branch after one successful GPU episode; keep FFmpeg on CPU.
- Do not enqueue TTS in `worker_jobs`; GPU direct HTTP remains per existing WF-03 design.

### 4.4 B4 — Fail-closed removal

- Remove MMS VITS from production path.
- Remove Edge TTS default from production voice selection.
- Unknown/non-commercial license → job fails.
- No silent fallback to CPU/Microsooft/MMS.
- `health` must no longer advertise `DEV_TEST`.

### 4.5 B5 — Verification gate

- 3 voices × Hindi; all responses `engine=svara`, `license` commercial-approved.
- 24kHz output; CPU master resamples to 48k.
- 20 repeated requests with same `request_id`: no duplicate audio.
- GPU_1: visual model unloaded; free VRAM above threshold; no OOM.
- No dataset writes; `df` on dataset mount unchanged.
- `/v1/tts/supertonic` returns 404.
- WF-03 B1 succeeds; B2 cannot silently succeed.
- Rollback flag: `TTS_ENGINE_MODE=disabled` pauses production, does not fall back to MMS.

**Phase B exit:** all above pass; no Phase C edits yet.

---

## 5. Phase C — End-to-End WF-02/WF-03/Supabase Wiring + Single Test Episode

**Gate:** Phase B passed. P1/P2 remain gated until P0 clean lock.

### 5.1 C1 — Migration

Add:

- `audio_usage_log`: `scene_order`, `license`, `engine`, `selection_reason`.
- `voice_continuity_log`: ensure columns used: `project_id`, `episode_no`, `character_code`, `engine`, `reference_hash` (if applicable), `pitch`, `rate`, `duration_sec`, `created_at`.
- `clips`: `audio_engine`, `audio_license`, `tts_cache_key` if not already represented in `voice_modifiers`.
- Optional `characters.tts_engine`; no Chatterbox/reference fields in this phase.
- Indexes for audio usage cooldown.

### 5.2 C2 — WF-02

- Add `tts_engine`/`license` to `character_voice_map` and clips `voice_modifiers`.
- Keep `voice_id`/`voice_model` as Svara identifiers; do not label MMS as Svara.
- No shot/camera work here; that remains P1-gated.

### 5.3 C3 — WF-03

- B1 GPU Svara; B2 fail closed.
- Validate `engine=svara`, `license` allowed, `audio_url` present.
- `AUDIO_READY` only after valid response.
- Pass `audio_selection` to CPU worker; log `audio_usage_log`; increment `usage_count`.
- Write `voice_continuity_log` on successful TTS.
- No MMS/Edge/Supertonic.

### 5.4 C4 — Single test episode gate

Use one episode, 2-3 characters, 6 scenes, Hindi + English line.

Must verify:

- WF-02 single execution; no duplicate; strict gates pass.
- All dialogue clips have GPU Svara audio; no MMS/Edge/Supertonic.
- `clips.voice_modifiers.engine=svara`; license allowed.
- `audio_usage_log` rows; no BGM repeat inside cooldown; `usage_count` increment.
- `voice_continuity_log` rows.
- `ffprobe`: duration, 48kHz.
- `ebur128`: `-16 LUFS ±0.5`, true peak `<= -1.5 dBTP`.
- `output_media.final_video_url` non-empty; command not `SUCCEEDED` without media.
- No duplicate terminal callback.

### 5.5 C5 — Rollout

1. Shadow: GPU Svara generated but not used.
2. GPU primary: CPU TTS disabled.
3. GPU only: MMS/Edge/Supertonic removed.
4. Canary one episode; then 3 episodes; then 100-episode batch.

Rollback: pause episode + flag off. **Never** fall back to MMS/Edge/non-commercial.

---

## 6. Risks, Rollback Rules & Gate Checklist

### 6.1 Risk table

| Risk | Mitigation | Check |
|---|---|---|
| MMS silently used | Remove MMS from production; assert license; fail closed | 0 CC-BY-NC jobs |
| GPU_1 OOM | Unload visual models; sequential TTS; VRAM preflight | free VRAM above threshold |
| Kaggle dataset bloat | Runtime HF cache only; no dataset writes | dataset mount unchanged |
| Session 12h/tunnel loss | Idempotent request; resume; health | retry same request |
| BGM/SFX repetition | Cooldown + usage_count + deterministic hash | 100-episode simulation |
| License leakage | Fetch/validate license; reject unknown/NC | negative test fails |
| Loudness wrong | Final `-16 LUFS`, TP `-1.5`; `ebur128` | ±0.5 LUFS |
| Duplicate dispatch | Keep WF-02 120s timeout/retry-off/pacing | one execution |
| Chatterbox watermark | Do not use Chatterbox in Phase B | no perth dependency |
| P1 flags off | Set flags only after P0 clean lock | runtime env true |
| `SUCCEEDED` without media | Supervisor media gate | output_media required |
| `supertonic` 404 | Remove endpoint and branch | 404 expected |

### 6.2 Rollback rules

- `AUDIO_ANTI_REPEAT_ENABLED=false` → old selection; no schema rollback needed.
- `AUDIO_MASTER_LUFS` → configurable; rollback to previous value.
- `TTS_ENGINE_MODE=disabled` → pause; no MMS fallback.
- Workflow rollback → restore backup JSON; re-import; verify IDs unchanged.
- Migration rollback files required for every new migration.
- Never delete S1E1 fixture rows.

### 6.3 Gate checklist

- [x] P0 replay scope explicitly accepted as plan-only (2026-11-29).
- [ ] Full S1E1 media replay before production rollout and before P1/P2 is called complete.
- [ ] P0 `EPISODE_DURATION_MISSING` hard fail implemented.
- [ ] P0 no `SUCCEEDED` without media.
- [ ] P0 exactly one terminal callback.
- [ ] P1/P2 remain paused until P0 clean lock.
- [x] Phase A license/cooldown tests pass (100-episode window + exhausted-pool fallback).
- [x] Phase A `-16 LUFS` / `-1.5 dBTP` / 48kHz real render passes (episode 9002).
- [x] Phase A `audio_usage_log` rows + `usage_count` increments pass.
- [x] Phase A old payload without `audio_selection` renders.
- [x] Phase A `AUDIO_ANTI_REPEAT_ENABLED=false` rollback flag unit-tested.
- [x] Phase A synthetic rows, counts, jobs, and storage object cleaned up.
- [ ] Phase B Svara runtime cache uses no dataset writes.
- [ ] Phase B GPU_1 sequential unload/load passes.
- [ ] Phase B 0 MMS/Edge/Supertonic production jobs.
- [ ] Phase C single test episode passes all checks.
- [ ] Rollback flags documented and tested.

---

## 7. Immediate Next Step

1. P0 replay scope: **ACCEPTED AS PLAN-ONLY (2026-11-29)**.
2. Phase A synthetic E2E: **PASSED (2026-11-29)**.
3. Do not start Phase B until explicitly authorized. Full S1E1 production media replay remains required before production/P1/P2.
4. P1/P2 remain gated until the production media gate is explicitly passed.
