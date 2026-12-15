ALTER TABLE public.comms_journey_enrollments
  ADD COLUMN IF NOT EXISTS processing_token uuid,
  ADD COLUMN IF NOT EXISTS processing_until timestamptz;

COMMENT ON COLUMN public.comms_journey_enrollments.processing_token IS 'Temporary sender-worker claim; cleared after each canvas step.';
COMMENT ON COLUMN public.comms_journey_enrollments.processing_until IS 'Expiry of the temporary sender-worker claim; expired claims may be recovered.';

CREATE INDEX IF NOT EXISTS comms_journey_enrollments_claim_due_idx
  ON public.comms_journey_enrollments (journey_id, status, next_action_at, id)
  WHERE status IN ('active', 'pending_delivery');

CREATE OR REPLACE FUNCTION public.comms_claim_journey_enrollments(
  p_journey_id uuid,
  p_status text,
  p_limit integer
)
RETURNS SETOF public.comms_journey_enrollments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF p_status NOT IN ('active', 'pending_delivery') THEN
    RAISE EXCEPTION 'Only active or pending_delivery enrollments can be claimed';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT e.id
    FROM public.comms_journey_enrollments e
    WHERE e.journey_id = p_journey_id
      AND e.status = p_status
      AND e.next_action_at <= now()
      AND (e.processing_until IS NULL OR e.processing_until < now())
    ORDER BY e.next_action_at, e.id
    FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  ), claimed AS (
    UPDATE public.comms_journey_enrollments e
    SET processing_token = gen_random_uuid(),
        processing_until = now() + interval '15 minutes'
    FROM due
    WHERE e.id = due.id
    RETURNING e.*
  )
  SELECT * FROM claimed
  ORDER BY claimed.next_action_at, claimed.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.comms_claim_journey_enrollments(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comms_claim_journey_enrollments(uuid, text, integer) TO service_role;

COMMENT ON FUNCTION public.comms_claim_journey_enrollments(uuid, text, integer) IS 'Sender-only atomic batch claim; SKIP LOCKED and expiring tokens prevent overlapping workers from sending the same enrollment.';