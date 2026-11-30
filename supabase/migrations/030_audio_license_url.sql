BEGIN;

ALTER TABLE public.bgm_library
  ADD COLUMN IF NOT EXISTS license_url text;

ALTER TABLE public.sfx_library
  ADD COLUMN IF NOT EXISTS license_url text;

COMMIT;
