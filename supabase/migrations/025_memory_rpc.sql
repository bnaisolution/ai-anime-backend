BEGIN;

CREATE OR REPLACE FUNCTION public.match_memory_knowledge(
  p_project_id uuid,
  p_query_embedding public.vector,
  p_match_count integer DEFAULT 3
)
RETURNS TABLE (
  id uuid,
  project_id uuid,
  memory_type text,
  content text,
  metadata jsonb,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    m.id,
    m.project_id,
    m.memory_type,
    m.content,
    m.metadata,
    1 - (m.embedding <=> p_query_embedding) AS similarity
  FROM public.memory_knowledge m
  WHERE m.project_id = p_project_id
    AND m.embedding IS NOT NULL
  ORDER BY m.embedding <=> p_query_embedding
  LIMIT GREATEST(1, LEAST(COALESCE(p_match_count, 3), 20));
$$;

REVOKE ALL ON FUNCTION public.match_memory_knowledge(uuid, public.vector, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_memory_knowledge(uuid, public.vector, integer) TO service_role;

COMMIT;
