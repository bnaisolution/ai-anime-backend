BEGIN;

ALTER TABLE public.audio_usage_log
  ADD COLUMN IF NOT EXISTS scene_order integer,
  ADD COLUMN IF NOT EXISTS license text,
  ADD COLUMN IF NOT EXISTS engine text,
  ADD COLUMN IF NOT EXISTS selection_reason text,
  ADD COLUMN IF NOT EXISTS attribution_required boolean DEFAULT false;

CREATE INDEX IF NOT EXISTS audio_usage_log_project_type_url_idx
  ON public.audio_usage_log (project_id, audio_type, resolved_url, created_at DESC);

CREATE INDEX IF NOT EXISTS audio_usage_log_project_created_idx
  ON public.audio_usage_log (project_id, created_at DESC);

ALTER TABLE public.voice_continuity_log
  ADD COLUMN IF NOT EXISTS engine text,
  ADD COLUMN IF NOT EXISTS reference_hash text,
  ADD COLUMN IF NOT EXISTS pitch numeric(8,3),
  ADD COLUMN IF NOT EXISTS rate numeric(8,3),
  ADD COLUMN IF NOT EXISTS duration_sec numeric(8,3);

CREATE INDEX IF NOT EXISTS voice_continuity_log_project_character_idx
  ON public.voice_continuity_log (project_id, character_code, created_at DESC);

ALTER TABLE public.clips
  ADD COLUMN IF NOT EXISTS audio_engine text,
  ADD COLUMN IF NOT EXISTS audio_license text,
  ADD COLUMN IF NOT EXISTS tts_cache_key text;

ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS tts_engine text;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'anime_data') THEN
    ALTER TABLE anime_data.audio_usage_log
      ADD COLUMN IF NOT EXISTS scene_order integer,
      ADD COLUMN IF NOT EXISTS license text,
      ADD COLUMN IF NOT EXISTS engine text,
      ADD COLUMN IF NOT EXISTS selection_reason text,
      ADD COLUMN IF NOT EXISTS attribution_required boolean DEFAULT false;

    CREATE INDEX IF NOT EXISTS idx_anime_data_audio_usage_log_project_type_url
      ON anime_data.audio_usage_log (project_id, audio_type, resolved_url, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_anime_data_audio_usage_log_project_created
      ON anime_data.audio_usage_log (project_id, created_at DESC);

    IF to_regclass('anime_data.voice_continuity_log') IS NULL THEN
      CREATE TABLE anime_data.voice_continuity_log (
        id uuid DEFAULT gen_random_uuid() NOT NULL,
        project_id uuid,
        character_code text,
        episode_no integer,
        avg_pitch numeric(5,2),
        prev_avg_pitch numeric(5,2),
        drift numeric(5,2),
        status text,
        created_at timestamp with time zone DEFAULT now(),
        engine text,
        reference_hash text,
        pitch numeric(8,3),
        rate numeric(8,3),
        duration_sec numeric(8,3)
      );
    ELSE
      ALTER TABLE anime_data.voice_continuity_log
        ADD COLUMN IF NOT EXISTS engine text,
        ADD COLUMN IF NOT EXISTS reference_hash text,
        ADD COLUMN IF NOT EXISTS pitch numeric(8,3),
        ADD COLUMN IF NOT EXISTS rate numeric(8,3),
        ADD COLUMN IF NOT EXISTS duration_sec numeric(8,3);
    END IF;

    CREATE INDEX IF NOT EXISTS idx_anime_data_voice_continuity_log_project_character
      ON anime_data.voice_continuity_log (project_id, character_code, created_at DESC);

    ALTER TABLE anime_data.clips
      ADD COLUMN IF NOT EXISTS audio_engine text,
      ADD COLUMN IF NOT EXISTS audio_license text,
      ADD COLUMN IF NOT EXISTS tts_cache_key text;

    ALTER TABLE anime_data.characters
      ADD COLUMN IF NOT EXISTS tts_engine text;
  END IF;
END $$;

COMMIT;
