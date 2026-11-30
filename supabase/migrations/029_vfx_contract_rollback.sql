BEGIN;

ALTER TABLE public.scenes
  DROP COLUMN IF EXISTS transition_in,
  DROP COLUMN IF EXISTS transition_out;

ALTER TABLE public.clips
  DROP COLUMN IF EXISTS transition_in,
  DROP COLUMN IF EXISTS transition_out;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'anime_data') THEN
    ALTER TABLE anime_data.scenes
      DROP COLUMN IF EXISTS transition_in,
      DROP COLUMN IF EXISTS transition_out;

    ALTER TABLE anime_data.clips
      DROP COLUMN IF EXISTS transition_in,
      DROP COLUMN IF EXISTS transition_out;
  END IF;
END $$;

COMMIT;
