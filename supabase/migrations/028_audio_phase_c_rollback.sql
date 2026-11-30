BEGIN;

DROP INDEX IF EXISTS public.audio_usage_log_project_created_idx;
DROP INDEX IF EXISTS public.voice_continuity_log_project_character_idx;

ALTER TABLE public.voice_continuity_log
  DROP COLUMN IF EXISTS duration_sec,
  DROP COLUMN IF EXISTS rate,
  DROP COLUMN IF EXISTS pitch,
  DROP COLUMN IF EXISTS reference_hash,
  DROP COLUMN IF EXISTS engine;

ALTER TABLE public.clips
  DROP COLUMN IF EXISTS tts_cache_key,
  DROP COLUMN IF EXISTS audio_license,
  DROP COLUMN IF EXISTS audio_engine;

ALTER TABLE public.characters
  DROP COLUMN IF EXISTS tts_engine;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'anime_data') THEN
    DROP INDEX IF EXISTS anime_data.idx_anime_data_audio_usage_log_project_created;
    DROP INDEX IF EXISTS anime_data.idx_anime_data_voice_continuity_log_project_character;

    ALTER TABLE anime_data.voice_continuity_log
      DROP COLUMN IF EXISTS duration_sec,
      DROP COLUMN IF EXISTS rate,
      DROP COLUMN IF EXISTS pitch,
      DROP COLUMN IF EXISTS reference_hash,
      DROP COLUMN IF EXISTS engine;

    ALTER TABLE anime_data.clips
      DROP COLUMN IF EXISTS tts_cache_key,
      DROP COLUMN IF EXISTS audio_license,
      DROP COLUMN IF EXISTS audio_engine;

    ALTER TABLE anime_data.characters
      DROP COLUMN IF EXISTS tts_engine;
  END IF;
END $$;

COMMIT;
