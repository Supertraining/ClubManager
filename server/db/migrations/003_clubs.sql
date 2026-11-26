create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (char_length(slug) <= 63 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  timezone text not null default 'America/Argentina/Buenos_Aires',
  logo_url text check (logo_url is null or logo_url ~ '^https://[^[:space:]]+$'),
  cover_image_url text check (cover_image_url is null or cover_image_url ~ '^https://[^[:space:]]+$'),
  contact jsonb not null default '{}'::jsonb check (
    jsonb_typeof(contact) = 'object'
    and contact - array['address', 'whatsapp', 'instagram', 'facebook'] = '{}'::jsonb
    and (contact->>'instagram' is null or contact->>'instagram' ~ '^https://[^[:space:]]+$')
    and (contact->>'facebook' is null or contact->>'facebook' ~ '^https://[^[:space:]]+$')
  ),
  signup_mode text not null default 'invitation' check (signup_mode in ('open', 'invitation')),
  published boolean not null default false,
  booking_enabled boolean not null default true
);

create table public.club_memberships (
  club_id uuid not null references public.clubs (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  role public.user_role not null default 'socio',
  status text not null default 'active' check (status in ('active', 'suspended')),
  member_first_name text check (char_length(member_first_name) between 1 and 80),
  member_last_name text check (char_length(member_last_name) between 1 and 80),
  member_age smallint check (member_age between 12 and 99),
  member_phone text check (char_length(member_phone) <= 80),
  primary key (club_id, user_id)
);
create index club_memberships_user_active_idx on public.club_memberships (user_id, club_id) where status = 'active';

alter table public.clubs enable row level security;
alter table public.club_memberships enable row level security;
revoke all on public.clubs, public.club_memberships from public;

create extension if not exists btree_gist;
create type public.event_status as enum ('pendiente','saldado','cancelado');
create table public.courts (
  club_id uuid not null references public.clubs(id),
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) <= 63 and name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sport text not null,
  unique (club_id,name),
  unique (club_id,id),
  display_name text not null,
  description text,
  surface     text,
  price_cents integer check (price_cents >= 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.activities (
  club_id uuid not null references public.clubs(id),
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  description  text not null,
  image_url    text,
  image_alt    text,
  data_target  text,
  unique (club_id,data_target),
  unique (club_id,id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);


create table public.activity_categories (
  club_id uuid not null references public.clubs(id),
  id           uuid primary key default gen_random_uuid(),
  activity_id  uuid not null,
  constraint category_club_activity_fkey foreign key (club_id,activity_id) references public.activities(club_id,id) on delete cascade,
  name         text not null,
  age_range    text not null,
  days         text not null,
  schedule     text not null,
  display_order smallint not null default 0,
  constraint activity_categories_unique unique (activity_id, name)
);

create index activity_categories_activity_idx on public.activity_categories(activity_id, display_order);

create table public.reservations (
  club_id uuid not null references public.clubs(id),
  id            uuid primary key default gen_random_uuid(),
  court_id      uuid not null,
  constraint reservation_club_court_fkey foreign key (club_id,court_id) references public.courts(club_id,id) on delete restrict,
  user_id       uuid not null,
  constraint reservation_club_member_fkey foreign key (club_id,user_id) references public.club_memberships(club_id,user_id) on delete restrict,
  weekday       smallint not null check (weekday between 0 and 6),    -- 0=Sun … 6=Sat
  reservation_date date not null,
  start_time    timestamptz not null,
  end_time      timestamptz not null,
  permanent     boolean not null default false,
  info          jsonb,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  foreign key (club_id,created_by) references public.club_memberships(club_id,user_id),
  constraint reservations_no_overlap exclude using gist (
    court_id with =,
    tstzrange(start_time, end_time, '[)') with &&
  ),
  constraint reservations_duration check (end_time > start_time)
);

create index reservations_court_date_idx on public.reservations(court_id, reservation_date);
create index reservations_user_idx on public.reservations(user_id, start_time desc);
create index reservations_end_time_idx on public.reservations(end_time);

create table public.events (
  club_id uuid not null references public.clubs(id),
  id                uuid primary key default gen_random_uuid(),
  type              text not null,                                -- 'casamiento', 'cumple', etc.
  client_first_name text not null,
  client_last_name  text not null,
  client_phone      text not null,
  adults            smallint not null default 0 check (adults >= 0),
  kids              smallint not null default 0 check (kids >= 0),
  start_time        timestamptz not null,
  end_time          timestamptz not null,
  service_option    text not null,
  extra_hours       text,
  extra_staff       text,
  comments          text,
  deposit           text,
  status            event_status not null default 'pendiente',
  calendar_data     jsonb not null default '[]'::jsonb,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  foreign key (club_id,created_by) references public.club_memberships(club_id,user_id),
  constraint events_duration check (end_time > start_time)
);

create index events_date_idx on public.events(start_time);
create index events_status_idx on public.events(status) where status = 'pendiente';

create index reservations_club_member_end_idx on public.reservations (club_id, user_id, end_time);
create index events_club_start_idx on public.events (club_id, start_time);
alter table public.activities enable row level security;
alter table public.activity_categories enable row level security;
alter table public.courts enable row level security;
alter table public.events enable row level security;
alter table public.reservations enable row level security;
create table club_private.invitations (
  club_id uuid not null references public.clubs (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and char_length(email) <= 254),
  expires_at timestamptz not null,
  primary key (club_id, email)
);
alter table club_private.invitations enable row level security;

create function club_private.membership_role(target_club uuid)
returns public.user_role
language sql stable security definer set search_path = ''
as $$
  select m.role
  from public.club_memberships m join public.clubs c on c.id = m.club_id
  where m.club_id = target_club and target_club = club_private.request_club_id() and m.user_id = (select club_private.actor_id())
    and m.status = 'active' and c.published;
$$;

create function club_private.admin_can_read_profile(target_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.club_memberships m
    where m.user_id = target_user and m.status = 'active'
      and club_private.membership_role(m.club_id) = 'admin'
  );
$$;

revoke all on function club_private.membership_role(uuid), club_private.admin_can_read_profile(uuid)
  from public;
grant execute on function club_private.membership_role(uuid), club_private.admin_can_read_profile(uuid) to clubmanager_runtime;

grant select on public.clubs, public.courts, public.activities, public.activity_categories to clubmanager_runtime;
grant select on public.club_memberships, public.reservations, public.events to clubmanager_runtime;
grant select on public.profiles to clubmanager_runtime;
grant update (first_name,last_name,age,phone) on public.profiles to clubmanager_runtime;
grant update (name, logo_url, cover_image_url, contact, signup_mode) on public.clubs to clubmanager_runtime;
grant update (member_first_name, member_last_name, member_age, member_phone) on public.club_memberships to clubmanager_runtime;
grant delete on public.reservations to clubmanager_runtime;

create policy clubs_public on public.clubs for select to clubmanager_runtime using (published and id = club_private.request_club_id());
create policy clubs_edit on public.clubs for update to clubmanager_runtime
  using (club_private.membership_role(id) = 'admin')
  with check (club_private.membership_role(id) = 'admin');

create policy memberships_read on public.club_memberships for select to clubmanager_runtime
  using (club_id = club_private.request_club_id() and (user_id = (select club_private.actor_id()) or (status = 'active' and club_private.membership_role(club_id) = 'admin')));
create policy memberships_edit on public.club_memberships for update to clubmanager_runtime
  using (status = 'active' and club_private.membership_role(club_id) = 'admin')
  with check (status = 'active' and club_private.membership_role(club_id) = 'admin');

create policy profiles_read on public.profiles for select to clubmanager_runtime
  using ((id = (select club_private.actor_id()) and club_private.membership_role(club_private.request_club_id()) is not null) or club_private.admin_can_read_profile(id));
create policy profiles_edit on public.profiles for update to clubmanager_runtime
  using (id = club_private.actor_id() and club_private.membership_role(club_private.request_club_id()) is not null)
  with check (id = club_private.actor_id() and club_private.membership_role(club_private.request_club_id()) is not null);

create policy courts_public on public.courts for select to clubmanager_runtime
  using (active and exists (select from public.clubs c where c.id = club_id and c.published));
create policy courts_admin on public.courts for all to clubmanager_runtime
  using (club_private.membership_role(club_id) = 'admin')
  with check (club_private.membership_role(club_id) = 'admin');

create policy activities_public on public.activities for select to clubmanager_runtime
  using (exists (select from public.clubs c where c.id = club_id and c.published));
create policy activities_admin on public.activities for all to clubmanager_runtime
  using (club_private.membership_role(club_id) = 'admin')
  with check (club_private.membership_role(club_id) = 'admin');
create policy categories_public on public.activity_categories for select to clubmanager_runtime
  using (exists (select from public.clubs c where c.id = club_id and c.published));
create policy categories_admin on public.activity_categories for all to clubmanager_runtime
  using (club_private.membership_role(club_id) = 'admin')
  with check (club_private.membership_role(club_id) = 'admin');

create policy events_admin on public.events for all to clubmanager_runtime
  using (club_private.membership_role(club_id) = 'admin')
  with check (club_private.membership_role(club_id) = 'admin');

create policy reservations_read on public.reservations for select to clubmanager_runtime
  using (club_private.membership_role(club_id) = 'admin'
    or (user_id = (select club_private.actor_id()) and club_private.membership_role(club_id) is not null));
create policy reservations_cancel on public.reservations for delete to clubmanager_runtime
  using (club_private.membership_role(club_id) = 'admin'
    or (user_id = (select club_private.actor_id()) and club_private.membership_role(club_id) is not null));


-- Resolve a published URL before the request has a club UUID to set.
create function club_private.resolve_club(p_slug text)
returns setof public.clubs language sql stable security definer set search_path = ''
as $$ select c.* from public.clubs c where c.slug = p_slug and c.published
    and (club_private.request_club_id() is null or c.id = club_private.request_club_id()) $$;
grant execute on function club_private.resolve_club(text) to clubmanager_runtime;
create function club_private.join_club(target_club uuid)
returns public.user_role
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := club_private.actor_id();
  actor_email text;
  mode text;
  membership public.club_memberships%rowtype;
begin
  select lower(btrim(u.email)) into actor_email from club_private.accounts u
    where target_club = club_private.request_club_id() and u.id = actor and u.email_verified_at is not null;
  if actor_email is null then
    raise exception 'Confirmá tu correo antes de sumarte al club.' using errcode = '42501';
  end if;

  select signup_mode into mode from public.clubs where id = target_club and published;
  if not found then raise exception 'Club no encontrado.' using errcode = 'P0002'; end if;

  select * into membership from public.club_memberships
    where club_id = target_club and user_id = actor;
  if found then
    if membership.status = 'active' then return membership.role; end if;
    raise exception 'Tu membresía está suspendida. Contactá al club.' using errcode = '42501';
  end if;

  if mode = 'invitation' and not exists (
    select from club_private.invitations where club_id = target_club and email = actor_email and expires_at > now()
  ) then
    raise exception 'Pedile al club una invitación para este correo.' using errcode = '42501';
  end if;

  insert into public.club_memberships (club_id, user_id) values (target_club, actor)
    on conflict (club_id, user_id) do nothing;
  select * into membership from public.club_memberships
    where club_id = target_club and user_id = actor;
  if membership.status = 'suspended' then
    raise exception 'Tu membresía está suspendida. Contactá al club.' using errcode = '42501';
  end if;
  delete from club_private.invitations where club_id = target_club and email = actor_email;
  return membership.role;
end;
$$;

create function club_private.invite_club_member(target_club uuid, invite_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if club_private.membership_role(target_club) is distinct from 'admin' then
    raise exception 'Necesitás permisos de administrador.' using errcode = '42501';
  end if;
  if invite_email is null or length(invite_email) > 254 or btrim(invite_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Ingresá un correo válido.' using errcode = '22023';
  end if;
  insert into club_private.invitations (club_id, email, expires_at)
  values (target_club, lower(btrim(invite_email)), now() + interval '7 days')
  on conflict (club_id, email) do update set expires_at = excluded.expires_at;
end;
$$;

create function club_private.suspend_club_member(target_club uuid, target_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare target_role public.user_role;
begin
  if club_private.membership_role(target_club) is distinct from 'admin' then
    raise exception 'Necesitás permisos de administrador.' using errcode = '42501';
  end if;
  select role into target_role from public.club_memberships
    where club_id = target_club and user_id = target_user for update;
  if not found then raise exception 'Socio no encontrado.' using errcode = 'P0002'; end if;
  if target_role = 'admin' then
    raise exception 'Contactá a soporte para cambiar el acceso de un administrador.' using errcode = '42501';
  end if;
  if exists (select from public.reservations where club_id = target_club and user_id = target_user and end_time > now()) then
    raise exception 'Cancelá las reservas futuras antes de dar de baja al socio.' using errcode = 'PT409';
  end if;
  update public.club_memberships set status = 'suspended' where club_id = target_club and user_id = target_user;
end;
$$;

create function public.join_club(p_club_id uuid) returns public.user_role
language sql security invoker set search_path = ''
as $$ select club_private.join_club(p_club_id) $$;
create function public.invite_club_member(p_club_id uuid, p_email text) returns void
language sql security invoker set search_path = ''
as $$ select club_private.invite_club_member(p_club_id, p_email) $$;
create function public.suspend_club_member(p_club_id uuid, p_user_id uuid) returns void
language sql security invoker set search_path = ''
as $$ select club_private.suspend_club_member(p_club_id, p_user_id) $$;

revoke all on function club_private.join_club(uuid), club_private.invite_club_member(uuid, text),
  club_private.suspend_club_member(uuid, uuid), public.join_club(uuid),
  public.invite_club_member(uuid, text), public.suspend_club_member(uuid, uuid)
  from public;
grant execute on function club_private.join_club(uuid), club_private.invite_club_member(uuid, text),
  club_private.suspend_club_member(uuid, uuid), public.join_club(uuid),
  public.invite_club_member(uuid, text), public.suspend_club_member(uuid, uuid)
  to clubmanager_runtime;
