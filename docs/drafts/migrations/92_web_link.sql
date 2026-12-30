-- DRAFT 92. Terium Web Link: one shared page for every company on the same job (materials, crews, deadlines, deliveries, questions, a fix list, a daily log). NOT applied, needs the owner's yes.
-- OFF after applying: link_switch says off, and every company starts with 0 jobs of its own. No existing table, function or rule is changed.
--
-- The wall between companies, which is the point of this file
--   No table can be read or written directly by anybody: row security is on, there is no policy, and all rights are taken away. Everything goes through the link_ functions below.
--   Each of them first asks nxq_link_seat(): which company is this person from, and what is that company on this job? No seat, no answer, and the answer is the same as for a job that does not exist.
--   What a seat sees is decided in ONE place, nxq_link_sees(). The four sides on a job:
--     runner   the company that runs the job: everything except what another company keeps to itself
--     partner  what is shared with the job, and everything of its own
--     supplier only the materials it was named for, and only the lines it needs to bring them
--     viewer   the job itself and shared deadlines, nothing to change
--   Each item says who may see it: 'job' (everybody but suppliers and viewers), 'runner' (own company and the one that runs the job) or 'own' (own company only).
--   The first planned day of a delivery or a date (for the numbers) goes only to those named in docs/WEB_LINK.md, never to a viewer, and starts new when a line is opened to more companies.
--   Private notes and costs are in a table of their own and only ever go to the company that wrote them, also when the item is shared.
--   Something to fix is read by the two companies it is between and by the one that runs the job, never by the other partners. A page of the daily log is the company's own until it is handed in; what it says about safety goes no further than the one that runs the job.
--   Another company's supplier is not named to the other partners, also not in the record or in a late message.
--   A question or a change is between two companies. Nobody else reads it, the company that runs the job included, unless a question is opened to the job on purpose. What was wrong with a delivery is read by those who signed, whose material it is, who runs the job and who brought it.
--   A job that is marked as done keeps its plan as it is (nxq_link_open_job): no new or changed materials, work or dates, nothing signed for, no page of the log for a later day. Questions, changes, the fix list, notes and reading go on.
-- What is kept about people: a name, the company, a role, which terms they agreed to, and who changed what on a job. The name also stays at what somebody signed or said for the company (a delivery, a question, a yes or no), because the other company relies on it. No email address after an invitation is used, no place, no phone, no working hours of a person.
-- It has nothing to do with public.clients: a company can use only this, without a website, and a client's website data is never reachable from here, or the other way round.
-- Needed later, with the screens: delete_my_data (draft 64) should also close a company here. A deleted login already takes its row and its name with it.
-- Undo: update public.link_switch set is_on = false where only_row;

create table if not exists public.link_switch (only_row boolean primary key default true check (only_row), is_on boolean not null default false, updated_at timestamptz not null default now());
insert into public.link_switch(only_row) values (true) on conflict do nothing;

create table if not exists public.link_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120 and name !~ '[<>]'),
  trade text check (length(trade) <= 120 and trade !~ '[<>]'),
  jobs_allowed integer not null default 0 check (jobs_allowed between 0 and 1000), -- how many running jobs of its own; joining somebody else's job is always free
  created_at timestamptz not null default now()
);
create table if not exists public.link_people (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.link_companies(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade, -- one login works for one company, so there is never a question which one is meant
  name text not null check (length(btrim(name)) between 1 and 80 and name !~ '[<>]'),
  role text not null default 'member' check (role in ('lead', 'member')),
  agreed_to text, -- which version of the terms this login agreed to when it was made; empty as long as the pages are a draft, or for a login made before
  created_at timestamptz not null default now()
);
create index if not exists link_people_company_idx on public.link_people(company_id);
-- Buying: a company asks for a number of jobs, the owner answers with a price in words and a payment link, the company pays, the owner opens the jobs. What counts is jobs_allowed above; this is only the talk about it.
create table if not exists public.link_plans (
  company_id uuid primary key references public.link_companies(id) on delete cascade,
  asked_by uuid references public.link_people(id) on delete set null, -- their login's email address is looked up when the owner reads it, never kept here
  asked_jobs integer check (asked_jobs between 1 and 1000), asked_note text check (length(asked_note) <= 600 and asked_note !~ '[<>]'), asked_at timestamptz,
  offer_jobs integer check (offer_jobs between 1 and 1000), offer_words text check (length(btrim(offer_words)) between 1 and 1000 and offer_words !~ '[<>]'),
  offer_url text check (offer_url ~ '^https://buy\.stripe\.com/[A-Za-z0-9_]{6,120}$'), offered_at timestamptz,
  said_paid_at timestamptz, stop_asked_at timestamptz, since timestamptz,
  check ((asked_at is null) = (asked_jobs is null)), check ((offered_at is null) = (offer_jobs is null) and (offered_at is null) = (offer_words is null)),
  check (offered_at is null or asked_at is not null), check (said_paid_at is null or offered_at is not null)
);
create index if not exists link_plans_asked_by_idx on public.link_plans(asked_by);
create table if not exists public.link_jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.link_companies(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160 and name !~ '[<>]'),
  place text check (length(place) <= 240 and place !~ '[<>]'),
  starts_on date, ends_on date, status text not null default 'running' check (status in ('planned', 'running', 'done')),
  version integer not null default 1,
  done_at timestamptz, -- when it was marked as done; from then on its plan stays as it is, see nxq_link_open_job()
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists link_jobs_company_idx on public.link_jobs(company_id);
-- One line per company on a job. company_id stays empty until the invitation is accepted.
create table if not exists public.link_seats (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  company_id uuid references public.link_companies(id) on delete cascade,
  invited_by uuid references public.link_companies(id) on delete set null,
  side text not null check (side in ('runner', 'partner', 'supplier', 'viewer')),
  name text not null check (length(btrim(name)) between 1 and 120 and name !~ '[<>]'), -- what the inviting company calls them
  does text check (length(does) <= 200 and does !~ '[<>]'),
  contact_name text check (length(contact_name) <= 80 and contact_name !~ '[<>]'),
  contact_phone text check (contact_phone ~ '^[0-9+() .x-]{5,30}$'),
  status text not null default 'invited' check (status in ('invited', 'active', 'left')),
  created_at timestamptz not null default now(),
  unique (job_id, company_id), check (status = 'invited' or company_id is not null)
);
create unique index if not exists link_seats_one_runner_idx on public.link_seats(job_id) where side = 'runner';
create index if not exists link_seats_company_idx on public.link_seats(company_id);
create index if not exists link_seats_invited_by_idx on public.link_seats(invited_by);
create table if not exists public.link_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.link_companies(id) on delete cascade, -- who invites
  seat_id uuid unique references public.link_seats(id) on delete cascade, -- a company for a job; empty = a colleague
  role text not null default 'member' check (role in ('lead', 'member')),
  name text not null check (length(btrim(name)) between 1 and 120 and name !~ '[<>]'),
  email text not null check (email = lower(btrim(email)) and length(email) between 5 and 254),
  code_hash text not null unique, -- the code itself is shown once and never stored
  expires_at timestamptz not null, created_at timestamptz not null default now()
);
create index if not exists link_invites_company_idx on public.link_invites(company_id);

create table if not exists public.link_materials (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  company_id uuid not null references public.link_companies(id) on delete cascade,
  seen_by text not null default 'job' check (seen_by in ('job', 'runner', 'own')),
  name text not null check (length(btrim(name)) between 1 and 160 and name !~ '[<>]'),
  amount text check (length(amount) <= 80 and amount !~ '[<>]'),
  supplier_id uuid references public.link_seats(id) on delete set null,
  needed_by date, promised_for date, first_promised date, first_set_at timestamptz, -- first_*: the day as first planned, for the numbers. What counts as planning is decided in nxq_link_first
  status text not null default 'needed' check (status in ('needed', 'ordered', 'making', 'on_the_way', 'on_site', 'used', 'returned')),
  left_from text check (length(left_from) <= 160 and left_from !~ '[<>]'), left_at timestamptz, miles numeric(7, 1) check (miles between 0 and 20000),
  arrives_at timestamptz, arrives_guess boolean not null default false, -- true = worked out from the distance, false = somebody typed it
  spot text check (length(spot) <= 160 and spot !~ '[<>]'),
  holds_up uuid, version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists link_materials_job_idx on public.link_materials(job_id, needed_by);
create index if not exists link_materials_company_idx on public.link_materials(company_id);
create index if not exists link_materials_supplier_idx on public.link_materials(supplier_id);
create table if not exists public.link_work (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  company_id uuid not null references public.link_companies(id) on delete cascade,
  seen_by text not null default 'job' check (seen_by in ('job', 'runner', 'own')),
  name text not null check (length(btrim(name)) between 1 and 160 and name !~ '[<>]'),
  people integer check (people between 0 and 5000), starts_on date, ends_on date,
  status text not null default 'planned' check (status in ('planned', 'here', 'waiting', 'done')),
  waits_for uuid references public.link_materials(id) on delete set null,
  after_id uuid references public.link_work(id) on delete set null, due_id uuid, -- starts after this work; has to be ready for this date
  done_at timestamptz,
  version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_on >= starts_on), check (after_id <> id)
);
create index if not exists link_work_job_idx on public.link_work(job_id, starts_on);
create index if not exists link_work_company_idx on public.link_work(company_id);
create index if not exists link_work_waits_for_idx on public.link_work(waits_for);
alter table public.link_materials drop constraint if exists link_materials_holds_up_fkey;
alter table public.link_materials add constraint link_materials_holds_up_fkey foreign key (holds_up) references public.link_work(id) on delete set null;
create index if not exists link_materials_holds_up_idx on public.link_materials(holds_up);
create table if not exists public.link_deadlines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  company_id uuid not null references public.link_companies(id) on delete cascade,
  seen_by text not null default 'job' check (seen_by in ('job', 'runner', 'own')),
  name text not null check (length(btrim(name)) between 1 and 160 and name !~ '[<>]'),
  due_on date not null, done_on date, first_due date, first_set_at timestamptz, after_id uuid references public.link_deadlines(id) on delete set null,
  version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (after_id <> id)
);
create index if not exists link_deadlines_job_idx on public.link_deadlines(job_id, due_on);
create index if not exists link_deadlines_company_idx on public.link_deadlines(company_id);
create index if not exists link_deadlines_after_idx on public.link_deadlines(after_id);
alter table public.link_work drop constraint if exists link_work_due_id_fkey;
alter table public.link_work add constraint link_work_due_id_fkey foreign key (due_id) references public.link_deadlines(id) on delete set null;
create index if not exists link_work_after_idx on public.link_work(after_id);
create index if not exists link_work_due_idx on public.link_work(due_id);
-- "Running late", said on purpose by a company. One message per line, a newer one takes its place. Whoever sees the line sees it, nobody else.
create table if not exists public.link_late_news (
  item_id uuid primary key, job_id uuid not null references public.link_jobs(id) on delete cascade,
  kind text not null check (kind in ('material', 'work', 'deadline')),
  company_id uuid references public.link_companies(id) on delete set null, -- who says it
  was jsonb not null, day_open boolean not null default false, -- the days as they were before the first message; true = the new day is not known yet
  why text check (length(why) <= 300 and why !~ '[<>]'),
  got uuid[] not null default '{}', -- companies that pressed "Got it"
  said_at timestamptz not null default clock_timestamp()
);
create index if not exists link_late_news_job_idx on public.link_late_news(job_id);
create index if not exists link_late_news_company_idx on public.link_late_news(company_id);
-- Something came and somebody signed for it. Never changed afterwards: a mistake is taken back as a whole, and only as long as the other side has not answered.
create table if not exists public.link_deliveries (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.link_materials(id) on delete cascade, job_id uuid not null references public.link_jobs(id) on delete cascade,
  company_id uuid references public.link_companies(id) on delete set null, signed_name text not null, signed_at timestamptz not null default clock_timestamp(), -- who took it
  brought_by uuid references public.link_companies(id) on delete set null,
  came_at timestamptz not null, got text check (length(got) <= 80 and got !~ '[<>]'), ticket text check (length(ticket) <= 60 and ticket !~ '[<>]'),
  more_comes boolean not null default false, rest_on date, -- the rest is still to come, and when
  short boolean not null default false, damaged boolean not null default false, wrong boolean not null default false, words text check (length(words) <= 1000),
  answer text check (length(answer) <= 1000), answer_agrees boolean, answered_name text, answered_at timestamptz, settled_name text, settled_at timestamptz,
  promised_on date, needed_on date, -- the two days as they stood when it came: moving them later does not make a delivery better or worse
  was jsonb not null, -- the line before, for taking it back
  check (not (short or damaged or wrong) or length(btrim(words)) > 0), check (rest_on is null or more_comes)
);
create index if not exists link_deliveries_material_idx on public.link_deliveries(material_id, signed_at);
create index if not exists link_deliveries_job_idx on public.link_deliveries(job_id);
create index if not exists link_deliveries_company_idx on public.link_deliveries(company_id);
create index if not exists link_deliveries_brought_by_idx on public.link_deliveries(brought_by);
-- A question, or a change to what was agreed. Between two companies. A change counts once the other one said yes; nothing in it can be changed afterwards.
create table if not exists public.link_asks (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  kind text not null check (kind in ('question', 'change')),
  number integer not null, -- counted per kind between these two companies, so it tells nobody how many others there are
  from_company uuid references public.link_companies(id) on delete set null, to_company uuid references public.link_companies(id) on delete set null,
  shared boolean not null default false, -- a question the company running the job and all partners may read
  title text not null check (length(btrim(title)) between 1 and 160 and title !~ '[<>]'), words text check (length(words) <= 2000), answer_by date,
  cost numeric(12, 2) check (cost between -1000000000 and 1000000000), days integer check (days between -1000 and 1000), -- minus: it gets cheaper or faster. Empty: not known
  about_kind text check (about_kind in ('material', 'work', 'deadline')), about_id uuid,
  asked_name text not null, asked_at timestamptz not null default clock_timestamp(),
  status text not null default 'open' check (status in ('open', 'answered', 'yes', 'no', 'back', 'dropped')), -- back: taken back. dropped: one of the two went off the job
  answer text check (length(answer) <= 2000), answered_name text, answered_at timestamptz,
  check (kind = 'change' or (cost is null and days is null)), check (kind = 'question' or not shared), check ((about_kind is null) = (about_id is null)),
  check (kind = 'question' or status <> 'answered'), check (kind = 'change' or status not in ('yes', 'no'))
);
create index if not exists link_asks_job_idx on public.link_asks(job_id, asked_at);
create index if not exists link_asks_from_idx on public.link_asks(from_company);
create index if not exists link_asks_to_idx on public.link_asks(to_company, status);
-- Something that has to be put right, given by one company to another or to itself. The one that found it also says when it is good; the one that repairs it never does.
create table if not exists public.link_fixes (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  number integer not null, -- counted between these two companies, so it tells nobody how many others there are
  from_company uuid references public.link_companies(id) on delete set null, to_company uuid references public.link_companies(id) on delete set null,
  private boolean not null default false, -- on a company's own list only: the company running the job does not see it
  title text not null check (length(btrim(title)) between 1 and 160 and title !~ '[<>]'), place text check (length(place) <= 160 and place !~ '[<>]'), words text check (length(words) <= 2000),
  due_on date, urgent boolean not null default false,
  about_kind text check (about_kind in ('material', 'work', 'deadline')), about_id uuid,
  passed_from uuid references public.link_fixes(id) on delete set null, -- the company it was given to handed it on to another one; only that company and the one running the job are told
  asked_name text not null, asked_at timestamptz not null default clock_timestamp(),
  status text not null default 'open' check (status in ('open', 'fixed', 'not_ours', 'checked', 'back', 'dropped')), -- back: taken back. dropped: one of the two went off the job
  talk jsonb not null default '[]'::jsonb, version integer not null default 1,
  check (not private or from_company = to_company), check ((about_kind is null) = (about_id is null)), check (passed_from <> id)
);
create index if not exists link_fixes_job_idx on public.link_fixes(job_id, asked_at);
create index if not exists link_fixes_from_idx on public.link_fixes(from_company, status);
create index if not exists link_fixes_to_idx on public.link_fixes(to_company, status);
create index if not exists link_fixes_passed_idx on public.link_fixes(passed_from);
-- The daily log: one page per company and day. Only the company itself reads it until it is handed in; from then on it stands, and later words are added below with their own time.
create table if not exists public.link_days (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.link_jobs(id) on delete cascade, company_id uuid references public.link_companies(id) on delete set null,
  day date not null, seen_by text not null default 'runner' check (seen_by in ('job', 'runner', 'own')),
  sky text check (sky in ('clear', 'cloudy', 'rain', 'storm', 'snow', 'wind', 'heat', 'cold')), temperature text check (length(temperature) <= 40 and temperature !~ '[<>]'),
  people integer check (people between 0 and 5000), done text check (length(done) <= 4000), held_up text check (length(held_up) <= 2000), hours_lost numeric(3, 1) check (hours_lost between 0 and 24),
  visitors text check (length(visitors) <= 1000), hurt boolean not null default false, safety text check (length(safety) <= 2000), -- the last two: only the company itself and the one running the job
  written_name text, signed_name text, signed_at timestamptz, added jsonb not null default '[]'::jsonb,
  version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (job_id, company_id, day), check (signed_at is null or length(btrim(done)) > 0)
);
create index if not exists link_days_job_idx on public.link_days(job_id, day desc);
create index if not exists link_days_company_idx on public.link_days(company_id);
-- What a company writes for itself at an item. Nobody else ever gets this, the company that runs the job included.
create table if not exists public.link_notes (
  company_id uuid not null references public.link_companies(id) on delete cascade,
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  item_id uuid not null, note text check (length(note) <= 2000), cost numeric(12, 2) check (cost between 0 and 1000000000), updated_at timestamptz not null default now(),
  primary key (company_id, item_id)
);
create index if not exists link_notes_job_idx on public.link_notes(job_id);
-- Every change on a job. Notes and costs are never in here.
create table if not exists public.link_events (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.link_jobs(id) on delete cascade,
  company_id uuid references public.link_companies(id) on delete set null, -- who did it
  person_id uuid references public.link_people(id) on delete set null,
  owner_id uuid references public.link_companies(id) on delete set null, -- whose item it is
  seen_by text not null check (seen_by in ('job', 'runner', 'own')),
  kind text not null check (kind in ('job', 'company', 'material', 'work', 'deadline')), item_id uuid,
  what text not null check (what in ('added', 'changed', 'removed', 'invited', 'joined', 'left', 'late', 'came', 'unsigned')), name text not null,
  changes jsonb not null default '[]'::jsonb, created_at timestamptz not null default now()
);
create index if not exists link_events_job_idx on public.link_events(job_id, id desc);
create index if not exists link_events_item_idx on public.link_events(item_id);
create index if not exists link_events_company_idx on public.link_events(company_id);
create index if not exists link_events_person_idx on public.link_events(person_id);
create index if not exists link_events_owner_idx on public.link_events(owner_id);

do $$ declare t text; begin
  foreach t in array array['link_switch', 'link_companies', 'link_people', 'link_jobs', 'link_seats', 'link_invites', 'link_materials', 'link_work', 'link_deadlines', 'link_notes', 'link_events', 'link_late_news', 'link_plans', 'link_deliveries', 'link_asks', 'link_fixes', 'link_days'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---- Who is asking ----
-- The person behind this login, or a refusal. The platform owner's own login never takes part: it would open the owner's side to a job.
create or replace function public.nxq_link_me(needs_lead boolean default false)
returns public.link_people language plpgsql stable security definer set search_path = public as $$
declare me public.link_people%rowtype;
begin
  if auth.uid() is null or auth.role() is distinct from 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  if not exists (select 1 from public.link_switch where is_on) then raise insufficient_privilege using message = 'Web Link is not open yet.', hint = 'link_off'; end if;
  select * into me from public.link_people p where p.user_id = auth.uid() and not exists (select 1 from public.owner_users o where o.auth_user_id = p.user_id);
  if me.id is null then raise insufficient_privilege using message = 'This login does not belong to a company here yet.', hint = 'link_no_company'; end if;
  if needs_lead and me.role <> 'lead' then raise insufficient_privilege using message = 'Only a lead of your company can do this.', hint = 'link_lead_only'; end if;
  return me;
end;
$$;
-- The seat of this person's company on one job. "Not found" for a job that is not theirs, so nobody can find out which jobs exist.
create or replace function public.nxq_link_seat(target_job uuid, needs_lead boolean default false)
returns public.link_seats language plpgsql stable security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(false); seat public.link_seats%rowtype;
begin
  select * into seat from public.link_seats s where s.job_id = target_job and s.company_id = me.company_id and s.status = 'active';
  if seat.id is null then raise no_data_found using message = 'This job was not found.', hint = 'link_not_found'; end if;
  if needs_lead and me.role <> 'lead' then raise insufficient_privilege using message = 'Only a lead of your company can do this.', hint = 'link_lead_only'; end if;
  return seat;
end;
$$;
-- THE rule. seat: who looks. item_company: whose item. item_supplier: the seat it was given to, if any.
create or replace function public.nxq_link_sees(seat public.link_seats, item_kind text, item_company uuid, item_seen_by text, item_supplier uuid default null)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(case seat.side
    when 'runner' then item_company = seat.company_id or item_seen_by in ('job', 'runner')
    when 'partner' then item_company = seat.company_id or item_seen_by = 'job' or item_supplier = seat.id
    when 'supplier' then item_kind = 'material' and item_supplier = seat.id
    when 'viewer' then item_kind = 'deadline' and item_seen_by = 'job'
  end, false);
$$;
-- Which companies on the job a seat may know about: a supplier is only known to the one that runs the job and to the company that brought it.
create or replace function public.nxq_link_knows(seat public.link_seats, other public.link_seats)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(other.id = seat.id or seat.side = 'runner' or (seat.side = 'partner' and (other.side in ('runner', 'partner') or other.invited_by = seat.company_id)) or other.side = 'runner', false);
$$;

create or replace function public.nxq_link_log(seat public.link_seats, owner uuid, visible text, kind text, item uuid, what text, name text, changes jsonb default '[]'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.link_events(job_id, company_id, person_id, owner_id, seen_by, kind, item_id, what, name, changes)
  values (seat.job_id, seat.company_id, (select p.id from public.link_people p where p.user_id = auth.uid()), owner, visible, kind, item, what, name, changes);
$$;

-- ---- My company ----
create or replace function public.link_me()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.link_people%rowtype; c public.link_companies%rowtype;
begin
  if auth.uid() is null or auth.role() is distinct from 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  if not exists (select 1 from public.link_switch where is_on) then return jsonb_build_object('on', false); end if;
  select * into me from public.link_people p where p.user_id = auth.uid();
  if me.id is null then return jsonb_build_object('on', true, 'company', null); end if;
  me := public.nxq_link_me();
  select * into c from public.link_companies where id = me.company_id;
  return jsonb_build_object('on', true,
    'me', jsonb_build_object('id', me.id, 'name', me.name, 'role', me.role),
    'company', jsonb_build_object('id', c.id, 'name', c.name, 'trade', c.trade, 'jobs_allowed', c.jobs_allowed, 'jobs_running', (select count(*) from public.link_jobs j where j.company_id = c.id and j.status <> 'done')),
    'people', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role) order by p.created_at, p.id) from public.link_people p where p.company_id = c.id),
    'invited', case when me.role = 'lead' then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'email', i.email, 'role', i.role, 'expires_at', i.expires_at) order by i.created_at), '[]'::jsonb) from public.link_invites i where i.company_id = c.id and i.seat_id is null and i.expires_at > now()) else '[]'::jsonb end,
    'plan_news', me.role = 'lead' and exists (select 1 from public.link_plans l where l.company_id = c.id and l.offered_at is not null and l.said_paid_at is null));
end;
$$;
-- Written down like at every other sign-up (migration 346): only something that looks like the date on the page.
create or replace function public.nxq_link_terms()
returns text language sql stable security definer set search_path = public as $$
  select btrim(u.raw_user_meta_data->>'terms_version') from auth.users u where u.id = auth.uid() and btrim(u.raw_user_meta_data->>'terms_version') ~ '^[A-Z][a-z]{2,8} [0-9]{1,2}, 20[0-9]{2}$';
$$;

create or replace function public.nxq_link_confirmed_email()
returns text language plpgsql stable security definer set search_path = public as $$
declare mail text;
begin
  if auth.uid() is null or auth.role() is distinct from 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  if not exists (select 1 from public.link_switch where is_on) then raise insufficient_privilege using message = 'Web Link is not open yet.', hint = 'link_off'; end if;
  select lower(u.email) into mail from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if mail is null then raise exception 'Confirm your email address first.'; end if;
  if exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'The owner login cannot take part in a job. Use another email address.'; end if;
  return mail;
end;
$$;
create or replace function public.link_start_company(company_name text, my_name text, company_trade text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  perform public.nxq_link_confirmed_email();
  if exists (select 1 from public.link_people where user_id = auth.uid()) then raise exception 'This login already belongs to a company.'; end if;
  begin
    insert into public.link_companies(name, trade) values (btrim(company_name), nullif(btrim(company_trade), '')) returning id into c;
    insert into public.link_people(company_id, user_id, name, role, agreed_to) values (c, auth.uid(), btrim(my_name), 'lead', public.nxq_link_terms());
  exception when check_violation or not_null_violation then raise exception 'Type the name of your company and your own name, without < or >.'; end;
  return public.link_me();
end;
$$;
create or replace function public.link_save_company(company_name text, company_trade text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true);
begin
  begin update public.link_companies set name = btrim(company_name), trade = nullif(btrim(company_trade), '') where id = me.company_id;
  exception when check_violation or not_null_violation then raise exception 'Type the name of your company, without < or >.'; end;
  update public.link_seats set name = btrim(company_name) where company_id = me.company_id;
  return public.link_me();
end;
$$;
-- A lead takes a colleague off the list, or somebody leaves. A company always keeps one lead.
create or replace function public.link_remove_person(target_person uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(); them public.link_people%rowtype;
begin
  if target_person <> me.id then me := public.nxq_link_me(true); end if;
  perform 1 from public.link_companies where id = me.company_id for update;
  select * into them from public.link_people where id = target_person and company_id = me.company_id;
  if them.id is null then raise exception 'This person was not found.'; end if;
  if them.role = 'lead' and (select count(*) from public.link_people where company_id = me.company_id and role = 'lead') = 1 then raise exception 'A company needs at least one lead. Make somebody else a lead first.'; end if;
  delete from public.link_people where id = them.id;
  return true;
end;
$$;
create or replace function public.link_set_role(target_person uuid, target_role text)
returns boolean language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); them public.link_people%rowtype;
begin
  if target_role is null or target_role not in ('lead', 'member') then raise exception 'Choose a role.'; end if;
  perform 1 from public.link_companies where id = me.company_id for update;
  select * into them from public.link_people where id = target_person and company_id = me.company_id;
  if them.id is null then raise exception 'This person was not found.'; end if;
  if them.role = 'lead' and target_role <> 'lead' and (select count(*) from public.link_people where company_id = me.company_id and role = 'lead') = 1 then raise exception 'A company needs at least one lead. Make somebody else a lead first.'; end if;
  update public.link_people set role = target_role where id = them.id;
  return true;
end;
$$;

-- ---- Invitations ----
create or replace function public.nxq_link_invite(me public.link_people, seat uuid, target_name text, target_email text, target_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare mail text := lower(btrim(coalesce(target_email, ''))); called text := btrim(coalesce(target_name, '')); code text; ends timestamptz := now() + interval '14 days'; made uuid;
begin
  if mail !~ '^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]{2,}$' or length(mail) > 254 then raise exception 'Type a full email address.'; end if;
  if length(called) not between 1 and 120 or called ~ '[<>]' then raise exception 'Type a name of up to 120 characters, without < or >.'; end if;
  delete from public.link_invites i where i.company_id = me.company_id and (i.expires_at <= now() or (seat is not null and i.seat_id = seat) or (seat is null and i.seat_id is null and i.email = mail));
  if (select count(*) from public.link_invites i where i.company_id = me.company_id) >= 100 then raise exception 'There are 100 open invitations. Take some back first.'; end if;
  code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.link_invites(company_id, seat_id, role, name, email, code_hash, expires_at) values (me.company_id, seat, target_role, called, mail, encode(extensions.digest(code, 'sha256'), 'hex'), ends) returning id into made;
  return jsonb_build_object('id', made, 'code', code, 'expires_at', ends);
end;
$$;
create or replace function public.link_invite_person(target_name text, target_email text, target_role text default 'member')
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true);
begin
  if target_role is null or target_role not in ('lead', 'member') then raise exception 'Choose a role.'; end if;
  if (select count(*) from public.link_people where company_id = me.company_id) >= 300 then raise exception 'Your company has 300 people here. Talk to us first.'; end if;
  return public.nxq_link_invite(me, null, target_name, target_email, target_role);
end;
$$;
-- The company that runs the job invites anybody. A partner may bring its own suppliers, nobody else.
create or replace function public.link_invite_company(target_job uuid, target_name text, target_email text, target_side text, target_does text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job, true); me public.link_people%rowtype := public.nxq_link_me(true); made public.link_seats%rowtype; answer jsonb;
begin
  if target_side is null or target_side not in ('partner', 'supplier', 'viewer') then raise exception 'Choose what this company is on the job.'; end if;
  if seat.side <> 'runner' and not (seat.side = 'partner' and target_side = 'supplier') then raise insufficient_privilege using message = 'Only the company that runs the job can invite this company.', hint = 'link_not_allowed'; end if;
  perform 1 from public.link_jobs where id = target_job for update;
  if (select count(*) from public.link_seats where job_id = target_job and status <> 'left') >= 100 then raise exception 'There are 100 companies on this job. Talk to us first.'; end if;
  begin insert into public.link_seats(job_id, invited_by, side, name, does) values (target_job, me.company_id, target_side, btrim(target_name), nullif(btrim(target_does), '')) returning * into made;
  exception when check_violation or not_null_violation then raise exception 'Type the name of the company, without < or >.'; end;
  answer := public.nxq_link_invite(me, made.id, target_name, target_email, 'lead');
  perform public.nxq_link_log(seat, me.company_id, case when target_side = 'partner' then 'job' else 'runner' end, 'company', made.id, 'invited', made.name);
  return answer || jsonb_build_object('seat_id', made.id);
end;
$$;
-- Taking an invitation back, or a new code for a company whose old one ran out.
create or replace function public.link_cancel_invite(target_invite uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); seat uuid;
begin
  delete from public.link_invites i where i.id = target_invite and i.company_id = me.company_id returning i.seat_id into seat;
  if not found then return false; end if;
  if seat is not null then delete from public.link_seats s where s.id = seat and s.status = 'invited'; end if;
  return true;
end;
$$;
create or replace function public.link_new_code(target_seat uuid, target_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); s public.link_seats%rowtype;
begin
  select * into s from public.link_seats where id = target_seat and invited_by = me.company_id and status = 'invited';
  if s.id is null then raise exception 'This invitation was not found.'; end if;
  perform public.nxq_link_seat(s.job_id, true);
  return public.nxq_link_invite(me, s.id, s.name, target_email, 'lead');
end;
$$;
-- What an invitation is for, before saying yes. Only for the login it was made for.
create or replace function public.nxq_link_open_invite(target_code text)
returns public.link_invites language plpgsql stable security definer set search_path = public as $$
declare mail text := public.nxq_link_confirmed_email(); i public.link_invites%rowtype;
begin
  select * into i from public.link_invites where code_hash = encode(extensions.digest(coalesce(target_code, ''), 'sha256'), 'hex') and expires_at > now();
  if i.id is null then raise exception 'This invitation has run out or was already used. Ask for a new one.'; end if;
  if i.email <> mail then raise exception 'This invitation was made for another email address.'; end if;
  return i;
end;
$$;
create or replace function public.link_read_invite(target_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i public.link_invites%rowtype := public.nxq_link_open_invite(target_code);
begin
  return jsonb_build_object('from', (select c.name from public.link_companies c where c.id = i.company_id), 'name', i.name, 'for', case when i.seat_id is null then 'person' else 'company' end,
    'job', (select j.name from public.link_seats s join public.link_jobs j on j.id = s.job_id where s.id = i.seat_id), 'side', (select s.side from public.link_seats s where s.id = i.seat_id),
    'has_company', exists (select 1 from public.link_people p where p.user_id = auth.uid()));
end;
$$;
create or replace function public.link_accept(target_code text, my_name text default null, company_name text default null, company_trade text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.link_invites%rowtype := public.nxq_link_open_invite(target_code); me public.link_people%rowtype; s public.link_seats%rowtype;
begin
  delete from public.link_invites where id = i.id; -- used up, also when two tabs try it at once
  if not found then raise exception 'This invitation has run out or was already used. Ask for a new one.'; end if;
  select * into me from public.link_people where user_id = auth.uid();
  if i.seat_id is null then
    if me.id is not null then raise exception 'This login already belongs to a company. Leave it first, or ask for an invitation to another email address.'; end if;
    begin insert into public.link_people(company_id, user_id, name, role, agreed_to) values (i.company_id, auth.uid(), coalesce(nullif(btrim(my_name), ''), left(i.name, 80)), i.role, public.nxq_link_terms());
    exception when check_violation then raise exception 'Type your name without < or >.'; end;
    return jsonb_build_object('job_id', null);
  end if;
  if me.id is null then
    perform public.link_start_company(coalesce(nullif(btrim(company_name), ''), i.name), my_name, company_trade);
    select * into me from public.link_people where user_id = auth.uid();
  elsif me.role <> 'lead' then raise exception 'Only a lead of your company can say yes to a job.';
  end if;
  select * into s from public.link_seats where id = i.seat_id and status = 'invited' for update;
  if s.id is null then raise exception 'This invitation has run out or was already used. Ask for a new one.'; end if;
  if exists (select 1 from public.link_seats o where o.job_id = s.job_id and o.company_id = me.company_id and o.status = 'active') then raise exception 'Your company is already on this job.'; end if;
  -- Back after leaving: the old line goes, what it was named for moves along.
  update public.link_materials m set supplier_id = s.id where m.supplier_id in (select o.id from public.link_seats o where o.job_id = s.job_id and o.company_id = me.company_id);
  delete from public.link_seats o where o.job_id = s.job_id and o.company_id = me.company_id;
  update public.link_seats set company_id = me.company_id, status = 'active', name = (select c.name from public.link_companies c where c.id = me.company_id) where id = s.id returning * into s;
  perform public.nxq_link_log(s, coalesce(s.invited_by, s.company_id), case when s.side = 'partner' then 'job' else 'runner' end, 'company', s.id, 'joined', s.name);
  return jsonb_build_object('job_id', s.job_id);
end;
$$;

-- ---- Jobs ----
-- One change at a time per job, and none to the plan of a job that is done: else a plan with one job would be enough for any number of them. What comes after the work stays possible: questions, changes, the fix list, notes, reading.
create or replace function public.nxq_link_open_job(target_job uuid)
returns void language plpgsql security definer set search_path = public as $$
declare state text;
begin
  select j.status into state from public.link_jobs j where j.id = target_job for update;
  if state = 'done' then raise exception using errcode = 'P0001', message = 'This job is marked as done, so its plan stays as it is. The company that runs the job can open it again.', hint = 'link_job_done'; end if;
end;
$$;
create or replace function public.link_save_job(target_job uuid, details jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); seat public.link_seats%rowtype; old public.link_jobs%rowtype; j public.link_jobs%rowtype; given jsonb := public.nxq_link_given(details, array['name', 'place', 'starts_on', 'ends_on', 'status']); allowed integer;
begin
  select c.jobs_allowed into allowed from public.link_companies c where c.id = me.company_id for update; -- one at a time per company, so the number of jobs holds
  if target_job is not null then
    seat := public.nxq_link_seat(target_job, true);
    if seat.side <> 'runner' then raise insufficient_privilege using message = 'Only the company that runs the job can change this.', hint = 'link_not_allowed'; end if;
    select * into old from public.link_jobs where id = target_job for update;
    if details ? 'version' and details->>'version' is distinct from old.version::text then raise exception using message = 'Somebody changed this a moment ago. Look at it again first.', hint = 'link_changed'; end if;
  else
    old.id := gen_random_uuid(); old.company_id := me.company_id; old.status := 'running'; old.version := 0; old.created_at := now();
  end if;
  begin
    j := jsonb_populate_record(old, given); j.version := old.version + 1; j.updated_at := now(); j.done_at := case when j.status = 'done' then coalesce(old.done_at, now()) end;
    if j.status <> 'done' and (target_job is null or old.status = 'done') and (select count(*) from public.link_jobs x where x.company_id = me.company_id and x.status <> 'done') >= allowed then
      raise exception using errcode = 'P0001', message = case when allowed = 0 then 'Running your own jobs is not part of your plan yet.' else 'All jobs of your plan are running. Finish one first.' end, hint = 'link_job_limit';
    end if;
    if target_job is null then insert into public.link_jobs select j.*;
    else update public.link_jobs set name = j.name, place = j.place, starts_on = j.starts_on, ends_on = j.ends_on, status = j.status, done_at = j.done_at, version = j.version, updated_at = j.updated_at where id = j.id; end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or string_data_right_truncation then raise exception 'Please check the name and the dates.'; end;
  if target_job is null then insert into public.link_seats(job_id, company_id, invited_by, side, name, status) select j.id, me.company_id, me.company_id, 'runner', c.name, 'active' from public.link_companies c where c.id = me.company_id returning * into seat; end if;
  perform public.nxq_link_log(seat, me.company_id, 'job', 'job', j.id, case when target_job is null then 'added' else 'changed' end, j.name, case when target_job is null then '[]'::jsonb else public.nxq_link_diff(to_jsonb(old), to_jsonb(j), given) end);
  return j.id;
end;
$$;
-- Only the keys that may be changed, with empty text as nothing.
create or replace function public.nxq_link_given(details jsonb, keys text[])
returns jsonb language plpgsql immutable set search_path = public as $$
declare k text;
begin
  if details is null or jsonb_typeof(details) <> 'object' then raise exception 'Nothing to save.'; end if;
  for k in select jsonb_object_keys(details) loop
    if k <> 'version' and k <> all (keys) then raise insufficient_privilege using message = 'You cannot change this here.', detail = k, hint = 'link_not_allowed'; end if;
    if jsonb_typeof(details->k) in ('object', 'array') then raise exception 'Please check what you typed.'; end if;
  end loop;
  return coalesce((select jsonb_object_agg(e.key, case when btrim(e.value #>> '{}') = '' then 'null'::jsonb when jsonb_typeof(e.value) = 'string' then to_jsonb(btrim(e.value #>> '{}')) else e.value end) from jsonb_each(details) e where e.key <> 'version'), '{}'::jsonb);
end;
$$;
-- What changed, for the record: old and new. A link to another line (a supplier, a crew) is only named as changed, because not everybody may know what it pointed to.
create or replace function public.nxq_link_diff(old_row jsonb, new_row jsonb, given jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(case when k in ('supplier_id', 'holds_up', 'waits_for', 'after_id', 'due_id') then jsonb_build_object('field', k) else jsonb_build_object('field', k, 'from', old_row->k, 'to', new_row->k) end order by k), '[]'::jsonb)
  from jsonb_object_keys(given) k where old_row->k is distinct from new_row->k;
$$;

create or replace function public.link_jobs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name, 'place', j.place, 'starts_on', j.starts_on, 'ends_on', j.ends_on, 'status', j.status, 'side', s.side,
      'runner', (select r.name from public.link_seats r where r.job_id = j.id and r.side = 'runner'),
      'late_news', case when j.status = 'done' then 0 else (select count(*) from jsonb_array_elements(public.nxq_link_late(s)) l where (l->>'for_us')::boolean and not (l->>'mine')::boolean and not (l->>'got')::boolean) end,
      'asks', (select count(*) from public.link_asks a where a.job_id = j.id and a.to_company = s.company_id and a.status = 'open'),
      'fixes', (select count(*) from public.link_fixes f where f.job_id = j.id and f.from_company <> f.to_company and ((f.to_company = s.company_id and f.status = 'open') or (f.from_company = s.company_id and f.status in ('fixed', 'not_ours'))))) order by j.status = 'done', j.ends_on nulls last, j.created_at), '[]'::jsonb)
    from public.link_seats s join public.link_jobs j on j.id = s.job_id where s.company_id = me.company_id and s.status = 'active');
end;
$$;

-- One job, with exactly what this company may see. Lists come sorted and are cut at a number no real job reaches.
create or replace function public.link_job(target_job uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); me public.link_people%rowtype := public.nxq_link_me(); j public.link_jobs%rowtype;
begin
  select * into j from public.link_jobs where id = target_job;
  return jsonb_build_object(
    'job', jsonb_build_object('id', j.id, 'name', j.name, 'place', j.place, 'starts_on', j.starts_on, 'ends_on', j.ends_on, 'status', j.status, 'done_at', j.done_at, 'version', j.version),
    'seat', jsonb_build_object('id', seat.id, 'side', seat.side, 'company_id', seat.company_id, 'lead', me.role = 'lead'),
    'companies', (select coalesce(jsonb_agg(
        jsonb_build_object('id', s.id, 'name', s.name, 'side', s.side, 'mine', s.id = seat.id, 'ask', public.nxq_link_may_ask(seat, s))
        || case when seat.side in ('runner', 'partner') or s.id = seat.id then jsonb_build_object('does', s.does, 'status', s.status, 'contact_name', s.contact_name, 'contact_phone', s.contact_phone, 'ours', s.invited_by = seat.company_id)
             when seat.side = 'supplier' then jsonb_build_object('contact_name', s.contact_name, 'contact_phone', s.contact_phone) else '{}'::jsonb end
        || case when me.role = 'lead' and s.status = 'invited' and s.invited_by = seat.company_id then jsonb_build_object('invite', (select jsonb_build_object('id', i.id, 'email', i.email, 'expires_at', i.expires_at) from public.link_invites i where i.seat_id = s.id and i.expires_at > now())) else '{}'::jsonb end
        order by array_position(array['runner', 'partner', 'supplier', 'viewer'], s.side), s.name, s.id), '[]'::jsonb)
      from public.link_seats s where s.job_id = target_job and s.status <> 'left' and (public.nxq_link_knows(seat, s)
        or (seat.side = 'supplier' and s.side = 'partner' and exists (select 1 from public.link_materials m where m.supplier_id = seat.id and m.company_id = s.company_id)))),
    'materials', (select coalesce(jsonb_agg(public.nxq_link_show_material(seat, m) order by m.needed_by nulls last, m.created_at, m.id), '[]'::jsonb)
      from (select * from public.link_materials x where x.job_id = target_job and public.nxq_link_sees(seat, 'material', x.company_id, x.seen_by, x.supplier_id) order by x.needed_by nulls last, x.created_at, x.id limit 3000) m),
    'work', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'company', public.nxq_link_company_name(w.job_id, w.company_id), 'mine', w.company_id = seat.company_id, 'seen_by', w.seen_by, 'name', w.name, 'people', w.people,
          'starts_on', w.starts_on, 'ends_on', w.ends_on, 'status', w.status, 'done_at', w.done_at, 'version', w.version,
          'waits_for', (select m.id from public.link_materials m where m.id = w.waits_for and public.nxq_link_sees(seat, 'material', m.company_id, m.seen_by, m.supplier_id)),
          'after_id', (select a.id from public.link_work a where a.id = w.after_id and public.nxq_link_sees(seat, 'work', a.company_id, a.seen_by)),
          'due_id', (select d.id from public.link_deadlines d where d.id = w.due_id and public.nxq_link_sees(seat, 'deadline', d.company_id, d.seen_by))) || public.nxq_link_my_note(seat.company_id, w.id)
        order by w.starts_on nulls last, w.created_at, w.id), '[]'::jsonb)
      from (select * from public.link_work x where x.job_id = target_job and public.nxq_link_sees(seat, 'work', x.company_id, x.seen_by) order by x.starts_on nulls last, x.created_at, x.id limit 1000) w),
    'deadlines', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'company', case when seat.side = 'viewer' then null else public.nxq_link_company_name(d.job_id, d.company_id) end, 'mine', d.company_id = seat.company_id, 'seen_by', d.seen_by, 'name', d.name,
          'due_on', d.due_on, 'done_on', d.done_on, 'first_due', case when seat.side in ('runner', 'partner') then d.first_due end, 'version', d.version,
          'after_id', (select a.id from public.link_deadlines a where a.id = d.after_id and public.nxq_link_sees(seat, 'deadline', a.company_id, a.seen_by))) || public.nxq_link_my_note(seat.company_id, d.id)
        order by d.due_on, d.created_at, d.id), '[]'::jsonb)
      from (select * from public.link_deadlines x where x.job_id = target_job and public.nxq_link_sees(seat, 'deadline', x.company_id, x.seen_by) order by x.due_on, x.created_at, x.id limit 1000) d),
    'late', public.nxq_link_late(seat), 'asks', public.nxq_link_asks(seat), 'fixes', public.nxq_link_fixes(seat));
end;
$$;
create or replace function public.nxq_link_company_name(target_job uuid, target_company uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select s.name from public.link_seats s where s.job_id = target_job and s.company_id = target_company), (select c.name from public.link_companies c where c.id = target_company));
$$;
-- One line of any kind, with what decides who sees it.
create or replace function public.nxq_link_line(line_kind text, line_id uuid)
returns table(company_id uuid, seen_by text, supplier_id uuid, finished boolean, name text) language sql stable security definer set search_path = public as $$
  select m.company_id, m.seen_by, m.supplier_id, m.status in ('on_site', 'used', 'returned'), m.name from public.link_materials m where line_kind = 'material' and m.id = line_id
  union all select w.company_id, w.seen_by, null, w.status = 'done', w.name from public.link_work w where line_kind = 'work' and w.id = line_id
  union all select d.company_id, d.seen_by, null, d.done_on is not null, d.name from public.link_deadlines d where line_kind = 'deadline' and d.id = line_id;
$$;
-- The late messages one seat may read. The names in it follow the same rule as the list of companies.
-- for_us: the line, or something that waits for it step by step, belongs to the company of this seat. Followed only along lines the seat sees, once for all messages of the job.
create or replace function public.nxq_link_late(seat public.link_seats)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.link_late_news x where x.job_id = seat.job_id) then return '[]'::jsonb; end if;
  return (with recursive news as materialized (
    select n.*, l.company_id as line_company from public.link_late_news n cross join lateral public.nxq_link_line(n.kind, n.item_id) l
    where n.job_id = seat.job_id and not l.finished and public.nxq_link_sees(seat, n.kind, l.company_id, l.seen_by, l.supplier_id)
  ), works as materialized (
    select w.id, w.company_id, w.waits_for, w.after_id, w.due_id from public.link_work w where seat.side = 'partner' and w.job_id = seat.job_id and w.status <> 'done' and public.nxq_link_sees(seat, 'work', w.company_id, w.seen_by)
  ), dates as materialized (
    select d.id, d.company_id, d.after_id from public.link_deadlines d where seat.side = 'partner' and d.job_id = seat.job_id and d.done_on is null and public.nxq_link_sees(seat, 'deadline', d.company_id, d.seen_by)
  ), steps as materialized ( -- from a line to the lines that wait for it
    select w.waits_for as before_id, w.id, w.company_id from works w where w.waits_for is not null
    union select m.id, w.id, w.company_id from public.link_materials m join works w on w.id = m.holds_up where m.job_id = seat.job_id
    union select w.after_id, w.id, w.company_id from works w where w.after_id is not null
    union select w.id, d.id, d.company_id from works w join dates d on d.id = w.due_id
    union select d.after_id, d.id, d.company_id from dates d where d.after_id is not null
  ), chain(root, id, company_id) as (
    select n.item_id, n.item_id, n.line_company from news n
    union select c.root, s.id, s.company_id from chain c join steps s on s.before_id = c.id
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'item_id', n.item_id, 'mine', n.company_id is not distinct from seat.company_id, 'was', n.was, 'day_open', n.day_open, 'why', n.why, 'said_at', n.said_at,
      'company', case when seat.side <> 'viewer' and (n.company_id = n.line_company or exists (select 1 from public.link_seats o where o.job_id = n.job_id and o.company_id = n.company_id and public.nxq_link_knows(seat, o))) then public.nxq_link_company_name(n.job_id, n.company_id) end,
      'for_us', seat.side in ('runner', 'supplier') or (seat.side = 'partner' and n.item_id in (select c.root from chain c where c.company_id = seat.company_id)), 'got', seat.company_id = any (n.got),
      'got_by', case when seat.side = 'viewer' then '[]'::jsonb else (select coalesce(jsonb_agg(o.name order by o.name), '[]'::jsonb) from public.link_seats o where o.job_id = n.job_id and o.status = 'active' and o.company_id = any (n.got) and (public.nxq_link_knows(seat, o) or o.company_id = n.line_company)) end
    ) order by n.said_at desc, n.item_id), '[]'::jsonb) from news n);
end;
$$;
-- Is a line later now than it was before the message? If not, the message has done its job.
create or replace function public.nxq_link_later(was jsonb, now_row jsonb)
returns boolean language sql stable set search_path = public as $$
  select coalesce(bool_or(case when e.value = 'null'::jsonb or now_row->e.key = 'null'::jsonb then false when e.key = 'arrives_at' then (now_row->>e.key)::timestamptz > (e.value #>> '{}')::timestamptz else (now_row->>e.key)::date > (e.value #>> '{}')::date end), false)
    or (bool_and(e.value = 'null'::jsonb) and bool_or(now_row->e.key <> 'null'::jsonb))
  from jsonb_each(was) e;
$$;
create or replace function public.nxq_link_late_days(line_kind text)
returns text[] language sql immutable set search_path = public as $$
  select case line_kind when 'material' then array['promised_for', 'arrives_at'] when 'work' then array['starts_on', 'ends_on'] else array['due_on'] end;
$$;
create or replace function public.nxq_link_my_note(my_company uuid, item uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('note', n.note, 'cost', n.cost) from public.link_notes n where n.company_id = my_company and n.item_id = item), '{}'::jsonb);
$$;
-- What came of one material, newest first. When and how much: whoever sees the line. What was wrong, and the talk about it: only the companies it is about and the one that runs the job.
create or replace function public.nxq_link_came(seat public.link_seats, m public.link_materials)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('came', jsonb_agg(jsonb_build_object('id', d.id, 'came_at', d.came_at, 'got', d.got, 'more_comes', d.more_comes, 'rest_on', d.rest_on)
      || case when seat.side = 'runner' or m.company_id = seat.company_id or m.supplier_id = seat.id then jsonb_build_object('company', public.nxq_link_company_name(d.job_id, d.company_id), 'mine', d.company_id is not distinct from seat.company_id, 'signed_name', d.signed_name, 'signed_at', d.signed_at, 'ticket', d.ticket, 'promised_on', d.promised_on, 'needed_on', d.needed_on,
        'short', d.short, 'damaged', d.damaged, 'wrong', d.wrong, 'words', d.words, 'answer', d.answer, 'answer_agrees', d.answer_agrees, 'answered_name', d.answered_name, 'answered_at', d.answered_at, 'settled_name', d.settled_name, 'settled_at', d.settled_at) else '{}'::jsonb end
    order by d.signed_at desc, d.id)) from public.link_deliveries d where d.material_id = m.id having count(*) > 0), '{}'::jsonb);
$$;
-- Two companies can talk when one of them may know the other: a partner and its own supplier, everybody and the company that runs the job.
create or replace function public.nxq_link_may_ask(seat public.link_seats, other public.link_seats)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(seat.id <> other.id and seat.job_id = other.job_id and seat.status = 'active' and other.status = 'active' and (public.nxq_link_knows(seat, other) or public.nxq_link_knows(other, seat)), false);
$$;
create or replace function public.nxq_link_asks(seat public.link_seats)
returns jsonb language sql stable security definer set search_path = public as $$
  with talk as materialized (select * from public.link_asks x where x.job_id = seat.job_id and (x.from_company = seat.company_id or x.to_company = seat.company_id or (x.shared and seat.side in ('runner', 'partner'))) order by x.asked_at desc, x.id limit 3000),
  names as materialized (select c.id, public.nxq_link_company_name(seat.job_id, c.id) as name from (select from_company as id from talk union select to_company from talk) c where c.id is not null) -- each name once, not once per line
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'number', a.number, 'mine', a.from_company is not distinct from seat.company_id, 'for_us', a.to_company is not distinct from seat.company_id,
      'from', f.name, 'to', t.name, 'shared', a.shared, 'title', a.title, 'words', a.words, 'answer_by', a.answer_by, 'cost', a.cost, 'days', a.days,
      'asked_name', a.asked_name, 'asked_at', a.asked_at, 'status', a.status, 'answer', a.answer, 'answered_name', a.answered_name, 'answered_at', a.answered_at,
      'about', case when a.about_id is not null then (select jsonb_build_object('kind', a.about_kind, 'id', a.about_id, 'name', l.name) from public.nxq_link_line(a.about_kind, a.about_id) l where public.nxq_link_sees(seat, a.about_kind, l.company_id, l.seen_by, l.supplier_id)) end)
    order by a.asked_at desc, a.id), '[]'::jsonb)
  from talk a left join names f on f.id = a.from_company left join names t on t.id = a.to_company;
$$;
-- The two companies it is between read it, and the one that runs the job, which has to hand everything over in the end. Nobody else, other partners included.
create or replace function public.nxq_link_sees_fix(seat public.link_seats, f public.link_fixes)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(f.job_id = seat.job_id and (f.from_company = seat.company_id or f.to_company = seat.company_id or (seat.side = 'runner' and not f.private)), false);
$$;
create or replace function public.nxq_link_fixes(seat public.link_seats)
returns jsonb language sql stable security definer set search_path = public as $$
  with seen as materialized (select * from public.link_fixes x where x.job_id = seat.job_id and public.nxq_link_sees_fix(seat, x) order by x.status in ('checked', 'back', 'dropped'), x.asked_at desc, x.id limit 3000),
  names as materialized (select c.id, public.nxq_link_company_name(seat.job_id, c.id) as name from (select from_company as id from seen union select to_company from seen) c where c.id is not null),
  handed as materialized (select x.passed_from, jsonb_agg(jsonb_build_object('id', x.id, 'to', n.name, 'status', x.status) order by x.asked_at, x.id) as list from seen x left join names n on n.id = x.to_company where x.passed_from is not null group by x.passed_from)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'number', x.number, 'mine', x.from_company is not distinct from seat.company_id, 'for_us', x.to_company is not distinct from seat.company_id, 'from', f.name, 'to', t.name, 'private', x.private,
      'title', x.title, 'place', x.place, 'words', x.words, 'due_on', x.due_on, 'urgent', x.urgent, 'asked_name', x.asked_name, 'asked_at', x.asked_at, 'status', x.status, 'talk', x.talk, 'version', x.version,
      'about', case when x.about_id is not null then (select jsonb_build_object('kind', x.about_kind, 'id', x.about_id, 'name', l.name) from public.nxq_link_line(x.about_kind, x.about_id) l where public.nxq_link_sees(seat, x.about_kind, l.company_id, l.seen_by, l.supplier_id)) end)
      || case when h.list is not null and (x.to_company = seat.company_id or seat.side = 'runner') then jsonb_build_object('passed_on', h.list) else '{}'::jsonb end
      || case when x.passed_from is not null and (x.from_company = seat.company_id or seat.side = 'runner') then jsonb_build_object('passed_from', x.passed_from) else '{}'::jsonb end
    order by x.status in ('checked', 'back', 'dropped'), x.asked_at desc, x.id), '[]'::jsonb)
  from seen x left join names f on f.id = x.from_company left join names t on t.id = x.to_company left join handed h on h.passed_from = x.id;
$$;
create or replace function public.nxq_link_show_material(seat public.link_seats, m public.link_materials)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'company', public.nxq_link_company_name(m.job_id, m.company_id), 'mine', m.company_id = seat.company_id, 'bring', m.supplier_id is not distinct from seat.id, 'name', m.name, 'amount', m.amount, 'needed_by', m.needed_by,
      'promised_for', m.promised_for, 'status', m.status, 'left_from', m.left_from, 'left_at', m.left_at, 'miles', m.miles, 'arrives_at', m.arrives_at, 'arrives_guess', m.arrives_guess, 'spot', m.spot, 'version', m.version)
    || case when seat.side = 'supplier' then '{}'::jsonb else jsonb_build_object('seen_by', m.seen_by,
      'supplier_id', case when seat.side = 'runner' or m.company_id = seat.company_id or m.supplier_id = seat.id then m.supplier_id end,
      'first_promised', case when seat.side = 'runner' or m.company_id = seat.company_id then m.first_promised end,
      'holds_up', (select w.id from public.link_work w where w.id = m.holds_up and public.nxq_link_sees(seat, 'work', w.company_id, w.seen_by))) end
    || public.nxq_link_my_note(seat.company_id, m.id) || public.nxq_link_came(seat, m);
$$;

-- The day as first planned. Changing it is still planning before the job starts, for one day after it was typed, and when the line is opened to more companies (they never learn what it was before). After that it stands, and the numbers count from it.
-- "Running late" is never planning: link_say_late puts the first day back.
create or replace function public.nxq_link_first(target_job uuid, first_day date, set_at timestamptz, new_day date, anew boolean, out day date, out set_at_now timestamptz)
language sql stable security definer set search_path = public as $$
  select case when p.planning then new_day else first_day end, case when p.planning then case when new_day is null then null when anew or set_at is null then now() else set_at end else set_at end
  from (select anew or first_day is null or set_at > now() - interval '1 day' or exists (select 1 from public.link_jobs j where j.id = target_job and (j.status = 'planned' or j.starts_on > current_date)) as planning) p;
$$;

-- ---- Saving a line: materials, work and deadlines ----
-- target_item empty = a new line. details holds only what changed, plus the version that was on the screen.
create or replace function public.link_save(kind text, target_job uuid, target_item uuid, details jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  seat public.link_seats%rowtype := public.nxq_link_seat(target_job); k text := link_save.kind; given jsonb; keys text[]; old_row jsonb; new_row jsonb; item uuid := coalesce(target_item, gen_random_uuid());
  om public.link_materials%rowtype; ow public.link_work%rowtype; od public.link_deadlines%rowtype; owner uuid; old_seen text; now_seen text; ref uuid; bringer boolean := false; moved integer; thing public.link_materials%rowtype; order_of text[] := array['own', 'runner', 'job']; wider boolean;
begin
  if k is null or k not in ('material', 'work', 'deadline') then raise exception 'This is not something to save here.'; end if;
  if seat.side = 'viewer' or (seat.side = 'supplier' and (k <> 'material' or target_item is null)) then raise insufficient_privilege using message = 'Your company can only look at this.', hint = 'link_not_allowed'; end if;
  perform public.nxq_link_open_job(target_job); -- one change at a time per job
  if target_item is not null then
    if k = 'material' then select * into om from public.link_materials x where x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, k, x.company_id, x.seen_by, x.supplier_id); owner := om.company_id; old_seen := om.seen_by; old_row := to_jsonb(om);
    elsif k = 'work' then select * into ow from public.link_work x where x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, k, x.company_id, x.seen_by); owner := ow.company_id; old_seen := ow.seen_by; old_row := to_jsonb(ow);
    else select * into od from public.link_deadlines x where x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, k, x.company_id, x.seen_by); owner := od.company_id; old_seen := od.seen_by; old_row := to_jsonb(od); end if;
    if owner is null then raise no_data_found using message = 'This was not found. Maybe somebody removed it.', hint = 'link_not_found'; end if;
    if details ? 'version' and details->>'version' is distinct from old_row->>'version' then raise exception using message = 'Somebody changed this a moment ago. Look at it again first.', hint = 'link_changed'; end if;
    bringer := k = 'material' and om.supplier_id is not distinct from seat.id and owner <> seat.company_id and seat.side <> 'runner';
    if not (seat.side = 'runner' or owner = seat.company_id or bringer) then raise insufficient_privilege using message = 'Only the company it belongs to can change this.', hint = 'link_not_allowed'; end if;
  else
    owner := seat.company_id; old_seen := 'own';
    if (select count(*) from public.link_materials where job_id = target_job and k = 'material') >= 3000 or (select count(*) from public.link_work where job_id = target_job and k = 'work') >= 1000 or (select count(*) from public.link_deadlines where job_id = target_job and k = 'deadline') >= 1000 then raise exception 'This list is full. Talk to us first.'; end if;
  end if;

  keys := case when bringer then array['promised_for', 'status', 'left_from', 'left_at', 'miles', 'arrives_at', 'arrives_guess']
    when k = 'material' then array['name', 'amount', 'supplier_id', 'needed_by', 'promised_for', 'status', 'left_from', 'left_at', 'miles', 'arrives_at', 'arrives_guess', 'spot', 'holds_up']
    when k = 'work' then array['name', 'people', 'starts_on', 'ends_on', 'status', 'waits_for', 'after_id', 'due_id'] else array['name', 'due_on', 'done_on', 'after_id'] end;
  if owner = seat.company_id then keys := keys || 'seen_by'::text; end if; -- who may see it is decided by the company it belongs to, nobody else
  given := public.nxq_link_given(details, keys);
  -- What was signed for belongs to those who signed: the line keeps who brought it, and nobody who sees it loses sight of it.
  if k = 'material' and target_item is not null and exists (select 1 from public.link_deliveries d where d.material_id = target_item) then
    if given ? 'supplier_id' and given->>'supplier_id' is distinct from om.supplier_id::text then raise exception 'Something was already signed for here. Add a new line for what another company brings.'; end if;
    if array_position(order_of, given->>'seen_by') < array_position(order_of, om.seen_by) then raise exception 'Something was already signed for here, so it stays open to those who see it now.'; end if;
  end if;
  -- That something arrived is said by the people on the site, not by the one who sent it.
  if bringer and given->>'status' is not null and given->>'status' not in ('ordered', 'making', 'on_the_way') then raise insufficient_privilege using message = 'The company on the site says when it has arrived.', hint = 'link_not_allowed'; end if;

  begin
    -- A line can only point to something on the same job that this company can see itself.
    if given->>'supplier_id' is not null then ref := (given->>'supplier_id')::uuid; if not exists (select 1 from public.link_seats s where s.id = ref and s.job_id = target_job and s.status <> 'left' and s.side <> 'viewer' and public.nxq_link_knows(seat, s)) then raise exception using errcode = 'P0001', message = 'This company is not on the job.'; end if; end if;
    if given->>'holds_up' is not null then ref := (given->>'holds_up')::uuid; if not exists (select 1 from public.link_work w where w.id = ref and w.job_id = target_job and public.nxq_link_sees(seat, 'work', w.company_id, w.seen_by)) then raise exception using errcode = 'P0001', message = 'This work is not on the job.'; end if; end if;
    if given->>'waits_for' is not null then ref := (given->>'waits_for')::uuid; if not exists (select 1 from public.link_materials m where m.id = ref and m.job_id = target_job and public.nxq_link_sees(seat, 'material', m.company_id, m.seen_by, m.supplier_id)) then raise exception using errcode = 'P0001', message = 'This material is not on the job.'; end if; end if;
    if given->>'due_id' is not null then ref := (given->>'due_id')::uuid; if not exists (select 1 from public.link_deadlines d where d.id = ref and d.job_id = target_job and public.nxq_link_sees(seat, 'deadline', d.company_id, d.seen_by)) then raise exception using errcode = 'P0001', message = 'This date is not on the job.'; end if; end if;
    if k = 'work' and given->>'after_id' is not null then
      ref := (given->>'after_id')::uuid;
      if not exists (select 1 from public.link_work w where w.id = ref and w.job_id = target_job and public.nxq_link_sees(seat, 'work', w.company_id, w.seen_by)) then raise exception using errcode = 'P0001', message = 'This work is not on the job.'; end if;
      if exists (with recursive back as (select w.id, w.after_id, 1 as step from public.link_work w where w.id = ref union all select w.id, w.after_id, b.step + 1 from public.link_work w join back b on w.id = b.after_id where b.step < 1000) select 1 from back where id = item) then raise exception using errcode = 'P0001', message = 'These two would wait for each other.'; end if;
    end if;
    if k = 'deadline' and given->>'after_id' is not null then
      ref := (given->>'after_id')::uuid;
      if not exists (select 1 from public.link_deadlines d where d.id = ref and d.job_id = target_job and public.nxq_link_sees(seat, 'deadline', d.company_id, d.seen_by)) then raise exception using errcode = 'P0001', message = 'This date is not on the job.'; end if;
      if exists (with recursive back as (select d.id, d.after_id, 1 as step from public.link_deadlines d where d.id = ref union all select d.id, d.after_id, b.step + 1 from public.link_deadlines d join back b on d.id = b.after_id where b.step < 1000) select 1 from back where id = item) then raise exception using errcode = 'P0001', message = 'These two dates would wait for each other.'; end if;
    end if;

    if k = 'material' then
      if target_item is null then om.id := item; om.job_id := target_job; om.company_id := owner; om.seen_by := 'job'; om.status := 'needed'; om.arrives_guess := false; om.version := 0; om.created_at := now(); end if;
      om := jsonb_populate_record(om, given); om.version := om.version + 1; om.updated_at := now(); now_seen := om.seen_by; wider := array_position(order_of, now_seen) > array_position(order_of, old_seen);
      if wider or om.promised_for is distinct from (old_row->>'promised_for')::date then select f.day, f.set_at_now into om.first_promised, om.first_set_at from public.nxq_link_first(target_job, om.first_promised, om.first_set_at, om.promised_for, wider) f; end if;
      new_row := to_jsonb(om);
      if target_item is null then insert into public.link_materials select om.*;
      else update public.link_materials x set (name, amount, supplier_id, needed_by, promised_for, status, left_from, left_at, miles, arrives_at, arrives_guess, spot, holds_up, seen_by, first_promised, first_set_at, version, updated_at)
        = (om.name, om.amount, om.supplier_id, om.needed_by, om.promised_for, om.status, om.left_from, om.left_at, om.miles, om.arrives_at, om.arrives_guess, om.spot, om.holds_up, om.seen_by, om.first_promised, om.first_set_at, om.version, om.updated_at) where x.id = item; end if;
    elsif k = 'work' then
      if target_item is null then ow.id := item; ow.job_id := target_job; ow.company_id := owner; ow.seen_by := 'job'; ow.status := 'planned'; ow.version := 0; ow.created_at := now(); end if;
      ow := jsonb_populate_record(ow, given); ow.version := ow.version + 1; ow.updated_at := now(); ow.done_at := case when ow.status = 'done' then coalesce(ow.done_at, now()) end; new_row := to_jsonb(ow); now_seen := ow.seen_by;
      if target_item is null then insert into public.link_work select ow.*;
      else
        update public.link_work x set (name, people, starts_on, ends_on, status, waits_for, after_id, due_id, seen_by, done_at, version, updated_at) = (ow.name, ow.people, ow.starts_on, ow.ends_on, ow.status, ow.waits_for, ow.after_id, ow.due_id, ow.seen_by, ow.done_at, ow.version, ow.updated_at) where x.id = item;
        -- What this crew waits for is needed later (or sooner) by the same days, or everybody would read that it comes too late for a day that is gone. Only the company's own lines, and not when another crew still needs it before that.
        moved := ow.starts_on - (old_row->>'starts_on')::date;
        if moved <> 0 then
          for thing in select * from public.link_materials m where m.job_id = target_job and m.company_id = owner and m.needed_by is not null and m.status not in ('on_site', 'used', 'returned') and ((m.id = ow.waits_for and m.id = (old_row->>'waits_for')::uuid) or m.holds_up = item)
            and not (moved > 0 and exists (select 1 from public.link_work o where o.job_id = target_job and o.id <> item and o.status <> 'done' and (o.waits_for = m.id or o.id = m.holds_up) and (o.starts_on is null or o.starts_on < ow.starts_on))) loop
            update public.link_materials x set needed_by = thing.needed_by + moved, version = x.version + 1, updated_at = now() where x.id = thing.id;
            perform public.nxq_link_log(seat, owner, thing.seen_by, 'material', thing.id, 'changed', thing.name, jsonb_build_array(jsonb_build_object('field', 'needed_by', 'from', thing.needed_by, 'to', thing.needed_by + moved)));
          end loop;
        end if;
      end if;
    else
      if target_item is null then od.id := item; od.job_id := target_job; od.company_id := owner; od.seen_by := 'job'; od.version := 0; od.created_at := now(); end if;
      od := jsonb_populate_record(od, given); od.version := od.version + 1; od.updated_at := now(); now_seen := od.seen_by; wider := array_position(order_of, now_seen) > array_position(order_of, old_seen);
      if wider or od.due_on is distinct from (old_row->>'due_on')::date then select f.day, f.set_at_now into od.first_due, od.first_set_at from public.nxq_link_first(target_job, od.first_due, od.first_set_at, od.due_on, wider) f; end if;
      new_row := to_jsonb(od);
      if target_item is null then insert into public.link_deadlines select od.*;
      else update public.link_deadlines x set (name, due_on, done_on, after_id, seen_by, first_due, first_set_at, version, updated_at) = (od.name, od.due_on, od.done_on, od.after_id, od.seen_by, od.first_due, od.first_set_at, od.version, od.updated_at) where x.id = item; end if;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range or string_data_right_truncation then
    raise exception 'Please check the name, the dates and the numbers.';
  end;

  -- Shown to fewer people from now on: its past goes with it. Shown to more: what was written while it was private stays private.
  if target_item is not null and array_position(order_of, now_seen) < array_position(order_of, old_seen) then
    update public.link_events e set seen_by = now_seen where e.item_id = item and array_position(order_of, e.seen_by) > array_position(order_of, now_seen);
  end if;
  -- A late message goes when the line is finished or no longer later than before. It also goes when new people get to see the line: it was not written for them.
  if target_item is not null then
    delete from public.link_late_news n where n.item_id = item and ((select l.finished from public.nxq_link_line(k, item) l) or array_position(order_of, now_seen) > array_position(order_of, old_seen)
      or (k = 'material' and new_row->'supplier_id' is distinct from old_row->'supplier_id') or (not public.nxq_link_later(n.was, new_row) and (not n.day_open or given ?| public.nxq_link_late_days(k))));
    update public.link_late_news n set day_open = false where n.item_id = item and n.day_open and given ?| public.nxq_link_late_days(k);
  end if;
  if target_item is null then perform public.nxq_link_log(seat, owner, now_seen, k, item, 'added', new_row->>'name');
  elsif array_position(order_of, now_seen) > array_position(order_of, old_seen) then perform public.nxq_link_log(seat, owner, now_seen, k, item, 'added', new_row->>'name'); -- new for the others, without what it was before
  elsif public.nxq_link_diff(old_row, new_row, given) <> '[]'::jsonb then perform public.nxq_link_log(seat, owner, now_seen, k, item, 'changed', new_row->>'name', public.nxq_link_diff(old_row, new_row, given)); end if;
  return item;
end;
$$;
create or replace function public.link_remove(kind text, target_job uuid, target_item uuid)
returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); k text := link_remove.kind; it record;
begin
  perform public.nxq_link_open_job(target_job);
  select * into it from (
    select x.id, x.company_id, x.seen_by, x.name from public.link_materials x where k = 'material' and x.id = target_item and x.job_id = target_job
    union all select x.id, x.company_id, x.seen_by, x.name from public.link_work x where k = 'work' and x.id = target_item and x.job_id = target_job
    union all select x.id, x.company_id, x.seen_by, x.name from public.link_deadlines x where k = 'deadline' and x.id = target_item and x.job_id = target_job) i
  where public.nxq_link_sees(seat, k, i.company_id, i.seen_by);
  if it.id is null then raise no_data_found using message = 'This was not found. Maybe somebody removed it.', hint = 'link_not_found'; end if;
  if seat.side <> 'runner' and it.company_id <> seat.company_id then raise insufficient_privilege using message = 'Only the company it belongs to can change this.', hint = 'link_not_allowed'; end if;
  if k = 'material' and exists (select 1 from public.link_deliveries d where d.material_id = it.id) then raise exception 'Something was signed for here, so it stays. Mark it as used or sent back.'; end if;
  if k = 'material' then delete from public.link_materials x where x.id = it.id; elsif k = 'work' then delete from public.link_work x where x.id = it.id; else delete from public.link_deadlines x where x.id = it.id; end if;
  delete from public.link_notes n where n.item_id = it.id;
  delete from public.link_late_news n where n.item_id = it.id;
  perform public.nxq_link_log(seat, it.company_id, it.seen_by, k, it.id, 'removed', it.name);
  return true;
end;
$$;
-- "Running late": moves the days of a line and tells everybody who can see it, with a reason. Without a new day the old one stays and the message says that the new one is not known yet.
create or replace function public.link_say_late(kind text, target_job uuid, target_item uuid, details jsonb, why text default null)
returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); k text := link_say_late.kind; words text := nullif(btrim(link_say_late.why), ''); days text[]; line record; before_row jsonb; after_row jsonb; first_was jsonb; is_open boolean; last_event bigint; said jsonb;
begin
  if k is null or k not in ('material', 'work', 'deadline') then raise exception 'This is not something to save here.'; end if;
  days := public.nxq_link_late_days(k);
  perform public.nxq_link_given(details, days || array['arrives_guess']);
  is_open := not (jsonb_strip_nulls(details) ?| days);
  if length(words) > 300 or words ~ '[<>]' then raise exception 'The reason can have 300 characters, without < or >.'; end if;
  perform public.nxq_link_open_job(target_job);
  select * into line from public.nxq_link_line(k, target_item);
  if line.finished then raise exception 'This is done already, so it cannot be late.'; end if;
  select case k when 'material' then (select to_jsonb(m) from public.link_materials m where m.id = target_item) when 'work' then (select to_jsonb(w) from public.link_work w where w.id = target_item) else (select to_jsonb(d) from public.link_deadlines d where d.id = target_item) end into before_row;
  select n.was into first_was from public.link_late_news n where n.item_id = target_item;
  select coalesce(max(e.id), 0) into last_event from public.link_events e where e.job_id = target_job;
  -- Everything about who may do this is asked there, once for all ways to change a line.
  perform public.link_save(k, target_job, target_item, case when is_open then details - days - 'arrives_guess' else details end);
  select case k when 'material' then (select to_jsonb(m) from public.link_materials m where m.id = target_item) when 'work' then (select to_jsonb(w) from public.link_work w where w.id = target_item) else (select to_jsonb(d) from public.link_deadlines d where d.id = target_item) end into after_row;
  if not is_open and not public.nxq_link_later((select jsonb_object_agg(d, before_row->d) from unnest(days) d), after_row) then raise exception 'This is not later than before. Use "Change" for an earlier day.'; end if;
  if k = 'material' then update public.link_materials m set first_promised = (before_row->>'first_promised')::date, first_set_at = (before_row->>'first_set_at')::timestamptz where m.id = target_item and before_row->>'first_promised' is not null;
  elsif k = 'deadline' then update public.link_deadlines d set first_due = (before_row->>'first_due')::date, first_set_at = (before_row->>'first_set_at')::timestamptz where d.id = target_item and before_row->>'first_due' is not null; end if;
  insert into public.link_late_news(item_id, job_id, kind, company_id, was, day_open, why) values (target_item, target_job, k, seat.company_id, coalesce(first_was, (select jsonb_object_agg(d, before_row->d) from unnest(days) d)), is_open, words)
    on conflict (item_id) do update set company_id = excluded.company_id, was = excluded.was, day_open = excluded.day_open, why = excluded.why, got = '{}', said_at = clock_timestamp();
  said := case when words is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('field', 'why', 'to', words)) end || case when is_open then '[{"field": "day_open", "to": true}]'::jsonb else '[]'::jsonb end;
  update public.link_events e set what = 'late', changes = e.changes || said where e.job_id = target_job and e.item_id = target_item and e.id > last_event;
  if not found then perform public.nxq_link_log(seat, line.company_id, line.seen_by, k, target_item, 'late', after_row->>'name', said); end if;
  return true;
end;
$$;
-- "Got it": a company says that it knows. said_at is the message that was on the screen, so nobody confirms a newer one they have not read.
create or replace function public.link_got_it(target_job uuid, target_item uuid, said_at timestamptz)
returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); n public.link_late_news%rowtype;
begin
  if seat.side = 'viewer' then raise insufficient_privilege using message = 'Your company can only look at this.', hint = 'link_not_allowed'; end if;
  select x.* into n from public.link_late_news x cross join lateral public.nxq_link_line(x.kind, x.item_id) l where x.item_id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, x.kind, l.company_id, l.seen_by, l.supplier_id) for update of x;
  if n.item_id is null then raise no_data_found using message = 'This message is gone. It may be on time again, or here already.', hint = 'link_not_found'; end if;
  if n.said_at is distinct from link_got_it.said_at then raise exception using message = 'There is newer news about this. Look at it first.', hint = 'link_changed'; end if;
  if n.company_id is distinct from seat.company_id and not seat.company_id = any (n.got) then update public.link_late_news x set got = x.got || seat.company_id where x.item_id = target_item; end if;
  return true;
end;
$$;
-- A company's own note and cost at a line it can see. Never shown to anybody else, never in the record.
create or replace function public.link_save_note(kind text, target_job uuid, target_item uuid, my_note text, my_cost numeric default null)
returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); k text := link_save_note.kind; words text := nullif(btrim(my_note), '');
begin
  if not exists (
    select 1 from public.link_materials x where k = 'material' and x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, k, x.company_id, x.seen_by, x.supplier_id)
    union all select 1 from public.link_work x where k = 'work' and x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, k, x.company_id, x.seen_by)
    union all select 1 from public.link_deadlines x where k = 'deadline' and x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, k, x.company_id, x.seen_by)) then
    raise no_data_found using message = 'This was not found. Maybe somebody removed it.', hint = 'link_not_found'; end if;
  if words is null and my_cost is null then delete from public.link_notes n where n.company_id = seat.company_id and n.item_id = target_item; return true; end if;
  begin
    insert into public.link_notes(company_id, job_id, item_id, note, cost) values (seat.company_id, target_job, target_item, words, my_cost)
      on conflict (company_id, item_id) do update set note = excluded.note, cost = excluded.cost, updated_at = now();
  exception when check_violation or numeric_value_out_of_range then raise exception 'A note can have 2,000 characters, and the cost has to be a normal amount.'; end;
  return true;
end;
$$;

-- ---- Signing for what came ----
-- details: got, came_at, ticket, spot, more_comes, rest_on, short, damaged, wrong, words, and the version that was on the screen, so two people never sign for the same truck.
create or replace function public.link_sign(target_job uuid, target_item uuid, details jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); m public.link_materials%rowtype; before_row jsonb; given jsonb; d public.link_deliveries%rowtype; place text;
begin
  perform public.nxq_link_open_job(target_job);
  select * into m from public.link_materials x where x.id = target_item and x.job_id = target_job and public.nxq_link_sees(seat, 'material', x.company_id, x.seen_by, x.supplier_id);
  if m.id is null then raise no_data_found using message = 'This was not found. Maybe somebody removed it.', hint = 'link_not_found'; end if;
  if seat.side <> 'runner' and m.company_id <> seat.company_id then raise insufficient_privilege using message = 'The company on the site says when it has arrived.', hint = 'link_not_allowed'; end if;
  given := public.nxq_link_given(details, array['got', 'came_at', 'ticket', 'spot', 'more_comes', 'rest_on', 'short', 'damaged', 'wrong', 'words']);
  if details->>'version' is distinct from m.version::text then raise exception using message = 'Somebody changed this a moment ago. Look at it again first.', hint = 'link_changed'; end if;
  if m.status in ('used', 'returned') or (m.status = 'on_site' and exists (select 1 from public.link_deliveries x where x.material_id = m.id)) then raise exception 'This was signed for already.'; end if;
  if (select count(*) from public.link_deliveries x where x.material_id = m.id) >= 200 then raise exception 'This list is full. Talk to us first.'; end if;
  before_row := to_jsonb(m); place := coalesce(given->>'spot', m.spot);
  begin
    d := jsonb_populate_record(null::public.link_deliveries, given - 'spot');
    d.id := gen_random_uuid(); d.material_id := m.id; d.job_id := target_job; d.company_id := seat.company_id; d.signed_at := clock_timestamp(); d.signed_name := (select p.name from public.link_people p where p.user_id = auth.uid());
    d.brought_by := (select s.company_id from public.link_seats s where s.id = m.supplier_id); d.came_at := coalesce(d.came_at, now());
    d.more_comes := coalesce(d.more_comes, false); d.short := coalesce(d.short, false); d.damaged := coalesce(d.damaged, false); d.wrong := coalesce(d.wrong, false);
    d.was := (select jsonb_object_agg(k, before_row->k) from unnest(array['status', 'promised_for', 'first_promised', 'first_set_at', 'left_from', 'left_at', 'miles', 'arrives_at', 'arrives_guess', 'spot']) k);
    d.promised_on := m.first_promised; d.needed_on := m.needed_by;
    if d.came_at > now() + interval '1 hour' then raise exception using errcode = 'P0001', message = 'This time is still to come. Sign when it is here.'; end if;
    if (d.short or d.damaged or d.wrong) and nullif(btrim(d.words), '') is null then raise exception using errcode = 'P0001', message = 'Say in a few words what is wrong.'; end if;
    if d.rest_on < d.came_at::date - 1 then raise exception using errcode = 'P0001', message = 'The rest cannot come before this delivery.'; end if;
    insert into public.link_deliveries select d.*;
    -- With more to come the line is open again, waiting for the rest.
    if d.more_comes then update public.link_materials x set status = 'ordered', promised_for = d.rest_on, first_promised = d.rest_on, first_set_at = case when d.rest_on is not null then now() end, left_from = null, left_at = null, miles = null, arrives_at = null, arrives_guess = false, spot = place, version = x.version + 1, updated_at = now() where x.id = m.id;
    else update public.link_materials x set status = 'on_site', spot = place, version = x.version + 1, updated_at = now() where x.id = m.id; end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or string_data_right_truncation then raise exception 'Please check what you typed, without < or >.'; end;
  delete from public.link_late_news n where n.item_id = m.id;
  -- What was wrong is not in the record: more companies read that.
  perform public.nxq_link_log(seat, m.company_id, m.seen_by, 'material', m.id, 'came', m.name, jsonb_strip_nulls(jsonb_build_array(jsonb_build_object('field', 'got', 'to', d.got), jsonb_build_object('field', 'more_comes', 'to', d.more_comes), jsonb_build_object('field', 'rest_on', 'to', d.rest_on))));
  return d.id;
end;
$$;
-- One delivery with its line, for those who may talk about it. needed: 'took' signed or owns the line or runs the job, 'brought' is the company that brought it.
create or replace function public.nxq_link_delivery(seat public.link_seats, target_delivery uuid, needed text)
returns public.link_deliveries language plpgsql stable security definer set search_path = public as $$
declare d public.link_deliveries%rowtype; m public.link_materials%rowtype;
begin
  select * into d from public.link_deliveries x where x.id = target_delivery and x.job_id = seat.job_id;
  select * into m from public.link_materials x where x.id = d.material_id and public.nxq_link_sees(seat, 'material', x.company_id, x.seen_by, x.supplier_id);
  if m.id is null then raise no_data_found using message = 'This was not found. Maybe somebody took it back.', hint = 'link_not_found'; end if;
  if not (case needed when 'took' then seat.side = 'runner' or m.company_id = seat.company_id else m.supplier_id is not distinct from seat.id end) then raise insufficient_privilege using message = 'This is not for your company to say.', hint = 'link_not_allowed'; end if;
  return d;
end;
$$;
-- A mistake: only the company that signed, only the newest one, and only before anybody answered.
create or replace function public.link_unsign(target_job uuid, target_delivery uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); d public.link_deliveries%rowtype; m public.link_materials%rowtype; o public.link_materials%rowtype;
begin
  perform public.nxq_link_open_job(target_job);
  d := public.nxq_link_delivery(seat, target_delivery, 'took');
  if d.company_id is distinct from seat.company_id then raise insufficient_privilege using message = 'Only the company that signed can take it back.', hint = 'link_not_allowed'; end if;
  if d.answered_at is not null or d.settled_at is not null or exists (select 1 from public.link_deliveries x where x.material_id = d.material_id and (x.signed_at, x.id) > (d.signed_at, d.id)) then raise exception 'This can no longer be taken back, because more has happened since.'; end if;
  select * into m from public.link_materials where id = d.material_id;
  delete from public.link_deliveries where id = d.id;
  if m.status = (case when d.more_comes then 'ordered' else 'on_site' end) then
    o := jsonb_populate_record(m, d.was);
    update public.link_materials x set status = o.status, promised_for = o.promised_for, first_promised = o.first_promised, first_set_at = o.first_set_at, left_from = o.left_from, left_at = o.left_at, miles = o.miles, arrives_at = o.arrives_at, arrives_guess = o.arrives_guess, spot = o.spot where x.id = m.id;
  end if;
  update public.link_materials x set version = x.version + 1, updated_at = now() where x.id = m.id;
  perform public.nxq_link_log(seat, m.company_id, m.seen_by, 'material', m.id, 'unsigned', m.name);
  return true;
end;
$$;
-- What the company that brought it says to a problem.
create or replace function public.link_answer_delivery(target_job uuid, target_delivery uuid, agrees boolean, words text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); d public.link_deliveries%rowtype; said text := nullif(btrim(link_answer_delivery.words), '');
begin
  perform 1 from public.link_jobs where id = target_job for update;
  d := public.nxq_link_delivery(seat, target_delivery, 'brought');
  if not (d.short or d.damaged or d.wrong) then raise exception 'Nobody said that something was wrong.'; end if;
  if d.settled_at is not null then raise exception 'This is settled already.'; end if;
  if agrees is null or (not agrees and said is null) then raise exception 'Say how you see it.'; end if;
  if length(said) > 1000 then raise exception 'This is too long. 1,000 characters are the most.'; end if;
  update public.link_deliveries x set answer = said, answer_agrees = agrees, answered_name = (select p.name from public.link_people p where p.user_id = auth.uid()), answered_at = now() where x.id = d.id;
  return true;
end;
$$;
-- The problem is out of the world. Said by the side that took the delivery, never by the one that brought it.
create or replace function public.link_settle_delivery(target_job uuid, target_delivery uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); d public.link_deliveries%rowtype;
begin
  perform 1 from public.link_jobs where id = target_job for update;
  d := public.nxq_link_delivery(seat, target_delivery, 'took');
  if not (d.short or d.damaged or d.wrong) then raise exception 'Nobody said that something was wrong.'; end if;
  update public.link_deliveries x set settled_name = (select p.name from public.link_people p where p.user_id = auth.uid()), settled_at = now() where x.id = d.id and x.settled_at is null;
  return true;
end;
$$;

-- ---- Questions and changes ----
-- details: title, words, answer_by, about_kind, about_id; for a question also shared; for a change also cost and days. A change is about money, so a lead sends it.
create or replace function public.link_ask(target_job uuid, kind text, to_seat uuid, details jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare k text := link_ask.kind; seat public.link_seats%rowtype := public.nxq_link_seat(target_job, link_ask.kind = 'change'); other public.link_seats%rowtype; given jsonb; a public.link_asks%rowtype;
begin
  if k is null or k not in ('question', 'change') then raise exception 'This is not something to ask here.'; end if;
  perform 1 from public.link_jobs where id = target_job for update;
  select * into other from public.link_seats s where s.id = to_seat and s.job_id = target_job;
  if other.id is null or not public.nxq_link_may_ask(seat, other) then raise no_data_found using message = 'This company is not on the job, or has not joined yet.', hint = 'link_not_found'; end if;
  given := public.nxq_link_given(details, case k when 'question' then array['title', 'words', 'answer_by', 'about_kind', 'about_id', 'shared'] else array['title', 'words', 'answer_by', 'about_kind', 'about_id', 'cost', 'days'] end);
  if (select count(*) from public.link_asks x where x.job_id = target_job and seat.company_id in (x.from_company, x.to_company)) >= 2000 then raise exception 'This list is full. Talk to us first.'; end if;
  begin
    a := jsonb_populate_record(null::public.link_asks, given);
    a.id := gen_random_uuid(); a.job_id := target_job; a.kind := k; a.from_company := seat.company_id; a.to_company := other.company_id; a.shared := coalesce(a.shared, false); a.status := 'open'; a.asked_at := clock_timestamp();
    a.asked_name := (select p.name from public.link_people p where p.user_id = auth.uid());
    a.number := 1 + coalesce((select max(x.number) from public.link_asks x where x.job_id = target_job and x.kind = k and ((x.from_company = a.from_company and x.to_company = a.to_company) or (x.from_company = a.to_company and x.to_company = a.from_company))), 0);
    -- Opened to the job only between companies that all partners know.
    if a.shared and not (seat.side in ('runner', 'partner') and other.side in ('runner', 'partner')) then raise exception using errcode = 'P0001', message = 'A question to this company stays between you two.'; end if;
    if a.about_id is not null and not exists (select 1 from public.nxq_link_line(a.about_kind, a.about_id) l where public.nxq_link_sees(seat, a.about_kind, l.company_id, l.seen_by, l.supplier_id) and public.nxq_link_on_job(a.about_kind, a.about_id, target_job)) then raise exception using errcode = 'P0001', message = 'This line is not on the job.'; end if;
    if a.about_id is not null and not exists (select 1 from public.nxq_link_line(a.about_kind, a.about_id) l where public.nxq_link_sees(other, a.about_kind, l.company_id, l.seen_by, l.supplier_id)) then raise exception using errcode = 'P0001', message = 'The other company does not see this line. Ask without it.'; end if;
    if k = 'change' and a.cost is null and a.days is null and a.words is null then raise exception using errcode = 'P0001', message = 'Say what changes: in words, in money or in days.'; end if;
    insert into public.link_asks select a.*;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range or string_data_right_truncation then raise exception 'Please check the headline, the day and the numbers.'; end;
  return a.id;
end;
$$;
create or replace function public.nxq_link_on_job(line_kind text, line_id uuid, target_job uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.link_materials x where line_kind = 'material' and x.id = line_id and x.job_id = target_job) or exists (select 1 from public.link_work x where line_kind = 'work' and x.id = line_id and x.job_id = target_job)
    or exists (select 1 from public.link_deadlines x where line_kind = 'deadline' and x.id = line_id and x.job_id = target_job);
$$;
-- says: 'answered' to a question, 'yes' or 'no' to a change (a lead), 'back' by the company that asked. Once said it stands: another change undoes a change.
create or replace function public.link_answer(target_job uuid, target_ask uuid, says text, words text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); a public.link_asks%rowtype; said text := nullif(btrim(link_answer.words), '');
begin
  perform 1 from public.link_jobs where id = target_job for update;
  select * into a from public.link_asks x where x.id = target_ask and x.job_id = target_job and (seat.company_id in (x.from_company, x.to_company) or (x.shared and seat.side in ('runner', 'partner')));
  if a.id is null then raise no_data_found using message = 'This was not found.', hint = 'link_not_found'; end if;
  if says is null or says <> all (case a.kind when 'question' then array['answered', 'back'] else array['yes', 'no', 'back'] end) then raise exception 'Choose an answer.'; end if;
  if seat.company_id is distinct from (case when says = 'back' then a.from_company else a.to_company end) then raise insufficient_privilege using message = 'This is not for your company to say.', hint = 'link_not_allowed'; end if;
  if a.kind = 'change' then perform public.nxq_link_seat(target_job, true); end if;
  if a.status <> 'open' then raise exception using message = 'This was answered or taken back already.', hint = 'link_changed'; end if;
  if says = 'answered' and said is null then raise exception 'Type your answer.'; end if;
  if length(said) > 2000 then raise exception 'This is too long. 2,000 characters are the most.'; end if;
  update public.link_asks x set status = says, answer = said, answered_name = (select p.name from public.link_people p where p.user_id = auth.uid()), answered_at = clock_timestamp() where x.id = a.id;
  return true;
end;
$$;

-- ---- The fix list ----
-- details: title, place, words, due_on, urgent, about_kind, about_id, passed_from; private only on a company's own list (to_seat is its own seat).
create or replace function public.link_fix(target_job uuid, to_seat uuid, details jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); other public.link_seats%rowtype; given jsonb; f public.link_fixes%rowtype;
begin
  perform 1 from public.link_jobs where id = target_job for update;
  select * into other from public.link_seats s where s.id = to_seat and s.job_id = target_job;
  if other.id is null or not (public.nxq_link_may_ask(seat, other) or (other.id = seat.id and seat.side in ('runner', 'partner'))) then raise no_data_found using message = 'This company is not on the job, or has not joined yet.', hint = 'link_not_found'; end if;
  given := public.nxq_link_given(details, array['title', 'place', 'words', 'due_on', 'urgent', 'about_kind', 'about_id', 'passed_from', 'private']);
  if (select count(*) from public.link_fixes x where x.job_id = target_job and seat.company_id in (x.from_company, x.to_company)) >= 2000 then raise exception 'This list is full. Talk to us first.'; end if;
  begin
    f := jsonb_populate_record(null::public.link_fixes, given);
    f.id := gen_random_uuid(); f.job_id := target_job; f.from_company := seat.company_id; f.to_company := other.company_id; f.private := coalesce(f.private, false); f.urgent := coalesce(f.urgent, false); f.status := 'open'; f.talk := '[]'::jsonb; f.version := 1; f.asked_at := clock_timestamp();
    f.asked_name := (select p.name from public.link_people p where p.user_id = auth.uid());
    f.number := 1 + coalesce((select max(x.number) from public.link_fixes x where x.job_id = target_job and ((x.from_company = f.from_company and x.to_company = f.to_company) or (x.from_company = f.to_company and x.to_company = f.from_company))), 0);
    if f.private and other.id <> seat.id then raise exception using errcode = 'P0001', message = 'The company that has to fix it needs to see it.'; end if;
    if f.about_id is not null and not exists (select 1 from public.nxq_link_line(f.about_kind, f.about_id) l where public.nxq_link_sees(seat, f.about_kind, l.company_id, l.seen_by, l.supplier_id) and public.nxq_link_on_job(f.about_kind, f.about_id, target_job)) then raise exception using errcode = 'P0001', message = 'This line is not on the job.'; end if;
    if f.about_id is not null and not exists (select 1 from public.nxq_link_line(f.about_kind, f.about_id) l where public.nxq_link_sees(other, f.about_kind, l.company_id, l.seen_by, l.supplier_id)) then raise exception using errcode = 'P0001', message = 'The other company does not see this line. Send it without it.'; end if;
    -- Handing on: only what was given to us by another company and is still open.
    if f.passed_from is not null and not exists (select 1 from public.link_fixes x where x.id = f.passed_from and x.job_id = target_job and x.to_company = seat.company_id and x.from_company <> seat.company_id and x.from_company <> other.company_id and x.status = 'open') then raise exception using errcode = 'P0001', message = 'This can no longer be handed on.'; end if;
    insert into public.link_fixes select f.*;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or string_data_right_truncation then raise exception 'Please check the headline, the place and the day.'; end;
  return f.id;
end;
$$;
-- says: 'fixed' or 'not_ours' by the company it was given to; 'checked', 'again', 'back' or 'day' (a new day in new_day) by the one that gave it; 'note' by both. seen: the version on the screen.
create or replace function public.link_fix_say(target_job uuid, target_fix uuid, seen integer, says text, words text default null, new_day date default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); f public.link_fixes%rowtype; said text := nullif(btrim(link_fix_say.words), ''); gives boolean; takes boolean; next text;
begin
  perform 1 from public.link_jobs where id = target_job for update;
  select * into f from public.link_fixes x where x.id = target_fix and public.nxq_link_sees_fix(seat, x);
  if f.id is null then raise no_data_found using message = 'This was not found.', hint = 'link_not_found'; end if;
  if says is null or says not in ('fixed', 'not_ours', 'checked', 'again', 'back', 'day', 'note') then raise exception 'Choose what you want to say.'; end if;
  gives := f.from_company is not distinct from seat.company_id; takes := f.to_company is not distinct from seat.company_id;
  if not (case when says in ('fixed', 'not_ours') then takes when says = 'note' then gives or takes else gives end) then raise insufficient_privilege using message = 'This is not for your company to say.', hint = 'link_not_allowed'; end if;
  if seen is distinct from f.version then raise exception using message = 'Somebody changed this a moment ago. Look at it again first.', hint = 'link_changed'; end if;
  if f.status <> all (case says when 'fixed' then array['open'] when 'not_ours' then array['open'] when 'day' then array['open'] when 'again' then array['fixed', 'not_ours'] when 'checked' then array['open', 'fixed'] else array['open', 'fixed', 'not_ours'] end) then raise exception using message = 'This is not possible any more. Look at it again first.', hint = 'link_changed'; end if;
  if says = 'not_ours' and gives then raise exception 'This is on your own list. Take it back instead.'; end if;
  if said is null and says in ('not_ours', 'again', 'note') then raise exception 'Say in a few words what you mean.'; end if;
  if length(said) > 1000 then raise exception 'This is too long. 1,000 characters are the most.'; end if;
  if jsonb_array_length(f.talk) >= 200 then raise exception 'This has 200 messages. Take it back and start a new one.'; end if;
  next := case says when 'day' then f.status when 'note' then f.status when 'again' then 'open' when 'fixed' then case when gives then 'checked' else 'fixed' end else says end; -- on a company's own list fixed is the end
  update public.link_fixes x set status = next, version = x.version + 1, due_on = case when says = 'day' then new_day else x.due_on end,
    talk = x.talk || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('says', says, 'by', case when gives then 'from' else 'to' end, 'name', (select p.name from public.link_people p where p.user_id = auth.uid()), 'at', clock_timestamp(), 'words', said, 'day', case when says = 'day' then new_day end))) where x.id = f.id;
  return true;
end;
$$;

-- ---- The daily log ----
-- One day of our own company: start it, go on with it, hand it in. Two colleagues can write on the same day; the second one to save sees the first one's words before.
create or replace function public.link_save_day(target_job uuid, target_day date, details jsonb, hand_in boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); given jsonb; old public.link_days%rowtype; d public.link_days%rowtype; finished timestamptz; who text := (select p.name from public.link_people p where p.user_id = auth.uid());
begin
  if seat.side not in ('runner', 'partner') then raise insufficient_privilege using message = 'Your company does not keep a daily log here.', hint = 'link_not_allowed'; end if;
  given := public.nxq_link_given(details, array['seen_by', 'sky', 'temperature', 'people', 'done', 'held_up', 'hours_lost', 'visitors', 'hurt', 'safety']);
  if target_day is null or target_day > current_date + 1 then raise exception 'This day is still to come.'; end if; -- one day more, because the day starts earlier in other places
  if target_day < current_date - 370 then raise exception 'This day is more than a year ago.'; end if;
  -- The last page of a job may be written after it was marked as done, but nothing about later days.
  select j.done_at into finished from public.link_jobs j where j.id = target_job for update;
  if target_day > finished::date then raise exception using errcode = 'P0001', message = 'The job was done before this day. The company that runs the job can open it again.', hint = 'link_job_done'; end if;
  select * into old from public.link_days x where x.job_id = target_job and x.company_id = seat.company_id and x.day = target_day;
  if old.signed_at is not null then raise exception using message = 'This day was handed in already. Add to it instead.', hint = 'link_changed'; end if;
  if old.id is not null and details->>'version' is distinct from old.version::text then raise exception using message = 'Somebody of your company wrote on this day a moment ago. Look at it again first.', hint = 'link_changed'; end if;
  if old.id is null then old.id := gen_random_uuid(); old.job_id := target_job; old.company_id := seat.company_id; old.day := target_day; old.seen_by := 'runner'; old.hurt := false; old.added := '[]'::jsonb; old.version := 0; old.created_at := now(); end if;
  begin
    d := jsonb_populate_record(old, given); d.seen_by := coalesce(d.seen_by, 'runner'); d.hurt := coalesce(d.hurt, false); d.version := old.version + 1; d.updated_at := now(); d.written_name := who;
    if hand_in then
      if d.done is null then raise exception using errcode = 'P0001', message = 'Say what got done, or that nobody was here.'; end if;
      if d.hurt and d.safety is null then raise exception using errcode = 'P0001', message = 'Say in a few words what happened. No names.'; end if;
      d.signed_name := who; d.signed_at := clock_timestamp();
    end if;
    delete from public.link_days x where x.id = d.id;
    insert into public.link_days select d.*;
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range or string_data_right_truncation then raise exception 'Please check the numbers and the length of what you typed.'; end;
  return d.id;
end;
$$;
-- One day of our own company, for the two functions below.
create or replace function public.nxq_link_my_day(seat public.link_seats, target_page uuid)
returns public.link_days language plpgsql stable security definer set search_path = public as $$
declare d public.link_days%rowtype;
begin
  select * into d from public.link_days x where x.id = target_page and x.job_id = seat.job_id and x.company_id = seat.company_id;
  if d.id is null then raise no_data_found using message = 'This day was not found.', hint = 'link_not_found'; end if;
  return d;
end;
$$;
-- A page that was only started goes away. One that was handed in can be opened again for an hour, as long as nothing was added.
create or replace function public.link_day_back(target_job uuid, target_page uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); d public.link_days%rowtype;
begin
  perform 1 from public.link_jobs where id = target_job for update;
  d := public.nxq_link_my_day(seat, target_page);
  if d.signed_at is null then delete from public.link_days x where x.id = d.id; return true; end if;
  if d.signed_at < now() - interval '1 hour' or d.added <> '[]'::jsonb then raise exception 'This day stands now. Add to it instead.'; end if;
  update public.link_days x set signed_at = null, signed_name = null, version = x.version + 1, updated_at = now() where x.id = d.id;
  return true;
end;
$$;
create or replace function public.link_add_to_day(target_job uuid, target_page uuid, words text)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); d public.link_days%rowtype; said text := nullif(btrim(link_add_to_day.words), '');
begin
  perform 1 from public.link_jobs where id = target_job for update;
  d := public.nxq_link_my_day(seat, target_page);
  if d.signed_at is null then raise exception 'This day is not handed in yet. Just change it.'; end if;
  if said is null then raise exception 'Type what you want to add.'; end if;
  if length(said) > 2000 then raise exception 'This is too long. 2,000 characters are the most.'; end if;
  if jsonb_array_length(d.added) >= 50 then raise exception 'There are 50 additions on this day already.'; end if;
  update public.link_days x set added = x.added || jsonb_build_array(jsonb_build_object('name', (select p.name from public.link_people p where p.user_id = auth.uid()), 'at', clock_timestamp(), 'words', said)), version = x.version + 1 where x.id = d.id;
  return true;
end;
$$;
-- The pages one seat may read, newest first, 14 days at a time. An unfinished page is only for its own company. What happened with safety: only for its own company and the one running the job.
create or replace function public.link_days(target_job uuid, until date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job);
begin
  if seat.side not in ('runner', 'partner') then return jsonb_build_object('pages', '[]'::jsonb, 'older', false); end if;
  return (with seen as materialized (
    select * from public.link_days x where x.job_id = target_job and (until is null or x.day <= until) and (x.company_id = seat.company_id or (x.signed_at is not null and (x.seen_by = 'job' or (seat.side = 'runner' and x.seen_by = 'runner'))))
  ), last as materialized (select distinct s.day from seen s order by s.day desc limit 15), picked as materialized (select l.day from last l order by l.day desc limit 14)
  select jsonb_build_object('older', (select count(*) from last) > 14, 'pages', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'day', d.day, 'company', public.nxq_link_company_name(target_job, d.company_id), 'mine', d.company_id is not distinct from seat.company_id, 'sky', d.sky, 'temperature', d.temperature, 'people', d.people,
      'done', d.done, 'held_up', d.held_up, 'hours_lost', d.hours_lost, 'visitors', d.visitors, 'written_name', d.written_name, 'signed_name', d.signed_name, 'signed_at', d.signed_at, 'added', d.added)
      || case when seat.side = 'runner' or d.company_id = seat.company_id then jsonb_build_object('hurt', d.hurt, 'safety', d.safety) else '{}'::jsonb end
      || case when seat.side = 'runner' or d.company_id = seat.company_id then jsonb_build_object('seen_by', d.seen_by) else '{}'::jsonb end
      || case when d.company_id = seat.company_id then jsonb_build_object('version', d.version) else '{}'::jsonb end
    order by d.day desc, d.company_id is distinct from seat.company_id, public.nxq_link_company_name(target_job, d.company_id), d.id) from seen d join picked p on p.day = d.day), '[]'::jsonb)));
end;
$$;

-- What a company does on the job and whom to call. A company fills in its own line; the one that runs the job may say what each one does.
-- The daily log in numbers, one row a week, for the last half year: only from pages that were handed in and that this seat may read. hours_lost and people are added up over the companies.
create or replace function public.link_weeks(target_job uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job);
begin
  if seat.side not in ('runner', 'partner') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('monday', w.monday, 'days', w.days, 'pages', w.pages, 'people', w.people, 'hours_lost', w.hours_lost) order by w.monday), '[]'::jsonb)
    from (select date_trunc('week', x.day::timestamp)::date as monday, count(distinct x.day) as days, count(*) as pages, coalesce(sum(x.people), 0) as people, coalesce(sum(x.hours_lost), 0) as hours_lost
      from public.link_days x where x.job_id = target_job and x.signed_at is not null and x.day >= date_trunc('week', current_date::timestamp)::date - 175
        and (x.company_id = seat.company_id or x.seen_by = 'job' or (seat.side = 'runner' and x.seen_by = 'runner')) group by 1) w);
end;
$$;

create or replace function public.link_save_seat(target_job uuid, target_seat uuid, details jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job); s public.link_seats%rowtype; given jsonb;
begin
  select * into s from public.link_seats x where x.id = target_seat and x.job_id = target_job and x.status <> 'left' and public.nxq_link_knows(seat, x);
  if s.id is null then raise no_data_found using message = 'This company was not found.', hint = 'link_not_found'; end if;
  if s.id <> seat.id and seat.side <> 'runner' and s.invited_by is distinct from seat.company_id then raise insufficient_privilege using message = 'Only the company itself can change this.', hint = 'link_not_allowed'; end if;
  given := public.nxq_link_given(details, case when s.id = seat.id then array['does', 'contact_name', 'contact_phone'] else array['does'] end);
  begin s := jsonb_populate_record(s, given); update public.link_seats set does = s.does, contact_name = s.contact_name, contact_phone = s.contact_phone where id = s.id;
  exception when check_violation then raise exception 'Please check the name and the phone number.'; end;
  return true;
end;
$$;
-- A company goes off a job: by itself, or taken off by the one that runs the job or that brought it. What it shared stays on the job, what it kept to itself goes.
create or replace function public.link_leave_job(target_job uuid, target_seat uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job, true); s public.link_seats%rowtype;
begin
  perform 1 from public.link_jobs where id = target_job for update;
  select * into s from public.link_seats x where x.id = coalesce(target_seat, seat.id) and x.job_id = target_job and x.status <> 'left' and public.nxq_link_knows(seat, x);
  if s.id is null then raise no_data_found using message = 'This company was not found.', hint = 'link_not_found'; end if;
  if s.side = 'runner' then raise exception 'The company that runs the job stays on it. Mark the job as done instead.'; end if;
  if s.id <> seat.id and seat.side <> 'runner' and s.invited_by is distinct from seat.company_id then raise insufficient_privilege using message = 'Only the company that runs the job can do this.', hint = 'link_not_allowed'; end if;
  perform public.nxq_link_log(seat, coalesce(s.invited_by, s.company_id), case when s.side = 'partner' then 'job' else 'runner' end, 'company', s.id, 'left', s.name);
  if s.status = 'invited' then delete from public.link_seats where id = s.id; return true; end if;
  delete from public.link_late_news n where n.job_id = target_job and exists (select 1 from public.nxq_link_line(n.kind, n.item_id) l where l.company_id = s.company_id and l.seen_by = 'own');
  delete from public.link_materials x where x.job_id = target_job and x.company_id = s.company_id and x.seen_by = 'own';
  delete from public.link_work x where x.job_id = target_job and x.company_id = s.company_id and x.seen_by = 'own';
  delete from public.link_deadlines x where x.job_id = target_job and x.company_id = s.company_id and x.seen_by = 'own';
  delete from public.link_notes x where x.job_id = target_job and x.company_id = s.company_id;
  delete from public.link_events x where x.job_id = target_job and x.owner_id = s.company_id and x.seen_by = 'own';
  update public.link_asks a set status = 'dropped' where a.job_id = target_job and a.status = 'open' and s.company_id in (a.from_company, a.to_company);
  update public.link_fixes f set status = 'dropped', version = f.version + 1 where f.job_id = target_job and f.status in ('open', 'fixed', 'not_ours') and s.company_id in (f.from_company, f.to_company);
  delete from public.link_fixes f where f.job_id = target_job and f.private and f.from_company = s.company_id;
  delete from public.link_days d where d.job_id = target_job and d.company_id = s.company_id and (d.signed_at is null or d.seen_by = 'own');
  update public.link_seats set status = 'left', contact_name = null, contact_phone = null where id = s.id;
  return true;
end;
$$;

-- The record of a job, newest first, 50 at a time. Suppliers and viewers have none.
create or replace function public.link_history(target_job uuid, before_id bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare seat public.link_seats%rowtype := public.nxq_link_seat(target_job);
begin
  if seat.side not in ('runner', 'partner') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'at', e.created_at, 'company', case when k.known then public.nxq_link_company_name(target_job, e.company_id) end, 'person', case when k.known then coalesce(p.name, 'Somebody who left') end,
      'mine', e.company_id is not distinct from seat.company_id, 'kind', e.kind, 'item_id', e.item_id, 'what', e.what, 'name', e.name, 'changes', e.changes) order by e.id desc), '[]'::jsonb)
    from (select * from public.link_events x where x.job_id = target_job and (before_id is null or x.id < before_id)
      and (x.owner_id = seat.company_id or x.seen_by = 'job' or (seat.side = 'runner' and x.seen_by = 'runner')) order by x.id desc limit 50) e
    left join public.link_people p on p.id = e.person_id
    -- A supplier of another partner does something on a shared line: what it did shows, who it is does not.
    cross join lateral (select seat.side = 'runner' or e.company_id is null or e.company_id = seat.company_id or not exists (select 1 from public.link_seats o where o.job_id = target_job and o.company_id = e.company_id and not public.nxq_link_knows(seat, o)) as known) k);
end;
$$;

-- ---- Buying. Only a lead asks, reads the price and says it is paid. No amount is stored: the price is in the owner's words and on the payment page. ----
create or replace function public.link_plan()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); l public.link_plans%rowtype; c public.link_companies%rowtype;
begin
  select * into c from public.link_companies where id = me.company_id; select * into l from public.link_plans where company_id = me.company_id;
  return jsonb_build_object('jobs_allowed', c.jobs_allowed, 'jobs_running', (select count(*) from public.link_jobs j where j.company_id = c.id and j.status <> 'done'),
    'asked', case when l.asked_at is not null then jsonb_build_object('jobs', l.asked_jobs, 'note', l.asked_note, 'at', l.asked_at) end,
    'offer', case when l.offered_at is not null then jsonb_build_object('jobs', l.offer_jobs, 'words', l.offer_words, 'url', l.offer_url, 'at', l.offered_at) end,
    'said_paid_at', l.said_paid_at, 'stop_asked_at', l.stop_asked_at, 'reference', 'link-' || c.id);
end;
$$;
-- A line for the owner, in the same place as the news about clients. A flood of made-up companies must not become a flood of emails; the owner's page always shows everything.
create or replace function public.nxq_link_tell_owner(company uuid, template text, title text, words text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.notification_deliveries n where n.template_key = template and n.channel = 'in_app' and n.created_at > now() - interval '1 hour') >= 10
    or exists (select 1 from public.notification_deliveries n where n.template_key = template and n.metadata->>'link_company' = company::text and n.created_at > now() - interval '1 hour') then return; end if;
  insert into public.notification_deliveries(channel, recipient_kind, template_key, subject, body, priority, metadata)
  values ('in_app', 'owner', template, title, (select c.name from public.link_companies c where c.id = company) || ' ' || words, 'high', jsonb_build_object('link_company', company));
exception when others then return; -- the ask itself is worth more than the message about it
end;
$$;
create or replace function public.link_ask_plan(jobs integer, note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); allowed integer;
begin
  select jobs_allowed into allowed from public.link_companies where id = me.company_id for update;
  if jobs is null or jobs not between 1 and 1000 then raise exception 'Type how many jobs, from 1 to 1000.'; end if;
  if jobs = allowed then raise exception 'You can already run this many jobs.'; end if;
  if exists (select 1 from public.link_plans where company_id = me.company_id and said_paid_at is not null) then raise exception using message = 'You said you paid. We look at that first.', hint = 'link_paid'; end if;
  begin
    insert into public.link_plans as l (company_id, asked_by, asked_jobs, asked_note, asked_at) values (me.company_id, me.id, jobs, nullif(btrim(note), ''), now())
    on conflict (company_id) do update set asked_by = excluded.asked_by, asked_jobs = excluded.asked_jobs, asked_note = excluded.asked_note, asked_at = excluded.asked_at,
      offer_jobs = null, offer_words = null, offer_url = null, offered_at = null, stop_asked_at = null;
  exception when check_violation then raise exception 'Please write a shorter note, without < or >.'; end;
  perform public.nxq_link_tell_owner(me.company_id, 'account_owner_link_asked', 'A company wants to buy Web Link', 'asks for ' || jobs || case when jobs = 1 then ' running job.' else ' running jobs.' end);
  return public.link_plan();
end;
$$;
-- No longer interested, or "I have paid" was pressed by mistake. The second only takes that word back; the offer stays.
create or replace function public.link_take_back()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); l public.link_plans%rowtype;
begin
  select * into l from public.link_plans where company_id = me.company_id for update;
  if l.said_paid_at is not null then update public.link_plans set said_paid_at = null where company_id = me.company_id;
  else update public.link_plans set asked_by = null, asked_jobs = null, asked_note = null, asked_at = null, offer_jobs = null, offer_words = null, offer_url = null, offered_at = null where company_id = me.company_id; end if;
  return public.link_plan();
end;
$$;
-- offered: when the offer on the screen was made, so nobody says yes to a price that changed in the meantime.
create or replace function public.link_said_paid(offered timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true); l public.link_plans%rowtype;
begin
  select * into l from public.link_plans where company_id = me.company_id for update;
  if l.offered_at is null then raise exception 'There is no offer to pay for yet.'; end if;
  if offered is distinct from l.offered_at then raise exception using message = 'The offer changed a moment ago. Look at it again first.', hint = 'link_changed'; end if;
  if l.said_paid_at is null then
    update public.link_plans set said_paid_at = now(), asked_by = me.id where company_id = me.company_id;
    perform public.nxq_link_tell_owner(me.company_id, 'account_owner_link_paid', 'A Web Link company says they paid', 'says they paid. Check the payment, then open their jobs on your Web Link page.');
  end if;
  return public.link_plan();
end;
$$;
create or replace function public.link_stop_plan(stop boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me public.link_people%rowtype := public.nxq_link_me(true);
begin
  if stop is null then raise exception 'Nothing to save.'; end if;
  if not exists (select 1 from public.link_companies where id = me.company_id and jobs_allowed > 0) then raise exception 'There is no plan to stop.'; end if;
  insert into public.link_plans as l (company_id, asked_by, stop_asked_at) values (me.company_id, me.id, case when stop then now() end)
  on conflict (company_id) do update set stop_asked_at = case when stop then coalesce(l.stop_asked_at, now()) end, asked_by = case when stop then me.id else l.asked_by end;
  if stop then perform public.nxq_link_tell_owner(me.company_id, 'account_owner_link_stop', 'A Web Link company wants to stop', 'wants to stop their plan. Stop their payment first, then end the plan on your Web Link page.'); end if;
  return public.link_plan();
end;
$$;

-- ---- The owner: the switch, what companies ask for, and how many jobs each may run. Never what is on a job, and an email address only of a company that waits for an answer. ----
create or replace function public.owner_link(find text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare needle text := lower(btrim(coalesce(find, '')));
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return jsonb_build_object('on', (select is_on from public.link_switch where only_row), 'total', (select count(*) from public.link_companies), 'paying', (select count(*) from public.link_companies where jobs_allowed > 0),
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'trade', c.trade, 'jobs_allowed', c.jobs_allowed, 'jobs_running', (select count(*) from public.link_jobs j where j.company_id = c.id and j.status <> 'done'),
        'email', (select u.email from public.link_people p join auth.users u on u.id = p.user_id where p.company_id = c.id order by (p.id = l.asked_by) desc nulls last, p.role = 'lead' desc, p.created_at, p.id limit 1),
        'asked_jobs', l.asked_jobs, 'asked_note', l.asked_note, 'asked_at', l.asked_at, 'offer_jobs', l.offer_jobs, 'offer_words', l.offer_words, 'offer_url', l.offer_url, 'offered_at', l.offered_at, 'said_paid_at', l.said_paid_at, 'stop_asked_at', l.stop_asked_at)
        order by l.said_paid_at nulls last, l.stop_asked_at nulls last, l.offered_at is not null, l.asked_at), '[]'::jsonb)
      from (select * from public.link_plans where asked_at is not null or stop_asked_at is not null order by said_paid_at nulls last, stop_asked_at nulls last, offered_at is not null, asked_at limit 200) l join public.link_companies c on c.id = l.company_id),
    'companies', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'trade', c.trade, 'jobs_allowed', c.jobs_allowed, 'since', (select l.since from public.link_plans l where l.company_id = c.id),
      'jobs_running', (select count(*) from public.link_jobs j where j.company_id = c.id and j.status <> 'done'), 'people', (select count(*) from public.link_people p where p.company_id = c.id), 'created_at', c.created_at) order by c.jobs_allowed desc, c.created_at desc, c.id), '[]'::jsonb)
    from (select * from public.link_companies where needle = '' or position(needle in lower(name)) > 0 order by jobs_allowed desc, created_at desc, id limit 100) c));
end;
$$;
-- How many companies wait for the owner: for the owner's first page.
create or replace function public.owner_link_waiting()
returns integer language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return (select count(*) from public.link_plans where (asked_at is not null and offered_at is null) or said_paid_at is not null or stop_asked_at is not null);
end;
$$;
-- asked: when the ask on the screen was made, so an answer never lands on another question.
create or replace function public.owner_answer_link(target_company uuid, asked timestamptz, target_jobs integer, words text, pay_url text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.link_plans%rowtype;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  select * into l from public.link_plans where company_id = target_company for update;
  if l.asked_at is null or asked is distinct from l.asked_at then raise exception using message = 'This company changed or took back its question. Look at it again first.', hint = 'link_changed'; end if;
  begin update public.link_plans set offer_jobs = coalesce(target_jobs, 0), offer_words = coalesce(btrim(words), ''), offer_url = nullif(btrim(pay_url), ''), offered_at = now(), said_paid_at = null where company_id = target_company;
  exception when check_violation then raise exception 'Type a number of jobs from 1 to 1000 and an answer without < or >. A payment link starts with https://buy.stripe.com/.'; end;
  return public.owner_link();
end;
$$;
-- settled: when the ask was made that this number answers. That ask is done then; a newer one stays. A wish to stop is only done when the number is 0, or when the company takes it back.
create or replace function public.owner_save_link(turn_on boolean default null, target_company uuid default null, target_jobs integer default null, settled timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if turn_on is not null then update public.link_switch set is_on = turn_on, updated_at = now() where only_row; end if;
  if target_company is not null then
    if target_jobs is null or target_jobs not between 0 and 1000 then raise exception 'Type a number from 0 to 1000.'; end if;
    update public.link_companies set jobs_allowed = target_jobs where id = target_company;
    if not found then raise exception 'This company was not found.'; end if;
    insert into public.link_plans as l (company_id, since) values (target_company, case when target_jobs > 0 then now() end)
    on conflict (company_id) do update set since = case when target_jobs > 0 then coalesce(l.since, now()) end, stop_asked_at = case when target_jobs > 0 then l.stop_asked_at end;
    update public.link_plans set asked_by = null, asked_jobs = null, asked_note = null, asked_at = null, offer_jobs = null, offer_words = null, offer_url = null, offered_at = null, said_paid_at = null where company_id = target_company and asked_at = settled;
  end if;
  return public.owner_link();
end;
$$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'link\_%' or p.proname like 'nxq\_link\_%' or p.proname in ('owner_link', 'owner_link_waiting', 'owner_answer_link', 'owner_save_link')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like 'nxq\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
