BEGIN;

DROP FUNCTION IF EXISTS public.claim_worker_job(text, integer);
DROP TABLE IF EXISTS public.worker_jobs;

COMMIT;
