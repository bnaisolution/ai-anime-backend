BEGIN;

DROP TABLE IF EXISTS public.audio_library_items;

ALTER TABLE public.sfx_library
  DROP COLUMN IF EXISTS attribution_required;

COMMIT;
