-- Dialo M2 schema. The server uses the service role. The dashboard (anon) may read feed_events only.
-- No PIN, PIN hash or phone number ever reaches feed_events; users holds only an HMAC of the number.

create table public.users (
  id uuid primary key default gen_random_uuid(),
  phone_hash text not null unique check (phone_hash ~ '^[0-9a-f]{64}$'),
  pin_hash text not null,
  pin_salt text not null,
  pin_attempts integer not null default 0 check (pin_attempts >= 0),
  locked_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  nickname_norm text not null check (char_length(nickname_norm) between 1 and 40),
  nickname_display text not null check (char_length(nickname_display) between 1 and 80),
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  created_at timestamptz not null default now(),
  unique (user_id, nickname_norm)
);

create table public.intents (
  id uuid primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  kind text not null check (kind in ('send')),
  recipient_wallet text not null,
  recipient_display text not null,
  amount_base_units bigint not null check (amount_base_units > 0),
  status text not null check (status in ('pending', 'submitting', 'submitted', 'confirmed', 'failed', 'rejected', 'expired')),
  signature text unique,
  last_valid_block_height bigint,
  error_code text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index intents_in_flight on public.intents (updated_at) where status in ('submitting', 'submitted');

create table public.feed_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('send', 'rejected', 'add_recipient', 'freeze', 'locked')),
  label text not null,
  amount_display text,
  signature text,
  status text not null,
  created_at timestamptz not null default now()
);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger intents_touch before update on public.intents
  for each row execute function public.touch_updated_at();

-- Atomic PIN counter: one UPDATE ... RETURNING, so concurrent failures can never lose a count.
create function public.record_pin_failure(p_user_id uuid, p_lock_at integer)
returns table (attempts integer, locked boolean)
language sql set search_path = '' as $$
  update public.users
     set pin_attempts = pin_attempts + 1,
         locked_at = case when pin_attempts + 1 >= p_lock_at then coalesce(locked_at, now()) else locked_at end
   where id = p_user_id
  returning pin_attempts, locked_at is not null;
$$;

-- Atomic reset; returns the count before the reset.
create function public.reset_pin_attempts(p_user_id uuid)
returns integer
language sql set search_path = '' as $$
  update public.users u
     set pin_attempts = 0
    from (select id, pin_attempts as prev from public.users where id = p_user_id for update) o
   where u.id = o.id
  returning o.prev;
$$;

-- Row Level Security on everything. No policies on users/contacts/intents: only the service role (which bypasses RLS)
-- can touch them.
alter table public.users enable row level security;
alter table public.contacts enable row level security;
alter table public.intents enable row level security;
alter table public.feed_events enable row level security;

revoke all on public.users, public.contacts, public.intents, public.feed_events from anon, authenticated;
grant select on public.feed_events to anon, authenticated;
create policy feed_events_public_read on public.feed_events for select to anon, authenticated using (true);

revoke execute on function public.record_pin_failure(uuid, integer) from public, anon, authenticated;
revoke execute on function public.reset_pin_attempts(uuid) from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.record_pin_failure(uuid, integer) to service_role;
grant execute on function public.reset_pin_attempts(uuid) to service_role;

-- Live feed for the dashboard (M4).
alter publication supabase_realtime add table public.feed_events;
