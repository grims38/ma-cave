-- Ma Cave : schéma Supabase
-- À coller une seule fois dans Supabase > SQL Editor > New query > Run.

create extension if not exists pgcrypto;

-- Une "cave" = un espace partagé (un foyer, des amis…)
create table if not exists public.caves (
  id           uuid primary key default gen_random_uuid(),
  name         text not null default 'Ma cave',
  invite_code  text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8)),
  created_by   uuid references auth.users on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);

create table if not exists public.cave_members (
  cave_id    uuid not null references public.caves on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  email      text,
  role       text not null default 'membre',
  joined_at  timestamptz not null default now(),
  primary key (cave_id, user_id)
);

-- Chaque bouteille est un document JSON (photo comprise, en miniature)
create table if not exists public.bottles (
  id          text primary key,
  cave_id     uuid not null references public.caves on delete cascade,
  data        jsonb not null,
  deleted     boolean not null default false,
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);
create index if not exists bottles_cave_updated on public.bottles (cave_id, updated_at);

-- updated_at est toujours posé par le serveur (sert à la synchro incrémentale)
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists bottles_touch on public.bottles;
create trigger bottles_touch before insert or update on public.bottles
  for each row execute function public.touch_updated_at();

-- Sécurité : on ne voit que les caves dont on est membre
create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cave_members where cave_id = c and user_id = auth.uid());
$$;

alter table public.caves        enable row level security;
alter table public.cave_members enable row level security;
alter table public.bottles      enable row level security;

drop policy if exists caves_read   on public.caves;
drop policy if exists caves_update on public.caves;
create policy caves_read   on public.caves for select using (public.is_member(id));
create policy caves_update on public.caves for update using (public.is_member(id)) with check (public.is_member(id));

drop policy if exists members_read  on public.cave_members;
drop policy if exists members_leave on public.cave_members;
create policy members_read  on public.cave_members for select using (public.is_member(cave_id));
create policy members_leave on public.cave_members for delete using (user_id = auth.uid());

drop policy if exists bottles_all on public.bottles;
create policy bottles_all on public.bottles for all
  using (public.is_member(cave_id)) with check (public.is_member(cave_id));

-- Créer une cave (on en devient propriétaire)
create or replace function public.create_cave(cave_name text) returns public.caves
language plpgsql security definer set search_path = public as $$
declare c caves;
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  insert into caves (name, created_by) values (coalesce(nullif(trim(cave_name), ''), 'Ma cave'), auth.uid()) returning * into c;
  insert into cave_members (cave_id, user_id, email, role)
    values (c.id, auth.uid(), auth.jwt() ->> 'email', 'propriétaire');
  return c;
end $$;

-- Rejoindre une cave avec son code d'invitation
create or replace function public.join_cave(code text) returns public.caves
language plpgsql security definer set search_path = public as $$
declare c caves;
begin
  if auth.uid() is null then raise exception 'non connecté'; end if;
  select * into c from caves where invite_code = upper(trim(code));
  if c.id is null then raise exception 'Code d''invitation inconnu'; end if;
  insert into cave_members (cave_id, user_id, email)
    values (c.id, auth.uid(), auth.jwt() ->> 'email')
    on conflict do nothing;
  return c;
end $$;

-- Droits des utilisateurs connectés (les règles RLS ci-dessus filtrent ensuite les lignes)
grant usage on schema public to authenticated;
grant select, update on public.caves to authenticated;
grant select, delete on public.cave_members to authenticated;
grant select, insert, update, delete on public.bottles to authenticated;
revoke all on public.caves, public.cave_members, public.bottles from anon;

grant execute on function public.create_cave(text) to authenticated;
grant execute on function public.join_cave(text)   to authenticated;

-- Temps réel : les autres appareils voient les changements instantanément
do $$ begin
  alter publication supabase_realtime add table public.bottles;
exception when duplicate_object then null; end $$;
