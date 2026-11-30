BEGIN;

DROP INDEX IF EXISTS public.audio_library_items_source_source_id_uidx;

CREATE UNIQUE INDEX IF NOT EXISTS audio_library_items_source_source_id_uidx
  ON public.audio_library_items (source, source_id)
  WHERE source IS NOT NULL AND source_id IS NOT NULL;

COMMIT;
