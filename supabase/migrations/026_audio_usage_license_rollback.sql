BEGIN;

DROP FUNCTION IF EXISTS public.record_audio_usage(jsonb);
DROP INDEX IF EXISTS public.audio_usage_log_project_type_url_idx;

ALTER TABLE public.audio_usage_log
  DROP COLUMN IF EXISTS attribution_required,
  DROP COLUMN IF EXISTS selection_reason,
  DROP COLUMN IF EXISTS engine,
  DROP COLUMN IF EXISTS license,
  DROP COLUMN IF EXISTS scene_order;

COMMIT;
