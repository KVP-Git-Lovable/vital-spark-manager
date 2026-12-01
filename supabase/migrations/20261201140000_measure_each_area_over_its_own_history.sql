-- Each area measured across the visits that show it, not the patient's first
-- and last.
--
-- Kiran Shetty has eighteen visits between July 2023 and November 2026. The
-- runner looked at three of them - first, previous, latest. His first visit
-- photographs a face; his latest photographs a scalp, because he had GFC that
-- day. Those two share no area, so "first photo to latest" could only ever
-- refuse, and the fifteen visits in between - including every one where his
-- face appears - were never fetched. His face could not be measured at all.
--
-- This is not a corner case: 1,355 of the 2,954 eligible patients have five
-- visits or more, averaging 5.4 and running to 44.
--
-- So the runner now sends a slice of the history in one call and asks for
-- each area to be measured across ITS OWN visits. Which means after_day
-- stopped being able to answer "has this patient been done": an area's
-- figure ends at the last visit showing THAT area, which for a treatment the
-- patient has moved on from is not their latest visit. A patient like that
-- would have been marked due for ever and paid for every night.
--
-- computed_for_day is the freshness key instead: the patient's latest photo
-- day at the moment of computing.
--
-- Backward compatible: a nullable column, backfilled from after_day, and the
-- queue keeps its name and argument list. Nothing is renamed or dropped.
--
-- SEQUENCING: the cron job was disabled before this was applied and is
-- re-enabled only once skin-progress-run is deployed, because the deployed
-- runner does not write computed_for_day and every patient it touched would
-- stay due.

alter table public.skin_progress add column if not exists computed_for_day date;

comment on column public.skin_progress.computed_for_day is
  'The patient''s latest photo day at the moment this was computed. The '
  'freshness key: after_day now ends at the last visit containing THIS area, '
  'which for an area the patient has stopped being photographed for is not '
  'their latest visit at all.';

update public.skin_progress
   set computed_for_day = after_day
 where computed_for_day is null and after_day is not null;

create index if not exists skin_progress_patient_computed_for_idx
  on public.skin_progress (patient_id, computed_for_day);

create or replace function public.skin_progress_queue(
  p_limit integer default 25,
  p_only_today boolean default false
)
returns table (
  patient_id uuid, photo_count bigint, day_count bigint,
  first_day date, prev_day date, latest_day date, latest_taken_at timestamptz
)
language sql stable set search_path to 'public'
as $function$
  with days as (
    select ph.patient_id,
           (ph.taken_at at time zone 'Asia/Kolkata')::date as day,
           count(*) as shots, max(ph.taken_at) as last_at
    from public.patient_photos ph
    where ph.patient_id is not null
    group by 1, 2
  ),
  per_patient as (
    select d.patient_id, sum(d.shots) as photo_count, count(*) as day_count,
           min(d.day) as first_day, max(d.day) as latest_day,
           (array_agg(d.day order by d.day desc))[2] as prev_day,
           max(d.last_at) as latest_taken_at
    from days d group by d.patient_id having count(*) >= 2
  )
  select pp.patient_id, pp.photo_count, pp.day_count, pp.first_day,
         case when pp.prev_day = pp.first_day then null else pp.prev_day end as prev_day,
         pp.latest_day, pp.latest_taken_at
  from per_patient pp
  where not exists (
    -- One call per patient now, so one question: has this patient been done
    -- since their latest visit?
    select 1 from public.skin_progress sp
     where sp.patient_id = pp.patient_id
       and sp.computed_for_day = pp.latest_day
  )
  and (not p_only_today or pp.latest_day = (now() at time zone 'Asia/Kolkata')::date)
  order by pp.latest_taken_at desc, pp.patient_id
  limit greatest(1, least(coalesce(p_limit, 25), 200));
$function$;

revoke all on function public.skin_progress_queue(integer, boolean) from public, anon, authenticated;
grant execute on function public.skin_progress_queue(integer, boolean) to service_role;
