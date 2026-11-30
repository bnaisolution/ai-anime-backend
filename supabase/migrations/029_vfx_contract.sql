BEGIN;

ALTER TABLE public.scenes
  ADD COLUMN IF NOT EXISTS transition_in text,
  ADD COLUMN IF NOT EXISTS transition_out text,
  ADD COLUMN IF NOT EXISTS camera_json jsonb DEFAULT '{}'::jsonb;

ALTER TABLE public.clips
  ADD COLUMN IF NOT EXISTS transition_in text,
  ADD COLUMN IF NOT EXISTS transition_out text,
  ADD COLUMN IF NOT EXISTS camera_json jsonb DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scenes_vfx_transition_in_check') THEN
    ALTER TABLE public.scenes ADD CONSTRAINT scenes_vfx_transition_in_check CHECK (transition_in IS NULL OR transition_in = ANY(ARRAY['CUT', 'FADE', 'DISSOLVE', 'WIPE_LEFT', 'WIPE_RIGHT', 'SLIDE_UP', 'SLIDE_DOWN', 'FLASH', 'WHIP_PAN']));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scenes_vfx_transition_out_check') THEN
    ALTER TABLE public.scenes ADD CONSTRAINT scenes_vfx_transition_out_check CHECK (transition_out IS NULL OR transition_out = ANY(ARRAY['CUT', 'FADE', 'DISSOLVE', 'WIPE_LEFT', 'WIPE_RIGHT', 'SLIDE_UP', 'SLIDE_DOWN', 'FLASH', 'WHIP_PAN']));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clips_vfx_transition_in_check') THEN
    ALTER TABLE public.clips ADD CONSTRAINT clips_vfx_transition_in_check CHECK (transition_in IS NULL OR transition_in = ANY(ARRAY['CUT', 'FADE', 'DISSOLVE', 'WIPE_LEFT', 'WIPE_RIGHT', 'SLIDE_UP', 'SLIDE_DOWN', 'FLASH', 'WHIP_PAN']));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'clips_vfx_transition_out_check') THEN
    ALTER TABLE public.clips ADD CONSTRAINT clips_vfx_transition_out_check CHECK (transition_out IS NULL OR transition_out = ANY(ARRAY['CUT', 'FADE', 'DISSOLVE', 'WIPE_LEFT', 'WIPE_RIGHT', 'SLIDE_UP', 'SLIDE_DOWN', 'FLASH', 'WHIP_PAN']));
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'anime_data') THEN
    ALTER TABLE anime_data.scenes
      ADD COLUMN IF NOT EXISTS transition_in text,
      ADD COLUMN IF NOT EXISTS transition_out text,
      ADD COLUMN IF NOT EXISTS camera_json jsonb DEFAULT '{}'::jsonb;

    ALTER TABLE anime_data.clips
      ADD COLUMN IF NOT EXISTS transition_in text,
      ADD COLUMN IF NOT EXISTS transition_out text,
      ADD COLUMN IF NOT EXISTS camera_json jsonb DEFAULT '{}'::jsonb;
  END IF;
END $$;

COMMIT;
