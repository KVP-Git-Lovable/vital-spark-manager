-- One progress figure per body area, instead of one per patient.
--
-- The clinic's question: "either hair scalp, or the previous some treatment
-- he has done for face, where is that progress - a patient can undergo many
-- services right". Kiran Shetty has had HYDRADELUXE (a facial, 21 September)
-- and GFC (a hair treatment, 30 November), and got one number that said
-- nothing about which.
--
-- Per SERVICE is not available and this does not pretend otherwise. There is
-- no link in the records from a photograph to a treatment:
--
--     patient_photos.procedure_id      0 of 91,816 rows
--     patient_photos.appointment_id    6.2%
--     a procedure recorded the same day as the photo   14.5%
--
-- What is available is what the model can see. It already named the area it
-- matched; it is now asked for EVERY area it can match between the two
-- visits, which costs no extra calls because it is already looking at all of
-- the photographs.
--
-- area_key is a fixed list, not the model's wording, because the wording
-- cannot group: the first ten rows said "crown of the scalp", "superior
-- scalp and crown", "vertex and mid-scalp" and "scalp crown and vertex" for
-- one region. matched_area keeps those words for the clinician to read.
--
-- Backward compatibility: area_key is NOT NULL *with a default*, which the
-- project's migration rule allows, and no column is renamed or dropped. The
-- uniqueness widens rather than narrows, so no existing row can conflict.
--
-- SEQUENCING, which matters: the unique constraint is what the runner's
-- upsert names. Changing it breaks the DEPLOYED runner until the new one
-- ships, so the nightly job was disabled before this was applied and is
-- re-enabled only after the deploy.

alter table public.skin_progress
  add column if not exists area_key text not null default 'other';

comment on column public.skin_progress.area_key is
  'The body area this figure is about, from a fixed list, so a patient under '
  'treatment for both scalp and face gets a separate figure for each. Free '
  'text lives in matched_area; this is the one that groups.';

-- The rows already computed get the right key rather than all landing in
-- 'other'. Accurate for the ten that carry a matched_area.
update public.skin_progress set area_key = case
  when matched_area ~* 'scalp|vertex|crown|hairline' then 'scalp'
  when matched_area ~* 'cheek|face|forehead|jawline|chin|nose|perioral|malar|periorbital' then 'face'
  when matched_area ~* 'axilla|underarm' then 'underarm'
  when matched_area ~* 'palm|hand|finger' then 'hand'
  when matched_area ~* 'neck|submental' then 'neck'
  else 'other' end
where matched_area is not null;

alter table public.skin_progress
  drop constraint if exists skin_progress_patient_id_measure_key;

alter table public.skin_progress
  add constraint skin_progress_patient_measure_area_key
  unique (patient_id, measure, area_key);

-- The queue asks per measure instead of counting rows. Counting stopped
-- working the moment a patient could hold six rows rather than two: "fewer
-- than two rows exist" no longer means "not finished".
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
  ),
  shaped as (
    select pp.*, case when pp.prev_day = pp.first_day then null else pp.prev_day end as use_prev
    from per_patient pp
  )
  select s.patient_id, s.photo_count, s.day_count, s.first_day,
         s.use_prev as prev_day, s.latest_day, s.latest_taken_at
  from shaped s
  where (
    not exists (
      select 1 from public.skin_progress sp
       where sp.patient_id = s.patient_id and sp.measure = 'overall'
         and sp.after_day = s.latest_day
    )
    or (
      s.use_prev is not null
      and not exists (
        select 1 from public.skin_progress sp
         where sp.patient_id = s.patient_id and sp.measure = 'since_last'
           and sp.after_day = s.latest_day
      )
    )
  )
  and (not p_only_today or s.latest_day = (now() at time zone 'Asia/Kolkata')::date)
  order by s.latest_taken_at desc, s.patient_id
  limit greatest(1, least(coalesce(p_limit, 25), 200));
$function$;

revoke all on function public.skin_progress_queue(integer, boolean) from public, anon, authenticated;
grant execute on function public.skin_progress_queue(integer, boolean) to service_role;
