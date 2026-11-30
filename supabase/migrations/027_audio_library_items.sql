BEGIN;

ALTER TABLE public.sfx_library
  ADD COLUMN IF NOT EXISTS attribution_required boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.audio_library_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  tenant_id uuid,
  user_id text,
  category text,
  mood text,
  medium_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  name text,
  duration_sec numeric(8,3),
  file_url text,
  file_id text,
  storage_provider text,
  license text,
  license_url text,
  attribution_required boolean NOT NULL DEFAULT false,
  attribution_text text,
  source text,
  source_id text,
  source_url text,
  content_hash text,
  usage_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audio_library_items_kind_check CHECK (kind IN ('BGM', 'SFX'))
);

CREATE UNIQUE INDEX IF NOT EXISTS audio_library_items_source_source_id_uidx
  ON public.audio_library_items (source, source_id)
  WHERE source IS NOT NULL AND source_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS audio_library_items_tenant_content_hash_uidx
  ON public.audio_library_items (tenant_id, content_hash)
  WHERE tenant_id IS NOT NULL AND content_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS audio_library_items_tenant_kind_idx
  ON public.audio_library_items (tenant_id, kind);

CREATE INDEX IF NOT EXISTS audio_library_items_user_kind_idx
  ON public.audio_library_items (user_id, kind);

COMMIT;
