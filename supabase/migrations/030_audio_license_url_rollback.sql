BEGIN;

ALTER TABLE public.bgm_library
  DROP COLUMN IF EXISTS license_url;

ALTER TABLE public.sfx_library
  DROP COLUMN IF EXISTS license_url;

COMMIT;
