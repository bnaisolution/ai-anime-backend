BEGIN;

DROP FUNCTION IF EXISTS public.match_memory_knowledge(uuid, public.vector, integer);

COMMIT;
