-- The Skin Tracker pairs by VISIT, and lets the AI choose the photographs.
--
-- The first automatic run scored 1 pair out of 19. The refusals were not
-- fussiness - they read "the first photo shows the left profile, the second
-- the right profile", "frontal forehead versus right-profile cheek". Real
-- mismatches, every time.
--
-- The cause is in the data, not the model. The clinic photographs a patient
-- about five times a visit from different angles, and NOTHING records which
-- angle each photo is: photo_type is 'before' on all 91,816 rows, notes holds
-- a Salesforce import id, and only 927 rows carry a perceptual hash. So
-- "first photo to latest photo" picks two angles at random out of an average
-- of 27, and the odds of landing on the same view twice are poor - which is
-- exactly the 1-in-19 the sample measured.
--
-- So the unit of comparison becomes the VISIT, and the runner hands the model
-- every photograph from the earlier visit and every photograph from the later
-- one, asking it to find the matching view before it scores anything. The
-- information needed to pair them exists nowhere but inside the pictures.
--
-- Two consequences for this table:
--
--   * which photographs were compared is now the model's answer, not the
--     query's. before_photo_id / after_photo_id still record the pair, but
--     they can no longer be the key for "have we already done this".
--   * so the key becomes the visit DAY. after_day is that key.
--
-- Backward compatibility, per the project's rule that a migration must not
-- break the currently PUBLISHED build before anyone deploys or publishes:
-- after_day is nullable with no default and nothing reads it yet, the queue
-- function keeps its name and argument list, and no column is renamed,
-- dropped or made NOT NULL. The published build neither selects nor writes
-- these.

-- ---------------------------------------------------------------------------
-- 1. The day a row is about.
-- ---------------------------------------------------------------------------

alter table public.skin_progress
  add column if not exists after_day date,
  add column if not exists before_day date,
  add column if not exists matched_area text;

comment on column public.skin_progress.after_day is
  'The clinic-local day of the later VISIT this row compares. The dedupe key: '
  'a patient returns to the queue when a newer photo day exists than this.';
comment on column public.skin_progress.matched_area is
  'What the AI said the two chosen photographs both show, in a few words. '
  'Null on a refusal, because a refusal is about the visits, not a pair.';
comment on column public.skin_progress.before_day is
  'The clinic-local day of the earlier visit. For measure=overall this is the '
  'patient''s first photo day; for since_last, the day before the latest.';

-- Existing rows were computed photo-wise. Fill the days from the photographs
-- they actually used so they are not all re-run for nothing - and so the one
-- scored row survives.
update public.skin_progress sp
   set after_day  = (sp.after_taken_at  at time zone 'Asia/Kolkata')::date,
       before_day = (sp.before_taken_at at time zone 'Asia/Kolkata')::date
 where sp.after_day is null
   and sp.after_taken_at is not null;

-- ---------------------------------------------------------------------------
-- 2. A queue of visits, not of photos.
-- ---------------------------------------------------------------------------
--
-- Returns one row per patient who has photographs on two or more days and is
-- missing at least one up-to-date measure. The three days the runner needs
-- come back with it, so the function does not have to work them out again:
--
--   first_day   - the patient's earliest photo day        (measure: overall)
--   prev_day    - the day before the latest, when distinct (measure: since_last)
--   latest_day  - the most recent photo day               (the "after" of both)
--
-- A patient with photographs on ONE day only is not in the queue at all. Of
-- 5,969 patients with photographs, 2,954 have two or more days; the other
-- 3,015 have no before-and-after to measure and were previously being queued
-- and refused at the clinic's expense.

create or replace function public.skin_progress_queue(
  p_limit integer default 25,
  p_only_today boolean default false
)
returns table (
  patient_id uuid,
  photo_count bigint,
  day_count bigint,
  first_day date,
  prev_day date,
  latest_day date,
  latest_taken_at timestamptz
)
language sql
stable
set search_path to 'public'
as $function$
  with days as (
    select
      ph.patient_id,
      (ph.taken_at at time zone 'Asia/Kolkata')::date as day,
      count(*) as shots,
      max(ph.taken_at) as last_at
    from public.patient_photos ph
    where ph.patient_id is not null
    group by 1, 2
  ),
  per_patient as (
    select
      d.patient_id,
      sum(d.shots) as photo_count,
      count(*) as day_count,
      min(d.day) as first_day,
      max(d.day) as latest_day,
      -- The second-latest day. NULL when the patient has only two days and
      -- it would equal first_day; the runner skips since_last in that case
      -- rather than paying twice for the same comparison.
      (array_agg(d.day order by d.day desc))[2] as prev_day,
      max(d.last_at) as latest_taken_at
    from days d
    group by d.patient_id
    having count(*) >= 2
  )
  select
    pp.patient_id,
    pp.photo_count,
    pp.day_count,
    pp.first_day,
    case when pp.prev_day = pp.first_day then null else pp.prev_day end as prev_day,
    pp.latest_day,
    pp.latest_taken_at
  from per_patient pp
  where (
    -- Due when a measure is missing for this latest day. 'overall' is always
    -- wanted; 'since_last' only where the previous day is not the first.
    select count(*)
      from public.skin_progress sp
     where sp.patient_id = pp.patient_id
       and sp.after_day = pp.latest_day
       and sp.measure in ('overall', 'since_last')
  ) < (
    case when pp.prev_day is null or pp.prev_day = pp.first_day then 1 else 2 end
  )
  and (
    not p_only_today
    or pp.latest_day = (now() at time zone 'Asia/Kolkata')::date
  )
  order by pp.latest_taken_at desc, pp.patient_id
  limit greatest(1, least(coalesce(p_limit, 25), 200));
$function$;

comment on function public.skin_progress_queue(integer, boolean) is
  'Patients with photographs on two or more days whose Skin Tracker figures '
  'are not up to date with their latest visit. Caller may only narrow (today) '
  'and cap (limit, hard-capped at 200); it cannot name a patient.';

-- service_role only, exactly as before: the runner calls it, the app does not.
revoke all on function public.skin_progress_queue(integer, boolean) from public, anon, authenticated;
grant execute on function public.skin_progress_queue(integer, boolean) to service_role;

-- The queue reads skin_progress by (patient_id, after_day) on every run.
create index if not exists skin_progress_patient_after_day_idx
  on public.skin_progress (patient_id, after_day);
