BEGIN;

ALTER TABLE public.audio_usage_log
  ADD COLUMN IF NOT EXISTS scene_order integer,
  ADD COLUMN IF NOT EXISTS license text,
  ADD COLUMN IF NOT EXISTS engine text,
  ADD COLUMN IF NOT EXISTS selection_reason text,
  ADD COLUMN IF NOT EXISTS attribution_required boolean DEFAULT false;

CREATE INDEX IF NOT EXISTS audio_usage_log_project_type_url_idx
  ON public.audio_usage_log (project_id, audio_type, resolved_url, created_at DESC);

CREATE OR REPLACE FUNCTION public.record_audio_usage(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r jsonb;
  inserted_count integer := 0;
  bgm_updates integer := 0;
  sfx_updates integer := 0;
  v_audio_type text;
  v_url text;
BEGIN
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'p_rows must be a JSON array';
  END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    INSERT INTO public.audio_usage_log (
      project_id,
      episode_no,
      audio_type,
      audio_id,
      resolved_code,
      resolved_url,
      fallback_tier,
      requested_hint,
      scene_order,
      license,
      engine,
      selection_reason,
      attribution_required
    ) VALUES (
      NULLIF(r->>'project_id', '')::uuid,
      NULLIF(r->>'episode_no', '')::integer,
      NULLIF(r->>'audio_type', ''),
      NULLIF(r->>'audio_id', '')::uuid,
      NULLIF(r->>'resolved_code', ''),
      NULLIF(r->>'resolved_url', ''),
      NULLIF(r->>'fallback_tier', ''),
      CASE
        WHEN jsonb_typeof(r->'requested_hint') = 'object' THEN r->'requested_hint'
        ELSE '{}'::jsonb
      END,
      NULLIF(r->>'scene_order', '')::integer,
      NULLIF(r->>'license', ''),
      NULLIF(r->>'engine', ''),
      NULLIF(r->>'selection_reason', ''),
      COALESCE((r->>'attribution_required')::boolean, false)
    );
    inserted_count := inserted_count + 1;

    v_audio_type := upper(COALESCE(r->>'audio_type', ''));
    v_url := NULLIF(r->>'resolved_url', '');
    IF v_url IS NOT NULL AND v_audio_type = 'BGM' THEN
      UPDATE public.bgm_library
        SET usage_count = COALESCE(usage_count, 0) + 1
        WHERE file_url = v_url;
      bgm_updates := bgm_updates + 1;
    ELSIF v_url IS NOT NULL AND v_audio_type = 'SFX' THEN
      UPDATE public.sfx_library
        SET usage_count = COALESCE(usage_count, 0) + 1
        WHERE file_url = v_url;
      sfx_updates := sfx_updates + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'inserted', inserted_count,
    'bgm_updates', bgm_updates,
    'sfx_updates', sfx_updates
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_audio_usage(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_audio_usage(jsonb) TO service_role;

COMMIT;
