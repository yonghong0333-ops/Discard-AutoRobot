create table allowed (discord_id text primary key);
create table status (id int primary key, data jsonb, updated_at timestamptz default now());
create table commands (
  id bigint generated always as identity primary key,
  user_id uuid, discord_id text,
  action text not null check (action in ('split','gather','ring','fireworks','sound','skip')),
  args jsonb default '{}', created_at timestamptz default now(),
  done boolean default false, result text
);

create function my_discord_id() returns text language sql security definer set search_path = '' as
$$ select provider_id from auth.identities where user_id = auth.uid() and provider = 'discord' $$;
create function is_allowed() returns boolean language sql security definer set search_path = '' as
$$ select exists (select 1 from public.allowed where discord_id = public.my_discord_id()) $$;

-- 身分由資料庫填,網頁改不了
create function stamp_command() returns trigger language plpgsql set search_path = '' as $$
begin
  new.user_id := auth.uid(); new.discord_id := public.my_discord_id();
  new.done := false; new.result := null; new.created_at := now();
  return new;
end $$;
create trigger stamp before insert on commands for each row execute function stamp_command();

alter table allowed enable row level security;
alter table status enable row level security;
alter table commands enable row level security;
create policy "see status" on status for select to authenticated using (is_allowed());
create policy "send" on commands for insert to authenticated with check (is_allowed());
create policy "own results" on commands for select to authenticated using (user_id = auth.uid());

grant select on status to authenticated;
grant select, insert on commands to authenticated;
grant all on allowed, status, commands to service_role;
