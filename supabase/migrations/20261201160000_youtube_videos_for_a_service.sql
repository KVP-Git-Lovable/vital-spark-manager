-- Educational YouTube videos, found per service and shown to patients.
--
-- The clinic asked for a videos section in the patient article view, filled
-- automatically with material relevant to the booked service, so a doctor can
-- turn the screen round and show somebody what a treatment looks like.
--
-- ── Why these do not live in knowledge_articles.resources ──
--
-- An article's resources are doctor-reviewed clinical content. A trigger
-- (knowledge_article_guard) gates every write, revision is bumped server-side
-- on each one, and knowledge_article_snapshot copies the whole row into the
-- immutable knowledge_article_revisions table. Automatic, machine-found videos
-- written there would bump the revision and file a snapshot on every refresh -
-- a review history full of edits no doctor ever made, in the record that
-- exists precisely to show who approved what.
--
-- So they get their own table. The videos still appear by themselves, with
-- nobody approving anything, which is what was asked for; what they do not do
-- is rewrite the article's review history to get there.
--
-- ── Why the title and channel are columns ──
--
-- They are YouTube's own strings, read back from the API after the search, and
-- stored so the clinic sees what the video is actually called rather than a
-- description something else wrote about it. A video id alone would mean the
-- patient view could only show a bare frame.
--
-- Nothing below renames, drops or tightens anything that already exists, so
-- the CURRENTLY PUBLISHED build keeps working untouched - it simply never
-- reads these two tables.

create table if not exists public.service_videos (
  id          uuid primary key default gen_random_uuid(),

  service_id  uuid not null references public.services(id) on delete cascade,

  -- The YouTube id, not a URL. The client rebuilds the address through
  -- embeddableVideo(), which is the single gatekeeper for what may be framed,
  -- so a row here can never widen what the player accepts.
  video_id    text not null,

  -- YouTube's own strings, as returned by the API.
  title       text not null,
  channel     text not null,
  thumbnail_url text,

  -- Real length from videos.list, used to drop clickbait shorts and
  -- three-hour streams. Nullable: unknown is not zero.
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),

  -- Which language search found it under. Mangalore patients are a mix.
  language    text not null default 'en' check (language in ('en', 'hi', 'kn')),

  -- Search position, so the most relevant plays first.
  rank        integer not null default 0,

  -- ── The removal, which is not an approval ──
  --
  -- Videos are live the moment the runner finds them. This marks one a doctor
  -- has taken down. The ROW IS KEPT rather than deleted so the next run cannot
  -- quietly find the same video again and put it back; the upsert preserves
  -- this column on purpose.
  hidden_at   timestamptz,
  hidden_by   uuid,

  fetched_at  timestamptz not null default now(),

  -- One row per video per service: a refresh updates in place instead of
  -- growing duplicates of the same clip.
  unique (service_id, video_id)
);

comment on table public.service_videos is
  'Educational YouTube videos found automatically per service and shown in the patient article view. Written only by the service-videos-run function; hidden_at marks one a doctor removed, and the row is kept so a later run cannot restore it.';

comment on column public.service_videos.hidden_at is
  'Set when a doctor removes the video. The row is retained deliberately - deleting it would let the next search find the same clip again.';

-- The patient view asks for one service's visible videos, best first.
create index if not exists service_videos_service_idx
  on public.service_videos (service_id, rank)
  where hidden_at is null;

alter table public.service_videos enable row level security;

-- Clinic data is staff-only at the database, and a new table gets the same
-- restrictive gate as every other one.
drop policy if exists signed_in_must_be_staff on public.service_videos;
create policy signed_in_must_be_staff on public.service_videos
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

-- ...and its own policy asks the same question rather than USING (true), so
-- access never rests on that one rule alone.
drop policy if exists "Authenticated staff can read service_videos" on public.service_videos;
create policy "Authenticated staff can read service_videos" on public.service_videos
  for select to authenticated
  using ((select public.is_active_staff()));

-- Only a doctor or admin may take a video down - the same role that may
-- approve an article's clinical content.
drop policy if exists "Knowledge managers can hide service_videos" on public.service_videos;
create policy "Knowledge managers can hide service_videos" on public.service_videos
  for update to authenticated
  using ((select public.is_active_staff()) and (select public.can_manage_knowledge()))
  with check ((select public.is_active_staff()) and (select public.can_manage_knowledge()));

-- RLS decides WHICH ROWS, never which columns, so the policy above would let a
-- doctor rewrite a video's title or point it at another clip. Column grants are
-- the only thing that can say "you may set hidden_at and nothing else", and
-- Supabase grants ALL on new public tables by default, so the blanket grant has
-- to come off first. No insert and no delete for anybody: these rows are a
-- record of what a search returned, and the only writer is the runner on the
-- service key.
revoke all on public.service_videos from anon, authenticated;
grant select on public.service_videos to authenticated;
grant update (hidden_at, hidden_by) on public.service_videos to authenticated;

-- ── The brake ──
--
-- Shaped after skin_ai_state and knowledge_ai_state, with one difference: this
-- is NOT a permanent latch. YouTube's daily quota resets at midnight Pacific,
-- so a quotaExceeded is a "come back tomorrow", not a "stop until an admin
-- clears it". The row records the last run and the last refusal so the clinic
-- can see why a service has no videos yet; the runner reads it for reporting
-- and carries on.
create table if not exists public.service_videos_state (
  id          text primary key default 'youtube',
  reason      text not null,
  status_code integer not null,
  updated_at  timestamptz not null default now()
);

comment on table public.service_videos_state is
  'Last outcome of the service-videos-run job. Unlike skin_ai_state this is a record, not a latch: YouTube quota resets daily and the next run retries regardless.';

alter table public.service_videos_state enable row level security;

drop policy if exists signed_in_must_be_staff on public.service_videos_state;
create policy signed_in_must_be_staff on public.service_videos_state
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can read service_videos_state" on public.service_videos_state;
create policy "Authenticated staff can read service_videos_state" on public.service_videos_state
  for select to authenticated
  using ((select public.is_active_staff()));

drop policy if exists "Admins can clear service_videos_state" on public.service_videos_state;
create policy "Admins can clear service_videos_state" on public.service_videos_state
  for delete to authenticated
  using ((select public.is_active_staff()) and (select public.is_admin_user()));

revoke all on public.service_videos_state from anon, authenticated;
grant select, delete on public.service_videos_state to authenticated;

-- ── When each service was last looked at ──
--
-- Separate from service_videos, and not a sentinel row inside it, because a
-- service that genuinely has no suitable video still has to be recorded as
-- searched. Without this, the queue hands those services back every day and
-- they eat the quota that the never-searched ones need: a search costs 100 of
-- the 10,000 daily units, so the whole day buys a hundred of them.
create table if not exists public.service_video_searches (
  service_id  uuid primary key references public.services(id) on delete cascade,
  searched_at timestamptz not null default now(),
  -- How many survived the filters. Zero is a useful answer: it tells the
  -- clinic the service has nothing worth showing rather than that the job
  -- has not reached it.
  found       integer not null default 0,
  -- A consultation or a named doctor, deliberately never searched.
  skipped     boolean not null default false
);

comment on table public.service_video_searches is
  'When each service was last searched for videos, and how many were kept. Separate from service_videos so a service that genuinely has no suitable video is not re-searched daily - a YouTube search costs 100 of the 10,000 daily quota units.';

alter table public.service_video_searches enable row level security;

drop policy if exists signed_in_must_be_staff on public.service_video_searches;
create policy signed_in_must_be_staff on public.service_video_searches
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can read service_video_searches" on public.service_video_searches;
create policy "Authenticated staff can read service_video_searches" on public.service_video_searches
  for select to authenticated
  using ((select public.is_active_staff()));

revoke all on public.service_video_searches from anon, authenticated;
grant select on public.service_video_searches to authenticated;

-- ── What to search next ──
--
-- Answered in the database so the runner does not drag 82 services and their
-- search history into Deno to work it out. A service drops out of the queue
-- once it has been searched inside the refresh window, so the queue drains
-- itself and a daily run costs nothing once everything is covered.
--
-- SECURITY INVOKER on purpose: it reads as the caller, which is the service
-- key in the runner, so it cannot become a way around the staff gate.
create or replace function public.service_videos_due(_limit integer default 8, _stale_days integer default 30)
returns table (service_id uuid, service_name text, service_category text)
language sql
stable
security invoker
set search_path = public
as $$
  select s.id, s.name, s.category
  from public.services s
  left join public.service_video_searches q on q.service_id = s.id
  where q.searched_at is null
     or q.searched_at < now() - make_interval(days => greatest(_stale_days, 1))
  -- Never searched first, then the stalest. A service nobody has covered yet
  -- is worth more than refreshing one that already shows something.
  order by q.searched_at asc nulls first, s.name
  limit greatest(_limit, 1);
$$;

comment on function public.service_videos_due(integer, integer) is
  'Services needing a YouTube search: never searched first, then the stalest. Keyed off service_video_searches so a service with no usable video is not re-searched every day.';
