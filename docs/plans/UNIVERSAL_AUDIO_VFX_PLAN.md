# Universal Multi-Genre BGM/SFX Library + CPU/FFmpeg VFX — Architecture Plan

**Version:** v1.1 (plan only — approved decisions locked)
**Date:** 2026-11-29
**Status:** PLAN ONLY — zero code, workflow, migration, DB, Docker, or `.env` changes made.
**Prerequisite gates:** Phase A and Phase B in `docs/plans/AUDIO_100EP_UPGRADE_PLAN.md` must be closed before any item here is implemented.
**Hard constraint:** This document does not modify and must not be used to modify `docs/plans/AUDIO_100EP_UPGRADE_PLAN.md`.
**Decision state:** All three architecture decisions are **LOCKED** (see §0.1). No further option debate is required before implementation.

---

## 0. Verification Method & Guardrails

Everything below was read directly from the live repository (read-only):

- `/home/ec2-user/ai-backend/src/**`
- `/home/ec2-user/ai-backend/supabase/migrations/**`
- `/home/ec2-user/ai-backend/n8n-workflows/**`
- `/home/ec2-user/ai-cpu-worker/main.py`, `worker_poll.py`
- `/home/ec2-user/ai-kaggle-worker/main.py`

No `.env` values, tokens, DSNs, or keys are reproduced here. All facts are cited to file paths (and line numbers where stable). Items marked **PROPOSED** are designs, not current behaviour. Items marked **VERIFIED** exist in the repo today.

---

## 0.1 Approved Decisions (LOCKED — 2026-11-29)

These decisions supersede the option lists elsewhere in this document. Where an older section still says "decision required" or lists Options A/B/C, this section is authoritative.

### Decision 1 — Catalog Ownership: Option 1A (LOCKED)

- **Global Starter Pack** stays in `bgm_library` and `sfx_library`. Both remain read-only shared catalogs covering all **14 genres** and **8 visual mediums**.
- **New tenant/user-scoped table `audio_library_items`** holds custom and auto-fetched assets. Required columns: `tenant_id`, `user_id`, `kind`, `category`, `mood`, `medium_tags`, `content_hash` (dedupe), `license`, `license_url`, `attribution_required`, `attribution_text`, `source`, `source_id`, `storage_provider`, `file_url`/`file_id`, `usage_count`, timestamps.
- **P0 prerequisite fix (blocks starter-pack rollout):** `sfx_library` is missing the `attribution_required` column that WF-03 already selects. Fix must land before Stage 3 (Starter Pack Seed). Either add the column via migration or remove it from the WF-03 select — the migration path is preferred for parity with `bgm_library`.
- Do **not** migrate or widen `bgm_library`/`sfx_library` with tenant columns in this roadmap. They are the shared starter catalog only.

### Decision 2 — Auto-Fetch Architecture: Backend Hybrid (LOCKED)

- Auto-fetch runs **strictly in the backend**. The CPU worker must **never** hold or use third-party audio API keys, and must never call an audio provider directly.
- **3-step hybrid resolution on cache miss:**
  1. Check the user's `audio_library_items` first, then the Global Starter Pack (`bgm_library`/`sfx_library` + starter manifest).
  2. If missing and the user has a **BYOD external audio API key** (e.g. Freesound) in `user_infrastructure`, fetch **verified CC0** audio, store the binary in the user's BYOD storage (Telegram/S3/custom), and insert a row into `audio_library_items` with `content_hash`.
  3. If **no BYOD key** is configured, check a **platform free CC0 index**; if still missing, gracefully fall back to the closest Starter Pack tag (or silence for SFX). Renders must **never fail** because of a miss.
- The CPU worker may only call the backend endpoint (`POST /v1/anime/internal/audio/fetch-on-miss`) and must keep final selection authority; all provider keys stay server-side.

### Decision 3 — VFX Contract Depth: Option B with Option A Fallback (LOCKED)

Built in **two safe sub-phases**:

- **VFX Sub-Phase 1 (CPU Engine + Option A fallback):** Implement a deterministic FFmpeg VFX engine in `ai-cpu-worker` covering transitions (`xfade`), `impact_shake`, `flash`, and subtle medium-aware colour grading across the `ANIME / MANHWA / 3D / 2D_ANIMATION / LIVE_ACTION` families. It derives smart defaults from existing `emotion`, `visual_medium`, and `camera_motion_type` whenever explicit fields are absent.
- **VFX Sub-Phase 2 (Option B full control):** Extend DB schema (`transition_in`, `transition_out`, `camera_json`, etc.) and the `WF-02` prompt/output contract so WF-02 explicitly directs scene-level transitions and VFX. Sub-Phase 1 remains the automatic fallback for legacy scenes or missing fields.
- Zero GPU cost in both sub-phases. `VFX_ENABLED=false` must reproduce today's `concat` path exactly.

---

## 1. Verified System Map

### 1.1 Exact Supported Genres (VERIFIED)

Source of truth: `src/modules/anime/prompts/creative.registry.ts:22-116` (`GENRE_DEFINITIONS`).

| # | Key | Title | Aliases (normalized) |
|---|---|---|---|
| 1 | `action` | Action | action, action adventure |
| 2 | `fantasy` | Fantasy | fantasy, high fantasy |
| 3 | `dark_fantasy` | Dark Fantasy | dark fantasy, grimdark |
| 4 | `action_fantasy` | Action Fantasy | action fantasy, action / fantasy, action-fantasy, fantasy action |
| 5 | `thriller` | Thriller | thriller, suspense |
| 6 | `horror` | Horror | horror, supernatural horror |
| 7 | `romance` | Romance | romance, romantic drama |
| 8 | `comedy` | Comedy | comedy, humor |
| 9 | `sci_fi` | Sci-Fi | sci fi, sci-fi, science fiction, scifi |
| 10 | `mystery` | Mystery | mystery, detective |
| 11 | `drama` | Drama | drama, character drama |
| 12 | `slice_of_life` | Slice of Life | slice of life, slice-of-life, daily life |
| 13 | `mythology` | Mythology | mythology, myth, epic mythology |
| 14 | `music` | Music | music, musical |

Additional verified genre facts:

- Projects may carry **multiple genres**. `parseGenreList` merges project + season genres (`creative.registry.ts:342-384`; `commands.service.ts:327-348`).
- Defaults that appear in code: `'Action / Fantasy'` (`reads/lore.routes.ts:306`, `project.setup.service.ts:60`), `'Dark Fantasy'` (`reads/projects.service.ts:145`), `'Action Fantasy'` (`commands.service.ts:409`), and `'Anime'` only as a UI fallback string (`ai/ai.routes.ts:52`).
- Genres are **not** a DB enum; `projects.genre` is free text (`001_full_schema.sql` projects table; `tenantSchema.ts` `genre text`). The 14 keys above are the canonical registry, not a hard DB constraint.

### 1.2 Exact Supported Visual Mediums (VERIFIED)

Source of truth: `src/modules/anime/prompts/creative.registry.ts:118-168` (`MEDIUM_DEFINITIONS`), enforced by `supabase/migrations/008_prompt_medium_check.sql`.

| # | Key | Title | Aliases |
|---|---|---|---|
| 1 | `ANIME` | ANIME | anime, japanese animation, cel animation |
| 2 | `MANHWA` | MANHWA | manhwa, korean webtoon, webtoon |
| 3 | `3D` | 3D | 3d, 3d animation, cgi, three dimensional |
| 4 | `2D_ANIMATION` | 2D ANIMATION | 2d, 2d animation, 2d-animation, traditional animation |
| 5 | `REAL_HUMAN` | REAL_HUMAN | real human, real_human, photoreal human, live human |
| 6 | `LIVE_ACTION` | LIVE_ACTION | live action, live_action, cinematic live action |
| 7 | `CINEMATIC` | CINEMATIC | cinematic, cinematic illustration |
| 8 | `HYBRID` | HYBRID | hybrid, mixed media, hybrid animation |

Additional verified medium facts:

- Default medium is `ANIME` (`canonicalMediumKey` in `creative.registry.ts:322-329`).
- `REAL_HUMAN`, `LIVE_ACTION`, `CINEMATIC` are grouped as a live-action render family in `commands.service.ts:699`.
- `storywf03.json` contains a hard-coded fallback prefix map for all 8 mediums (node `Cache Evaluator & Stage Resolver`).
- `008_prompt_medium_check.sql` constrains `user_system_prompts.visual_medium` to exactly these 8 keys.

### 1.3 Current Audio Handoff (VERIFIED)

#### WF-02 (`n8n-workflows/storywf02.json`)

Stage-2 scene analyzer emits and persists:

- `bgm_hint` → object `{ category, mood }`, default `category='cinematic_anime'`, `mood=emotion` (`storywf02.json` Stage-2 Parser).
- `sfx_hint` → array of **free-form strings** (no taxonomy validation); `sfx_hints` stored on clips as a JSON string.
- `camera_motion_type` → validated against `ALLOWED_CAMERA = {NONE, PAN, ZOOM, KEN_BURNS}`.
- `emotion` → validated against `ALLOWED_EMOTIONS = {neutral, anger, joy, sadness, fear}`.
- `routing_type` / `gpu_priority` (P0–P5) from Rule 37/38.
- `needs_image`, `needs_voice`, `needs_lipsync`, `needs_motion`, `needs_expression`, `needs_camera_motion`, `needs_subtitles`, `needs_bgm`, `needs_sfx`, `mouth_visible`.

WF-02 does **not** emit or persist: `transition_in`, `transition_out`, `camera_json`, `shot_manifest`, `continuity_json`, `shot_id`, `shot_order`, `shot_type`, `camera_idx`, `parent_scene_order`, `first_frame_url`, `last_frame_url`. Verified by zero grep matches in `storywf02.json`.

#### WF-03 (`n8n-workflows/storywf03.json`)

- Fetches `bgm_library` through the backend workflow DB gateway with
  `select=id,track_name,genre,mood,file_url,duration_sec,license,attribution_required,usage_count`.
- Fetches `sfx_library` with
  `select=id,sfx_name,category,file_url,duration_sec,license,attribution_required,usage_count`.
- Builds `audio_selection` (`bgm_candidates`, `sfx_candidates`, `recent_usage`, `cooldown_episodes: 8`, `cooldown_scenes: 2`, `license_allowlist`, `sfx_max_per_episode: 12`, `sfx_max_per_scene: 3`).
- Builds `ffmpeg_cpu_payload` with `scenes_manifest`, `filter_complex`, `raw_ffmpeg_command`, `telegram_upload`.
- Passes `transition_in`, `transition_out`, `camera_json`, `continuity_json`, `shot_manifest`, `shot_id`, `shot_order`, `shot_type`, `camera_idx`, `parent_scene_order`, `first_frame_url`, `last_frame_url` **through** from scene/clip rows.
- Posts `record_audio_usage` RPC after render (`storywf03.json:943`).
- Default audio base: `$env.GITHUB_AUDIO_LIBRARY_BASE_URL` or `https://raw.githubusercontent.com/bnaisolution/anime-audio-assets/main`.

#### CPU worker (`/home/ec2-user/ai-cpu-worker/main.py`)

Consumes:

- `camera_motion_type` for **still images only** (`KEN_BURNS`/`ZOOM` → `zoompan` push-in; `PAN` → horizontal `zoompan`; otherwise static scale).
- `bgm_hint`, `sfx_hint`, `audio_selection` for authoritative selection (`select_audio_for_scenes`, lines ~999-1118).
- `bgm_track_url`, `sfx_tracks`, `voice_*`, `image_input_*`, `video_input_*`, `duration_sec`, `subtitle_text`.

Ignores (only echoes into `artifact_manifest`):

- `transition_in`, `transition_out` (assembly uses `concat -c copy`, no `xfade`).
- `camera_json`, `continuity_json`, `shot_manifest`, `keyframe_url`, `first_frame_url`, `last_frame_url`.
- For **video streams**, `camera_motion_type` is ignored entirely (only scale/crop/fps).

Current selection behaviour:

- BGM: exact `genre==category && mood==mood` → category-only → any license-safe; cooldown by URL; previous-URL exclusion; fallback `DEFAULT_BGM_URL` (CC0) marked `TIER_3_DEFAULT_CC0`.
- SFX: exact `sfx_name` match → category substring match; cooldown; per-episode/scene caps; fallback `DEFAULT_SILENCE_00` (null URL).
- License allowlist/denylist enforced (`main.py:43-66`): allows CC0/public-domain/royalty-free/CC-BY/CC-BY-SA; rejects NC/unknown/empty.
- Every render logs `audio_usage_log` rows through the RPC.

#### Kaggle worker (`/home/ec2-user/ai-kaggle-worker/main.py`)

- No BGM/SFX selection and no VFX presets. It generates images (`/v1/generate-image`) and video (`/v1/gpu/video-assembly-line`).
- Has a small FFmpeg fallback path for LivePortrait that applies micro-zoom + colour grading, but this is not wired to `camera_json`/transitions.

### 1.4 `bgm_library` / `sfx_library` Schema (VERIFIED)

`bgm_library` (`001_full_schema.sql:4811-4826`):

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `track_name` | text NOT NULL | |
| `source` | text | |
| `mood` | text | |
| `genre` | text | matched against `bgm_hint.category` |
| `duration_sec` | integer | |
| `bpm` | integer | |
| `file_id` | text | |
| `file_url` | text | |
| `license` | text DEFAULT `'royalty_free'` | |
| `attribution_required` | boolean DEFAULT false | |
| `usage_count` | integer DEFAULT 0 | |
| `created_at` | timestamptz | |

`sfx_library` (`001_full_schema.sql:5838-5852`):

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `sfx_name` | text NOT NULL | matched exactly against `sfx_hint` tokens |
| `source` | text | |
| `category` | text | substring-matched against `sfx_hint` |
| `tags` | jsonb | |
| `duration_sec` | numeric(4,2) | |
| `file_id` | text | |
| `file_url` | text | |
| `license` | text DEFAULT `'royalty_free'` | |
| `usage_count` | integer DEFAULT 0 | |
| `created_at` | timestamptz | |

Verified gaps in these tables:

- **No `attribution_required` column on `sfx_library`**, yet WF-03 selects it. Because the node is `continueOnFail: true` + `alwaysOutputData: true`, this can silently produce an empty SFX catalog and force silence. This must be reconciled before Layer 2.
- No `user_id`, `tenant_id`, `content_hash`, `source_url`, `license_url`, or `attribution_text`.
- No RLS policy is created for either table in `001` (RLS is enabled but the backend uses the service role, so access is effectively global/service-only).
- No seeding script exists in the repo. Rows are seeded out-of-band; documented examples are `default_ambient.wav`, `battle_default.wav`, `rain_ambience`, `bell_toll`, `sword_draw`, `thunder_rumble`, `door_creak` (`docs/plans/AUDIO_100EP_UPGRADE_PLAN.md:188-190`).

`audio_usage_log` (`001_full_schema.sql:4765-4782` + `026_audio_usage_license.sql`):

- Base: `id, project_id, episode_no, clip_id, audio_type, audio_id, volume, start_ms, end_ms, created_at, resolved_code, resolved_url, fallback_tier, requested_hint`.
- Added by 026: `scene_order, license, engine, selection_reason, attribution_required`.
- `record_audio_usage(p_rows jsonb)` inserts rows and increments `bgm_library.usage_count` / `sfx_library.usage_count` by matching `file_url`.

### 1.5 BYOD & SaaS Architecture (VERIFIED)

**Tenancy**

- `anime_tenants`, `anime_tenant_members`, `anime_platform_settings` (`005_batch4_tenant_platform.sql`).
- `projects.tenant_id` added; legacy workspaces backfilled.
- Roles: `owner | admin | editor | reviewer | viewer` (`tenant.types.ts`).

**BYOD data planes**

- `anime_tenant_databases`: `mode ∈ {central, byod, platform_managed}`, `provider ∈ {supabase, postgres, platform}`, `encrypted_dsn`, `key_version`, `dsn_fingerprint`, `dsn_host`, `database_name`, `status`, `schema_version` (`011_hybrid_byod_wallet.sql`).
- `anime_tenant_project_index`: per-project `data_plane`, `cutover_status`.
- `anime_tenant_db_audit`: test/connect/disconnect/health/migrate/rollback/provision.
- BYOD schema is `anime_data.*`, generated by `TENANT_SCHEMA_SQL` (`tenant/tenantSchema.ts`). `TENANT_DATA_TABLES` lists 31 project tables and **includes `audio_usage_log` but not `bgm_library`/`sfx_library`**.
- Gateway routing (`internal/workflowGateway.routes.ts:335-361`, `workflowGateway.db.ts`):
  - `GLOBAL_READ_TABLES = {voice_catalog, bgm_library, sfx_library, kaggle_sessions}` → always central, read-only.
  - Other project tables → routed to the project's BYOD plane when active.
  - `record_audio_usage` is `centralOnly: true`.

**Per-user infrastructure / BYOD keys**

- `user_infrastructure`: `provider_type ∈ {kaggle, own_gpu, github_actions, groq, gemini, tts, ffmpeg, youtube, instagram, style_profile, custom}`, `config_encrypted`, `key_version`, `bound_tenant_id`, `fingerprint`, `status`, `is_default` (`001_full_schema.sql:5993-6006`, `005`).
- Encryption via `infrastructure/keyRegistry.ts` (`ANIME_ENCRYPTION_KEYS` versioned / `ANIME_ENCRYPTION_KEY` legacy) and `infrastructure.crypto.ts`.
- `infrastructure.repo.getActiveByUser(userId)` is the lookup path; storage resolves via `bound_tenant_id`.

**Storage providers (BYOD)**

`storage/storage.service.ts` + `storage.adapters.ts`:

| Provider | Required config | Upload path |
|---|---|---|
| `telegram` | `bot_token`, `storage_chat_id` | `sendDocument` |
| `s3_compatible` | `endpoint`, `bucket`, `region`, `access_key_id`, `secret_access_key` (+ optional `prefix`) | AWS SigV4 PUT |
| `custom_http` | `upload_url` (+ optional `bearer_token`, `download_url`) | HTTP PUT |

Telegram specifics:

- Stream bridge: `TELEGRAM_STREAM_BRIDGE_URL` (default `https://api.bnai.dpdns.org/v1/media/telegram`).
- Playback proxy: `GET /v1/media/telegram/:file_id` (`media/telegram.proxy.ts:35-80`), optional HMAC playback token (`media/telegram.playback.ts`), ownership checks via `telegram.media.repo.ts`.
- Output upload from CPU worker uses `TELEGRAM_BOT_TOKEN` + `TELEGRAM_STORAGE_CHAT_ID`; max 49 MB (`main.py:30-33`).

**SaaS control plane**

- `saas_plans` (`free`, `creator`, `studio` are `byod_required: true`; `managed` is `false`), `subscriptions`, `usage_ledger`, `onboarding_state`, `billing_events` (`021_saas_billing.sql`; defaults in `saas/saas.service.ts`).
- Platform wallet: `anime_platform_wallets` + `anime_platform_wallet_ledger` with idempotent `credit_anime_wallet` / `debit_anime_wallet` (`011`).

**CPU worker delivery**

- GitHub Actions pull worker (`ai-cpu-worker/.github/workflows/run-worker.yml`, `worker_poll.py`) claims `worker_jobs` from the backend over outbound HTTPS; no inbound URL/tunnel required.
- Also exposes inbound `/v1/ffmpeg/render-episode`, `/v1/tts/svara`, `/v1/tts/supertonic`.

### 1.6 Visual Field Reality Check (VERIFIED)

| Field | In DB? | Produced by WF-02? | Consumed by CPU? |
|---|---|---|---|
| `camera_motion_type` | `scenes` + `clips` | yes (NONE/PAN/ZOOM/KEN_BURNS) | yes, stills only |
| `transition_hint` | `clips` (`001:5121`, default `hard_cut`) | no | no |
| `transition_in` / `transition_out` | **no column** | no | no (payload null) |
| `camera_json` | `scenes`/`clips` via `024` | no | no |
| `continuity_json` | `scenes`/`clips` via `024` | no | no |
| `shot_manifest` | `scenes`/`clips` via `024` | no | no |
| `keyframe_url` | `scenes`/`clips` via `024` | no | no |
| `shot_id`, `shot_order`, `shot_type`, `camera_idx`, `parent_scene_order` | **no column** | no | no |
| `first_frame_url`, `last_frame_url` | **no column** | no | no |

Note: `storywf03` reads `scenes` with `select=*`; if new columns are added, they flow automatically. Any new field must also be added to `TENANT_SCHEMA_SQL` for BYOD parity.

### 1.7 Verified Gap Summary

1. **No starter pack provisioning.** Libraries are global and manually seeded; new SaaS/BYOD users get no owned starter set and no deterministic genre/mood coverage.
2. **No auto-fetch on miss.** A miss falls straight to `DEFAULT_BGM_URL` or silence. There is no source adapter, license verification of fetched assets, binary caching, or catalog insert.
3. **`sfx_library.attribution_required` mismatch** between WF-03 select and schema.
4. **No per-user/tenant audio isolation** and no content hashing/dedupe; `usage_count` is global.
5. **Transitions/VFX unused.** `transition_in/out` are null (no DB, no WF-02 output); `camera_json`/`shot_manifest` are stored but ignored; assembly is hard `concat`.
6. **`bgm_hint.mood` and `sfx_hint` are unconstrained free text**, so exact matching is brittle.
7. **No shared "audio item" abstraction**; `media_cache` is for text extraction, not audio binaries.
8. **BYOD DBs do not own libraries**; they only own `audio_usage_log`.

---

## 2. Layer 1 — Universal Starter Pack

### 2.1 Design Goals

- Every genre × medium combination has deterministic, license-safe BGM/SFX on first render.
- New SaaS/BYOD users are covered automatically with **no per-user binary duplication** and **no Supabase bloat**.
- Category keys must match what WF-02 already emits (`bgm_hint.category`, `sfx_hint`), so no prompt change is required to benefit.

### 2.2 Canonical Mood Set (PROPOSED, aligned to existing data)

Base moods are the 5 validated emotions (`neutral, anger, joy, sadness, fear`). Add cinematic moods that the LLM already tends to emit in free text:

`tension, epic, dread, mystery, romance, melancholy, hope, playful, awe, calm`.

Normalization rule: map any unknown `bgm_hint.mood` to the nearest base mood by a fixed synonym table; never fail a render on an unknown mood.

### 2.3 BGM Matrix (PROPOSED)

Categories are the 14 genre keys plus the existing default `cinematic_anime` and a generic `ambient`. Each cell lists moods that must exist. Minimum 2 tracks per populated cell; target 2–3 to satisfy the 8-episode cooldown.

| Category | Primary moods | Secondary moods |
|---|---|---|
| `cinematic_anime` (default) | neutral, tension, epic | hope, sadness |
| `action` | anger, epic, tension | neutral |
| `fantasy` | awe, hope, epic | mystery, calm |
| `dark_fantasy` | dread, tension, sadness | epic |
| `action_fantasy` | epic, anger, awe | tension |
| `thriller` | tension, fear, dread | neutral |
| `horror` | dread, fear, tension | sadness |
| `romance` | romance, hope, melancholy | calm, joy |
| `comedy` | playful, joy, neutral | hope |
| `sci_fi` | awe, mystery, tension | epic |
| `mystery` | mystery, tension, dread | neutral |
| `drama` | sadness, hope, melancholy | neutral, joy |
| `slice_of_life` | calm, hope, joy | melancholy |
| `mythology` | awe, epic, mystery | dread |
| `music` | joy, epic, melancholy | neutral |
| `ambient` | calm, neutral | tension |

Starter-pack BGM volume target: ~70–90 tracks. This is metadata + CDN binaries, not per-user rows.

### 2.4 SFX Matrix (PROPOSED)

SFX must map both to free-form `sfx_hint` tokens and to visual medium. Normalize hints to a canonical category with a synonym table.

**Canonical SFX categories**

`impact, whoosh, sword, blade_draw, explosion, magic, energy, rain, thunder, wind, fire, footsteps, door, bell, crowd, heartbeat, riser, transition, ui, vehicle, animal, water, cloth, body, ambient_loop, paper, glass, gun, scream`.

**Medium emphasis**

| Medium | Priority SFX | Avoid / use sparingly |
|---|---|---|
| `ANIME` | magic, energy, impact, whoosh, sword, riser | realistic foley, gun |
| `MANHWA` | whoosh, paper, impact, ink/texture, transition | heavy foley |
| `3D` | impact, cloth, vehicle, energy, whoosh | paper, ink |
| `2D_ANIMATION` | whoosh, boing/cartoon impact, ui, playful | realistic gun/foley |
| `REAL_HUMAN` | footsteps, cloth, door, body, water, vehicle | magic, anime energy |
| `LIVE_ACTION` | footsteps, cloth, gun, vehicle, glass, crowd | magic |
| `CINEMATIC` | riser, impact, whoosh, transition, ambient_loop | cartoon/UI |
| `HYBRID` | per dominant layer; default to `CINEMATIC` + `ANIME` mix | inconsistent mixes |

Starter-pack SFX target: ~60–100 one-shots + a small ambient loop set.

### 2.5 Delivery Model (PROPOSED, BYOD-safe, no Supabase bloat)

1. **Versioned manifest in repo** (e.g. `assets/audio/starter_pack_v1/manifest.json`): asset id, category, moods, medium tags, license (`CC0`/`public_domain` only), attribution, duration, sha256, relative URL, loop flag.
2. **Binaries on CDN/GitHub release**, following the existing pattern (`GITHUB_AUDIO_LIBRARY_BASE_URL` → `bnaisolution/anime-audio-assets`). Do not store binaries in Supabase.
3. **Global catalog rows are optional metadata only**, inserted idempotently by `(source, source_id)` or `content_hash`, with `source='starter_pack_v1'`. They are shared, not per-user.
4. **Per-user nothing until first use**: a new SaaS/BYOD user needs no copy step. The CPU worker resolves from the manifest/CDN, downloads, and uses it. If the user has BYOD storage, cache the binary there on first use (Telegram/S3/custom) and record a per-project `audio_usage_log` row.
5. **BYOD isolation**: starter pack is read-only shared content; user-fetched items live in user storage and, if catalogued, carry `tenant_id`/`user_id` (see §3.6).

### 2.6 Automatic Provisioning for New Users (PROPOSED)

- No bulk copy into the user's DB. Provisioning only ensures the global starter manifest version is visible to the gateway.
- `onboarding_state` gets an `audio_starter_pack_version` pointer (additive) so the UI can show "Starter pack v1 available".
- A user may opt into "cache starter pack to my storage" for offline/private use; that is an explicit job, not automatic.
- Starter pack remains usable on `free` plan with no external audio key.

---

## 3. Layer 2 — Auto-Fetch & Cache on Miss

### 3.1 Trigger Point (LOCKED — Decision 2)

A miss is defined as:

- BGM: `_select_bgm_candidate` would return `TIER_3_DEFAULT_CC0`; or
- SFX: `_select_sfx_candidate` returns `None` / `TIER_3_SILENCE_FALLBACK`.

New order of resolution (LOCKED — Decision 2):

1. User's `audio_library_items` (tenant/user-scoped custom + auto-fetched).
2. Global Starter Pack (`bgm_library`/`sfx_library` + starter manifest).
3. Auto-fetch in the backend (only if enabled and a BYOD audio key or platform CC0 index is available).
4. Deterministic fallback (closest Starter Pack tag, default CC0 BGM, or silence for SFX), always logged.

### 3.2 Where Fetch Runs (LOCKED — Backend only)

Auto-fetch runs **strictly in the backend service**, never in n8n and never in the CPU worker.

- CPU worker is ephemeral (GitHub Actions) and only receives user storage/Telegram config. It must not hold third-party audio API keys.
- Backend already owns `storage.service.putForUser`, tenant routing, encryption, and DB writes.
- New internal endpoint (design only): `POST /v1/anime/internal/audio/fetch-on-miss` authenticated by the workflow gateway token, returning a candidate `{file_url, license, attribution_required, duration_sec, source, source_id}`.
- CPU worker calls it on a miss (or WF-03 pre-resolves before dispatch). The backend resolves; the CPU worker keeps final selection authority and logs the tier.

### 3.3 Source & License Policy (PROPOSED)

Allowlist (commercial-safe, explicit only):

- CC0 / Public Domain (preferred).
- CC-BY / CC-BY-SA with attribution capture.
- Royalty-free only if the license text explicitly permits commercial use and redistribution in generated video.

Reject: CC-BY-NC, unknown, empty, "free for personal use", and any source without a machine-readable license URL.

Candidate sources to evaluate (each requires a license check at implementation time):

- Pixabay (Content License; verify current terms).
- Freesound with `license=CC0`.
- Openverse filtered to CC0/public domain.
- Internet Archive public-domain audio.

Do not scrape arbitrary sites. Do not use YouTube audio.

### 3.4 Fetch Flow (PROPOSED, step by step)

1. Normalize query: category + mood + medium + emotion → canonical tokens.
2. Search provider(s) in priority order with a bounded timeout.
3. For each result: read license metadata; reject if not allowlisted; capture `license_url`, `attribution_text`, `source`, `source_id`.
4. SSRF-safe download: HTTPS only, host allowlist, no redirects, max bytes (`WORKER_MAX_DOWNLOAD_BYTES` pattern), content-type allowlist.
5. `ffprobe` validation: audio stream, duration bounds, sample rate; reject corrupt/oversized.
6. Hash `sha256(content)`; dedupe by `(source, source_id)` or `content_hash`.
7. Cache binary:
   - If user has BYOD storage → `putForUser` (Telegram/S3/custom).
   - Else → store in a platform-managed cache bucket (only if the user is on a platform-managed plan); otherwise return the provider URL directly and mark `TIER_3_FETCH_UNCACHED`.
8. Insert catalog metadata (global or tenant-scoped, see §3.6) with license fields.
9. Return the candidate to the CPU selector, which re-runs selection and logs `audio_usage_log`.

### 3.5 Fallback When User Has No External Audio Key (LOCKED — Decision 2)

- Step 1: use the user's `audio_library_items`, then the Global Starter Pack.
- Step 2: if missing, check the **platform free CC0 index** (no user key required).
- Step 3: if still missing, fall back to the **closest Starter Pack tag**; for SFX, silence is the final fallback. Log `TIER_3_STARTER_PACK`, `TIER_3_PLATFORM_CC0`, or `TIER_3_SILENCE_FALLBACK`.
- Never fetch from a source that requires a key the user has not provided.
- Never silently use non-commercial audio.
- Renders must never fail because of an audio miss.
- A BYOD audio key is configured through `user_infrastructure` (e.g. Freesound); the backend reads it server-side only. No key ever reaches the CPU worker.

### 3.6 Schema Changes Needed (LOCKED — Option 1A)

**Locked model:** keep `bgm_library`/`sfx_library` as the read-only Global Starter Pack; add `audio_library_items` for tenant/user custom and auto-fetched assets. Do not migrate or widen the legacy tables with tenant columns.

Proposed `audio_library_items`:

- `id uuid PK`
- `kind text CHECK (kind IN ('BGM','SFX'))`
- `tenant_id uuid NULL`, `user_id text NULL` (NULL = platform/shared)
- `category text`, `mood text`, `medium_tags jsonb`, `tags jsonb`
- `name text`, `duration_sec numeric`
- `file_url text`, `file_id text`, `storage_provider text`
- `license text`, `license_url text`, `attribution_required boolean`, `attribution_text text`
- `source text`, `source_id text`, `source_url text`
- `content_hash text`
- `usage_count integer DEFAULT 0`
- `created_at timestamptz`
- Unique `(source, source_id)` where not null; unique `(tenant_id, content_hash)` where not null.

**P0 prerequisite fix (must precede Stage 3 Starter Pack Seed):** add the missing `attribution_required boolean DEFAULT false` column to `sfx_library` (migration preferred) or remove that field from the WF-03 select. Until fixed, the SFX catalog fetch can silently return empty because of `continueOnFail` + `alwaysOutputData`, forcing silence.

### 3.7 Security & Quotas (PROPOSED)

- No secrets in logs; redact provider URLs that contain keys.
- Per-tenant fetch rate limit and `usage_ledger` cost entry.
- Max fetched items per project per day.
- Reject path traversal and non-audio MIME types.
- Store only allowlisted licenses; keep the license snapshot even if the source later changes.
- Idempotency key per `(project_id, scene_order, kind, query)` to avoid duplicate fetches.

---

## 4. CPU/FFmpeg VFX Plan (Zero GPU)

### 4.1 What Exists Today (VERIFIED)

- Stills: `zoompan` for `KEN_BURNS`/`ZOOM` and `PAN` (`main.py:1403-1418`).
- Video: scale/crop/fps only; `camera_motion_type` ignored.
- Assembly: `concat -c copy` for video/voice/sfx, then a single filter graph for subtitles + audio mastering.
- No `xfade`, no shake, no flash, no overlays, no colour grade beyond the Kaggle LivePortrait fallback.

### 4.2 Field Wiring (LOCKED — two VFX sub-phases)

**VFX Sub-Phase 1 (CPU Engine + Option A fallback) — first:**

- Implement the deterministic engine in `ai-cpu-worker` only. No WF-02 or DB changes.
- Derive VFX defaults from existing fields: `emotion`, `visual_medium`, `camera_motion_type`, `routing_type`, and `duration_sec`.
- Cover transitions (`xfade`), `impact_shake`, `flash`, and subtle medium-aware colour grading for the `ANIME / MANHWA / 3D / 2D_ANIMATION / LIVE_ACTION` families (other mediums reuse the nearest family).
- This is the permanent automatic fallback for legacy scenes and any missing explicit field.

**VFX Sub-Phase 2 (Option B full control) — after Sub-Phase 1 is stable:**

Extend WF-02 Stage-2 to emit, validate, and persist:

- `transition_in`, `transition_out` ∈ `{CUT, FADE, DISSOLVE, WIPE_LEFT, WIPE_RIGHT, SLIDE_UP, SLIDE_DOWN, FLASH, WHIP_PAN}`.
- `camera_json` object: `{start_zoom, end_zoom, pan_x, pan_y, shake, focus, speed}`.
- Optionally `shot_manifest` for multi-shot scenes.

Persistence (Sub-Phase 2 only):

- Add `transition_in`/`transition_out` to `scenes` and `clips` (or reuse `clips.transition_hint` as the output transition and add only `transition_in`).
- Add the same columns to `TENANT_SCHEMA_SQL`.
- WF-03 already passes these fields through; no payload shape change beyond populating them.
- When a field is absent, the Sub-Phase 1 default resolver takes over automatically.

### 4.3 FFmpeg Preset Recipes (CPU-only, applies to both sub-phases)

All presets are deterministic and gated by flags. Keep 1280×720/24fps and `-preset fast` unless a higher-quality tier is explicitly enabled.

**Camera**

- Push-in / pull-out: `zoompan` with linear or eased zoom.
- Pan: `zoompan` with time-based `x`/`y`.
- Handheld shake: `crop` with sinusoidal offsets or `zoompan` with small `sin(t)` terms; optionally `rotate` with tiny angle.
- Whip pan: fast `crop` translate + motion blur via `tmix`/`minterpolate` (use sparingly; CPU-heavy).

**Impact / flash**

- White/colour flash: `eq=brightness=...:enable='between(t,a,b)'` or `curves`; or a generated `color` source blended with `blend=all_mode=screen`.
- Impact shake: short `crop`/`rotate` oscillation for 6–10 frames.
- Speed lines (anime/manhwa): `drawgrid`/`overlay` of a pre-rendered transparent PNG loop.

**Atmosphere / overlays**

- Vignette: `vignette`.
- Film grain: `noise=alls=...:allf=t`.
- Light leak: pre-rendered overlay PNG/video with `blend=screen`.
- Rain/snow: tiled overlay loop with `blend`/`overlay`.
- Letterbox: `drawbox` top/bottom or `crop` + `pad`.
- Bloom-ish: `gblur` + `blend=screen` at low opacity (use only for key moments; CPU cost).

**Colour grade**

- `eq` (contrast/saturation/gamma/brightness).
- `curves` for filmic contrast.
- `colorbalance` for teal/orange.
- `lut3d` if a LUT file is bundled (adds a binary asset; keep optional).
- `vignette` for focus.

**Transitions**

- Replace hard `concat` with either:
  - a single `xfade` filter graph across segments (requires re-encode), or
  - pre-rendered transition clips inserted between segments.
- Supported `xfade` types map 1:1 to the transition enum: `fade`, `dissolve`, `wipeleft`, `wiperight`, `slideup`, `slidedown`, `fadeblack`, `radial`.
- `FLASH` = `fade` to white via a colour clip; `WHIP_PAN` = fast `slideleft` + motion blur.
- Guard total filter-graph complexity; cap transitions per episode.

### 4.4 Medium Presets (PROPOSED)

| Medium | Grade | Signature VFX | Transitions |
|---|---|---|---|
| `ANIME` | high contrast, saturated, clean blacks | impact flash, speed lines, wind streaks, bloom on magic | whip pan, flash, dissolve |
| `MANHWA` | ink contrast, muted highlights, paper grain | panel slide, vertical emphasis, vignette | slide up/down, hard cut with flash |
| `3D` | neutral cinematic, slight teal/orange | lens flare, subtle DOF blur, motion blur | smooth dissolve, fade |
| `2D_ANIMATION` | bold primaries, flat blacks | cartoon flash, overshoot zoom, whoosh lines | wipe, slide |
| `REAL_HUMAN` | natural skin, film grain | handheld shake, light leak, shallow DOF feel | cut, fade, dissolve |
| `LIVE_ACTION` | filmic contrast, natural colour | handheld, lens flare, practical light leak | cut, fade |
| `CINEMATIC` | teal/orange, letterbox | anamorphic flare, slow push-in, vignette | fade, dissolve, flash |
| `HYBRID` | one consistent grade per scene | dominant-layer preset; never mix two grades in one shot | match dominant medium |

### 4.5 Emotion Presets (PROPOSED)

| Emotion | Grade | Motion |
|---|---|---|
| `neutral` | subtle contrast | slow push or static |
| `anger` | warm/red push, crushed blacks | shake + fast push |
| `joy` | warm, lifted shadows | gentle bounce zoom |
| `sadness` | cool/desaturated | slow pull-out |
| `fear` | desaturated, heavy vignette | handheld + jitter |

### 4.6 Zero-GPU Guardrails (PROPOSED)

- All presets are FFmpeg CPU filters; no new GPU calls.
- Flags: `VFX_ENABLED`, `VFX_PRESET_MODE` (`off|safe|full`), `VFX_MAX_TRANSITIONS`.
- Rollback: `VFX_ENABLED=false` restores today's `concat` path exactly.
- Performance: cap per-scene filter count, avoid `minterpolate`, keep `-preset fast`, optional `-threads`.
- Determinism: same scene + preset + seed → identical output.
- Never apply VFX to voice/subtitle timing; VFX is video-only.

---

## 5. Phased Execution Checklist (LOCKED) — Starts Only After Phase A & B Close

> **Gate rule:** Do not start any stage below until Phase A and Phase B gates in `docs/plans/AUDIO_100EP_UPGRADE_PLAN.md` are explicitly closed. Do not edit `AUDIO_100EP_UPGRADE_PLAN.md`. Each stage is independently shippable and revertible.

Execution order is fixed: **Migrations → Backend → Starter Pack Seed → CPU VFX Sub-Phase 1 → WF-02/DB VFX Sub-Phase 2 → Integration/Canary.**

### Stage 0 — Pre-flight (read-only)

**Stage 0 closure (2026-11-29): CONDITIONAL ACCEPTED — code implementation accepted; live rollout/verification gates pending.**

- [x] Confirm Phase A/B code implementation is present; live rollout/verification gates remain pending.
- [x] Confirm this agent has no in-flight edits in `src/**`, `supabase/migrations/**`, or `n8n-workflows/**`; another agent owns concurrent backend work and each stage must stay in its own commit.
- [ ] Snapshot current `bgm_library`/`sfx_library` row counts and licenses (no secrets) — deferred because live DB actions are not authorized in this execution pass.

Exit: conditional written confirmation recorded above; live closure still requires DB snapshot and rollout gate proof.

### Stage 1 — Migrations (P0 fixes + new table)

Files:

- New migration: `supabase/migrations/027_audio_library_items.sql` (+ rollback).
- `src/modules/anime/tenant/tenantSchema.ts` (mirror `audio_library_items` for BYOD parity).
- `src/modules/anime/internal/workflowGateway.db.ts` (allowlist `audio_library_items` if the gateway needs it).

Steps:

- [ ] **P0:** add `attribution_required boolean DEFAULT false` to `sfx_library` (preferred) or remove it from the WF-03 select. This must land before Stage 3.
- [ ] Create `audio_library_items` with `tenant_id`, `user_id`, `kind`, `category`, `mood`, `medium_tags`, `content_hash`, `license`, `license_url`, `attribution_required`, `attribution_text`, `source`, `source_id`, `storage_provider`, `file_url`, `file_id`, `usage_count`, timestamps.
- [ ] Add unique indexes: `(source, source_id)` where not null, `(tenant_id, content_hash)` where not null.
- [ ] Add `audio_starter_pack_version` to onboarding state (additive).
- [ ] Add feature flags in `src/modules/anime/config/anime.env.ts`: `AUDIO_STARTER_PACK_ENABLED`, `AUDIO_AUTOFETCH_ENABLED`, `VFX_ENABLED`, `VFX_PRESET_MODE`.
- [ ] Mirror all new objects in `TENANT_SCHEMA_SQL` and bump `TENANT_SCHEMA_VERSION`.

Exit: migration + rollback apply cleanly on a scratch DB; BYOD schema parity test passes; no workflow edits.

### Stage 2 — Backend (hybrid resolver + fetch + storage)

Files:

- New: `src/modules/anime/audio/starterPack.service.ts` (manifest loader/validator).
- New: `src/modules/anime/audio/audioResolver.service.ts` (3-step hybrid resolution).
- New: `src/modules/anime/audio/audioFetch.service.ts` + provider adapters.
- New: `src/modules/anime/internal/audioFetch.routes.ts` (`POST /v1/anime/internal/audio/fetch-on-miss`, workflow-token auth).
- Reuse: `src/modules/anime/storage/storage.service.ts` (`putForUser`), `src/modules/anime/infrastructure/infrastructure.repo.ts` (BYOD key lookup), `src/modules/anime/media/telegram.*`.
- `src/modules/anime/internal/workflowGateway.db.ts` (expose the new table only if required).

Steps:

- [ ] Implement resolver order: user `audio_library_items` → Global Starter Pack → backend auto-fetch → deterministic fallback.
- [ ] Implement provider adapters with license allowlist (CC0 first), `license_url` + `attribution_text` capture, SSRF-safe download, size/duration caps, `ffprobe` validation.
- [ ] Implement `content_hash` dedupe and idempotency per `(project, episode, scene, kind, query)`.
- [ ] Cache binaries to user BYOD storage via `putForUser`; insert into `audio_library_items` with `content_hash`.
- [ ] No BYOD key path: check platform free CC0 index → closest Starter Pack tag → silence (SFX). Never fail the render.
- [ ] BYOD key path: read the key server-side from `user_infrastructure`; never forward it to the CPU worker.
- [ ] Add per-tenant rate limits and `usage_ledger` entries.
- [ ] Unit tests: license reject (NC/unknown), dedupe hit, no-key fallback, storage failure fallback.

Exit: a forced miss resolves through all three steps; no key ever leaves the backend; renders never fail on a miss.

### Stage 3 — Starter Pack Seed

Files:

- Versioned manifest + CC0 assets pipeline (repo asset folder or GitHub release; no Supabase binaries).
- Idempotent seed script for `bgm_library`/`sfx_library` metadata rows.
- Optional: `scripts/` seed runner and a manifest validator test.

Steps:

- [ ] Author the 14-genre BGM matrix and the medium-aware SFX matrix (§2.3, §2.4) with CC0 assets.
- [ ] Validate every asset: license allowlist, duration, `content_hash`.
- [ ] Seed global metadata idempotently (`source='starter_pack_v1'`), no binary storage in Supabase.
- [ ] Verify the `sfx_library.attribution_required` fix from Stage 1 is live so WF-03 no longer silently empties the SFX catalog.
- [ ] Test all 14 genres × 8 mediums produce non-silent BGM and at least one SFX where requested.
- [ ] Confirm new SaaS/BYOD users need no per-user copy.

Exit: full 14×8 coverage resolves from the starter pack with `license=CC0`; no per-user duplication; no Supabase bloat.

### Stage 4 — CPU VFX Sub-Phase 1 (CPU Engine + Option A fallback)

Files:

- `ai-cpu-worker/main.py` (preset resolver + transition assembly + per-scene filters).
- CPU tests: `ai-cpu-worker/tests/` (new VFX cases).

Steps:

- [ ] Implement deterministic preset resolver using `emotion`, `visual_medium`, `camera_motion_type`, `routing_type`, `duration_sec`.
- [ ] Implement `xfade` transitions (`fade`, `dissolve`, `wipeleft`, `wiperight`, `slideup`, `slidedown`, `fadeblack`, `radial`).
- [ ] Implement `impact_shake`, `flash`, and subtle medium-aware colour grading for `ANIME / MANHWA / 3D / 2D_ANIMATION / LIVE_ACTION` families (other mediums map to nearest family).
- [ ] Add `VFX_ENABLED` / `VFX_PRESET_MODE` / `VFX_MAX_TRANSITIONS`; `VFX_ENABLED=false` restores today's `concat` path exactly.
- [ ] Ensure VFX is video-only; never shift voice/subtitle timing.
- [ ] Validate duration/loudness unchanged; no GPU calls.

Exit: all 8 mediums render a sample with intended defaults; rollback reproduces legacy output; no GPU usage.

### Stage 5 — WF-02/DB VFX Sub-Phase 2 (Option B full control)

Files:

- New migration: `supabase/migrations/028_vfx_contract.sql` (+ rollback) for `transition_in`, `transition_out`, and any `camera_json` contract updates.
- `src/modules/anime/tenant/tenantSchema.ts` (mirror the new columns).
- `n8n-workflows/storywf02.json` (emit/validate/persist transitions + `camera_json`).
- `n8n-workflows/storywf03.json` (only if field passthrough needs adjustment; `select=*` already carries new columns).
- `ai-cpu-worker/main.py` (prefer explicit fields; fall back to Sub-Phase 1 defaults when absent).

Steps:

- [ ] Add `transition_in`/`transition_out` columns (or reuse `clips.transition_hint` for output and add only `transition_in`).
- [ ] Extend WF-02 Stage-2 schema with the transition enum + `camera_json` and persist them.
- [ ] Mirror the columns in `TENANT_SCHEMA_SQL`.
- [ ] Make the CPU engine prefer explicit WF-02 fields; Sub-Phase 1 remains the fallback for legacy/missing fields.
- [ ] Regression: legacy scenes with null fields must render identically to Sub-Phase 1.

Exit: WF-02 can explicitly direct scene-level transitions/VFX; legacy scenes still render via Sub-Phase 1 fallback; no GPU usage.

### Stage 6 — Integration, Canary, Rollout

Steps:

- [ ] One episode per medium (8) with starter pack + VFX.
- [ ] One forced-miss episode exercising BYOD auto-fetch.
- [ ] One no-key episode exercising platform CC0/starter/silence fallback.
- [ ] One BYOD tenant-DB episode proving schema parity + storage caching.
- [ ] Canary 1 → 3 → 100 episodes.
- [ ] Record `audio_usage_log`, `audio_library_items.usage_count`, license, and tier for every selection.

Rollback:

- [ ] `AUDIO_AUTOFETCH_ENABLED=false` → starter pack only.
- [ ] `AUDIO_STARTER_PACK_ENABLED=false` → legacy global catalog only.
- [ ] `VFX_ENABLED=false` → legacy concat path.
- [ ] Migration rollback file for every new migration (`027`, `028`).

---

## 6. Decision Lock Record (LOCKED — 2026-11-29)

| # | Decision | Locked choice | Status |
|---|---|---|---|
| 1 | Catalog ownership | Option 1A: keep `bgm_library`/`sfx_library` as the read-only Global Starter Pack; add tenant/user `audio_library_items` with `content_hash`; P0 fix `sfx_library.attribution_required` before Stage 3. | **LOCKED** |
| 2 | Auto-fetch architecture | Backend hybrid only: user items + starter pack → BYOD key fetch (CC0) → platform CC0 index → closest starter tag/silence. CPU worker never holds provider keys. | **LOCKED** |
| 3 | VFX contract depth | Option B with Option A fallback: CPU VFX engine first (Sub-Phase 1, derives from existing fields), then WF-02/DB explicit contract (Sub-Phase 2) with Sub-Phase 1 as fallback. | **LOCKED** |

No further option selection is required. Any change to these three decisions must be recorded here as a new version with an explicit rationale.

---

## 7. Explicit Non-Goals

- No code, workflow, migration, DB, Docker, or `.env` edits in this task.
- No change to `docs/plans/AUDIO_100EP_UPGRADE_PLAN.md`.
- No GPU VFX.
- No non-commercial audio.
- No per-user binary duplication of the starter pack.
- No new n8n workflow; extend existing WF-02/WF-03 only.
- **No auto-fetch inside the CPU worker** and no third-party audio provider keys in the CPU worker (Decision 2).
- **No migration/widening of `bgm_library`/`sfx_library`** with tenant columns (Decision 1A).
- No WF-02/DB VFX schema work before CPU VFX Sub-Phase 1 is stable (Decision 3).
