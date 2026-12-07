-- Edzői felület: hozzáférés-kérelem és jóváhagyás (Supabase / Postgres).
-- Futtatás: Supabase → SQL Editor → New query → beillesztés → Run. Többször is lefuttatható.
--
-- A táblák az `edzoi` sémában vannak, amelyet a webes API nem tesz elérhetővé. A böngésző csak a lenti, `public` sémában lévő
-- függvényeket hívhatja; a jogosultságot ezek ellenőrzik, nem a weboldal.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists edzoi;
revoke all on schema edzoi from public, anon, authenticated;

create table if not exists edzoi.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists edzoi.kerelmek (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  nev           text not null check (char_length(nev) between 3 and 80),
  klub          text not null check (char_length(klub) between 2 and 120),
  indok         text not null check (char_length(indok) between 10 and 1000),
  allapot       text not null default 'fuggoben' check (allapot in ('fuggoben', 'jovahagyva', 'elutasitva', 'visszavonva')),
  elfogadva_at  timestamptz not null default now(),   -- az adatkezelési tájékoztató elfogadása
  letrehozva    timestamptz not null default now(),
  dontve        timestamptz,
  dontotte      uuid references auth.users (id) on delete set null
);

alter table edzoi.admins   enable row level security;
alter table edzoi.kerelmek enable row level security;
revoke all on all tables in schema edzoi from public, anon, authenticated;

-- ---------------------------------------------------------------- belső függvények

-- A bejelentkezett, még létező felhasználó. Az e-mail-cím nincs igazolva (nincs levélküldés), ezért jóváhagyás előtt az adminnak
-- kell meggyőződnie arról, hogy a kérelmet tényleg a megnevezett személy küldte.
create or replace function edzoi.ki() returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where u.id = auth.uid() and u.email is not null
$$;

create or replace function edzoi.admin_e() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from edzoi.admins a where a.user_id = edzoi.ki())
$$;

-- A későbbi lépések (meccsek, meccstervek) ezzel ellenőrzik a hozzáférést.
create or replace function edzoi.jovahagyott_e() returns boolean
language sql stable security definer set search_path = '' as $$
  select edzoi.admin_e()
      or exists (select 1 from edzoi.kerelmek k where k.user_id = edzoi.ki() and k.allapot = 'jovahagyva')
$$;

drop function if exists edzoi.level(text, text, text);   -- korábbi változat levélküldője

revoke all on all functions in schema edzoi from public, anon, authenticated;

-- ---------------------------------------------------------------- a weboldalról hívható függvények

create or replace function public.sajat_allapot() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ervenyes', edzoi.ki() is not null,
    'admin',    edzoi.admin_e(),
    'allapot',  (select k.allapot from edzoi.kerelmek k where k.user_id = edzoi.ki()),
    'nev',      (select k.nev     from edzoi.kerelmek k where k.user_id = edzoi.ki()),
    'klub',     (select k.klub    from edzoi.kerelmek k where k.user_id = edzoi.ki()))
$$;

create or replace function public.kerelem_bekuldes(p_nev text, p_klub text, p_indok text, p_elfogadva boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.ki(); uj uuid;
begin
  if uid is null then raise exception 'nincs_belepve' using errcode = '42501'; end if;
  if p_elfogadva is not true then raise exception 'nincs_elfogadva' using errcode = '22023'; end if;
  insert into edzoi.kerelmek (user_id, nev, klub, indok)
    values (uid, btrim(p_nev), btrim(p_klub), btrim(p_indok))
    on conflict (user_id) do nothing returning user_id into uj;
  if uj is null then raise exception 'mar_van_kerelem' using errcode = '23505'; end if;
end $$;

create or replace function public.admin_kerelmek()
returns table (user_id uuid, email text, nev text, klub text, indok text, allapot text, letrehozva timestamptz, dontve timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not edzoi.admin_e() then raise exception 'nincs_jogosultsag' using errcode = '42501'; end if;
  return query
    select k.user_id, u.email::text, k.nev, k.klub, k.indok, k.allapot, k.letrehozva, k.dontve
    from edzoi.kerelmek k join auth.users u on u.id = k.user_id
    order by (k.allapot = 'fuggoben') desc, k.letrehozva desc;
end $$;

create or replace function public.admin_dontes(p_user uuid, p_allapot text) returns void
language plpgsql security definer set search_path = '' as $$
declare regi text;
begin
  if not edzoi.admin_e() then raise exception 'nincs_jogosultsag' using errcode = '42501'; end if;
  if p_allapot is null or p_allapot not in ('jovahagyva', 'elutasitva', 'visszavonva') then
    raise exception 'hibas_allapot' using errcode = '22023';
  end if;
  select k.allapot into regi from edzoi.kerelmek k where k.user_id = p_user for update;
  if regi is null then raise exception 'nincs_kerelem' using errcode = 'P0002'; end if;
  if regi = p_allapot then return; end if;
  update edzoi.kerelmek k set allapot = p_allapot, dontve = now(), dontotte = edzoi.ki() where k.user_id = p_user;
end $$;

-- Elfelejtett jelszó: új, véletlen jelszót állít be, és egyszer visszaadja. A felhasználó minden eszközön kilép.
create or replace function public.admin_uj_jelszo(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare uj text := encode(extensions.gen_random_bytes(8), 'hex');
begin
  if not edzoi.admin_e() then raise exception 'nincs_jogosultsag' using errcode = '42501'; end if;
  if not exists (select 1 from edzoi.kerelmek k where k.user_id = p_user) then
    raise exception 'nincs_kerelem' using errcode = 'P0002';
  end if;
  update auth.users set encrypted_password = extensions.crypt(uj, extensions.gen_salt('bf', 10)), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user;
  return uj;
end $$;

-- A saját fiók és minden hozzá tartozó adat törlése.
create or replace function public.fiok_torles() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.ki();
begin
  if uid is null then raise exception 'nincs_belepve' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
end $$;

revoke all on function public.sajat_allapot(), public.kerelem_bekuldes(text, text, text, boolean), public.admin_kerelmek(),
  public.admin_dontes(uuid, text), public.admin_uj_jelszo(uuid), public.fiok_torles() from public, anon;
grant execute on function public.sajat_allapot(), public.kerelem_bekuldes(text, text, text, boolean), public.admin_kerelmek(),
  public.admin_dontes(uuid, text), public.admin_uj_jelszo(uuid), public.fiok_torles() to authenticated;
