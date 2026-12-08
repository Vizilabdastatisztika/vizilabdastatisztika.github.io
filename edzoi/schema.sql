-- Edzői felület: hozzáférés-kérelem, jóváhagyás, meccsadatok, meccstervek (Supabase / Postgres).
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

-- A következő meccsek és a csapatok számai bajnokságonként. Naponta felülírja a GitHub-futás (felkeszules.py).
create table if not exists edzoi.bajnoksagok (
  id        integer primary key,
  sorrend   integer not null,
  nev       text not null,
  meccsek   jsonb not null,
  adat      jsonb not null,
  frissitve timestamptz not null
);

-- Lejátszott meccsenként a két csapat és a játékosok számai, a terv és a valóság összevetéséhez.
alter table edzoi.bajnoksagok add column if not exists szamok jsonb not null default '{}';

-- Meccstervek. A készítő írja; olvashatja, akivel megosztotta (jóváhagyott felhasználó), és az admin minden tervet.
create table if not exists edzoi.tervek (
  id         uuid primary key default gen_random_uuid(),
  tulaj      uuid not null references auth.users (id) on delete cascade,
  meccs      integer not null,
  meccsadat  jsonb not null,            -- a meccs kiírása a mentéskor: lejátszás után már nincs a következő meccsek között
  adat       jsonb not null,
  valtozat   integer not null default 1,
  letrehozva timestamptz not null default now(),
  modositva  timestamptz not null default now(),
  unique (tulaj, meccs)
);

create table if not exists edzoi.megosztasok (
  terv  uuid not null references edzoi.tervek (id) on delete cascade,
  kivel uuid not null references auth.users (id) on delete cascade,
  mikor timestamptz not null default now(),
  primary key (terv, kivel)
);
create index if not exists megosztasok_kivel on edzoi.megosztasok (kivel);

-- Claude-dal készített tervek futásai. A kész terv csak addig marad itt, amíg a böngésző át nem teszi a meccstervbe; a sor a keret számolásához kell.
create table if not exists edzoi.ai_futasok (
  id       uuid primary key default gen_random_uuid(),
  tulaj    uuid not null references auth.users (id) on delete cascade,
  meccs    integer not null,
  csapat   integer not null,
  be       jsonb not null,               -- az edző kiegészítése: hiányzók és posztok
  allapot  text not null default 'fut' check (allapot in ('fut', 'kesz', 'hiba', 'atveve')),
  hiba     text,
  terv     jsonb,
  token_be integer,
  token_ki integer,
  kezdve   timestamptz not null default now(),
  vege     timestamptz
);
create index if not exists ai_futasok_tulaj on edzoi.ai_futasok (tulaj, kezdve);
-- terv: egy teljes meccsterv; chat: egy válasz a tervről folyó beszélgetésben
alter table edzoi.ai_futasok add column if not exists fajta text not null default 'terv' check (fajta in ('terv', 'chat'));

-- Beszélgetés Claude-dal egy meccs tervéről. Csak az edző kapja vissza. Üzenetek: k = 'e' az edző, 'c' Claude, 't' ekkor készült belőle új terv.
create table if not exists edzoi.beszelgetesek (
  tulaj     uuid not null references auth.users (id) on delete cascade,
  meccs     integer not null,
  csapat    integer not null,
  uzenetek  jsonb not null default '[]',
  modositva timestamptz not null default now(),
  primary key (tulaj, meccs)
);

-- A feltöltéshez használt kulcs lenyomata (legfeljebb egy sor). Ezzel a kulccsal csak a fenti táblát lehet felülírni.
create table if not exists edzoi.feltolto (
  egy        boolean primary key default true check (egy),
  lenyomat   bytea not null,
  letrehozva timestamptz not null default now()
);

alter table edzoi.admins      enable row level security;
alter table edzoi.kerelmek    enable row level security;
alter table edzoi.bajnoksagok enable row level security;
alter table edzoi.feltolto    enable row level security;
alter table edzoi.tervek      enable row level security;
alter table edzoi.megosztasok enable row level security;
alter table edzoi.ai_futasok  enable row level security;
alter table edzoi.beszelgetesek enable row level security;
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

-- A belépett, jóváhagyott felhasználó; különben hiba.
create or replace function edzoi.edzo() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not edzoi.jovahagyott_e() then raise exception 'nincs_jogosultsag' using errcode = '42501'; end if;
  return edzoi.ki();
end $$;

drop function if exists edzoi.level(text, text, text);   -- korábbi változat levélküldője

-- Új feltöltő kulcs; a régi ezzel megszűnik. Csak az SQL Editorból hívható: select edzoi.uj_feltolto_kulcs();
create or replace function edzoi.uj_feltolto_kulcs() returns text
language plpgsql security definer set search_path = '' as $$
declare uj text := 'vlf_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into edzoi.feltolto (lenyomat) values (extensions.digest(uj, 'sha256'))
    on conflict (egy) do update set lenyomat = excluded.lenyomat, letrehozva = now();
  return uj;
end $$;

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

-- A következő meccsek minden bajnokságból, csak jóváhagyott felhasználónak.
create or replace function public.edzoi_meccsek()
returns table (id integer, nev text, meccsek jsonb, frissitve timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not edzoi.jovahagyott_e() then raise exception 'nincs_jogosultsag' using errcode = '42501'; end if;
  return query select b.id, b.nev, b.meccsek, b.frissitve from edzoi.bajnoksagok b order by b.sorrend;
end $$;

-- Egy bajnokság csapatainak számai, csak jóváhagyott felhasználónak.
create or replace function public.edzoi_bajnoksag(p_id integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not edzoi.jovahagyott_e() then raise exception 'nincs_jogosultsag' using errcode = '42501'; end if;
  return (select b.adat from edzoi.bajnoksagok b where b.id = p_id);
end $$;

-- A napi futás ezzel tölti fel az adatokat. Belépés nélkül hívható, de csak érvényes feltöltő kulccsal működik.
create or replace function public.edzoi_feltoltes(p_kulcs text, p_adat jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; mikor timestamptz;
begin
  if p_kulcs is null or not exists (select 1 from edzoi.feltolto f where f.lenyomat = extensions.digest(p_kulcs, 'sha256')) then
    raise exception 'hibas_kulcs' using errcode = '42501';
  end if;
  if jsonb_typeof(p_adat -> 'bajnoksagok') is distinct from 'array' or jsonb_array_length(p_adat -> 'bajnoksagok') = 0 then
    raise exception 'ures_adat' using errcode = '22023';
  end if;
  mikor := (p_adat ->> 'frissitve')::timestamptz;
  insert into edzoi.bajnoksagok as b (id, sorrend, nev, meccsek, adat, szamok, frissitve)
    select (x ->> 'id')::integer, i, x ->> 'nev', x -> 'meccsek', x -> 'adat', coalesce(x -> 'szamok', '{}'), mikor
    from jsonb_array_elements(p_adat -> 'bajnoksagok') with ordinality e (x, i)
    on conflict (id) do update set sorrend = excluded.sorrend, nev = excluded.nev, meccsek = excluded.meccsek, adat = excluded.adat,
      szamok = excluded.szamok, frissitve = excluded.frissitve;
  get diagnostics n = row_count;
  delete from edzoi.bajnoksagok b where not exists (select 1 from jsonb_array_elements(p_adat -> 'bajnoksagok') x where (x ->> 'id')::integer = b.id);
  return n;
end $$;

-- Egy lejátszott meccs számai; null, ha még nincs lejátszva vagy feldolgozva.
create or replace function public.edzoi_meccsszam(p_bajnoksag integer, p_meccs integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform edzoi.edzo();
  return (select b.szamok -> p_meccs::text from edzoi.bajnoksagok b where b.id = p_bajnoksag);
end $$;

-- ---------------------------------------------------------------- meccstervek

-- A saját és a velem megosztott tervek, adminnak minden terv, tartalom nélkül. velem: meg van-e osztva velem.
create or replace function public.tervek() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); adm boolean := edzoi.admin_e();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'sajat', t.tulaj = uid, 'tulaj', coalesce(k.nev, 'az oldal fejlesztője'), 'klub', case when adm then k.klub end,
      'velem', exists (select 1 from edzoi.megosztasok m where m.terv = t.id and m.kivel = uid), 'meccs', t.meccsadat, 'modositva', t.modositva,
      'megosztva', case when adm or t.tulaj = uid then (select count(*) from edzoi.megosztasok m where m.terv = t.id) end) order by t.meccsadat ->> 'ido' desc, t.id)
    from edzoi.tervek t left join edzoi.kerelmek k on k.user_id = t.tulaj
    where adm or t.tulaj = uid or exists (select 1 from edzoi.megosztasok m where m.terv = t.id and m.kivel = uid)), '[]');
end $$;

-- Egy terv: azonosító szerint (saját vagy velem megosztott, adminnak bármelyik), vagy a saját tervem egy meccshez. Null, ha nincs ilyen.
create or replace function public.terv(p_id uuid, p_meccs integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); adm boolean := edzoi.admin_e();
begin
  return (select jsonb_build_object('id', t.id, 'sajat', t.tulaj = uid, 'tulaj', coalesce(k.nev, 'az oldal fejlesztője'), 'klub', case when adm then k.klub end,
      'velem', exists (select 1 from edzoi.megosztasok m where m.terv = t.id and m.kivel = uid), 'meccs', t.meccsadat,
      'adat', t.adat, 'valtozat', t.valtozat, 'modositva', t.modositva,
      'megosztva', case when adm or t.tulaj = uid then coalesce((
        select jsonb_agg(jsonb_build_object('id', m.kivel, 'nev', coalesce(mk.nev, 'az oldal fejlesztője'), 'klub', mk.klub) order by m.mikor)
        from edzoi.megosztasok m left join edzoi.kerelmek mk on mk.user_id = m.kivel where m.terv = t.id), '[]') end)
    from edzoi.tervek t left join edzoi.kerelmek k on k.user_id = t.tulaj
    where case when p_id is null then t.tulaj = uid and t.meccs = p_meccs
      else t.id = p_id and (adm or t.tulaj = uid or exists (select 1 from edzoi.megosztasok m where m.terv = t.id and m.kivel = uid)) end);
end $$;

-- Mentés. p_valtozat: 0 új tervnél, különben a megnyitott változat; ha közben máshol is mentettek, hibát ad, és semmit nem ír felül.
create or replace function public.terv_mentes(p_bajnoksag integer, p_meccs integer, p_adat jsonb, p_valtozat integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); ma jsonb; r record;
begin
  if jsonb_typeof(p_adat) is distinct from 'object' or octet_length(p_adat::text) > 60000 then raise exception 'hibas_terv' using errcode = '22023'; end if;
  select x || jsonb_build_object('b', b.id, 'bn', b.nev) into ma
    from edzoi.bajnoksagok b, jsonb_array_elements(b.meccsek) x where b.id = p_bajnoksag and (x ->> 'id')::integer = p_meccs;
  if p_valtozat = 0 then
    if ma is null then raise exception 'nincs_meccs' using errcode = 'P0002'; end if;
    if (select count(*) from edzoi.tervek t where t.tulaj = uid) >= 500 then raise exception 'sok_terv' using errcode = '54000'; end if;
    insert into edzoi.tervek (tulaj, meccs, meccsadat, adat) values (uid, p_meccs, ma, p_adat)
      on conflict (tulaj, meccs) do nothing returning id, valtozat into r;
  else
    update edzoi.tervek t set adat = p_adat, meccsadat = coalesce(ma, t.meccsadat), valtozat = t.valtozat + 1, modositva = now()
      where t.tulaj = uid and t.meccs = p_meccs and t.valtozat = p_valtozat returning t.id, t.valtozat into r;
  end if;
  if r.id is null then raise exception 'kozben_valtozott' using errcode = 'PT409'; end if;
  return jsonb_build_object('id', r.id, 'valtozat', r.valtozat);
end $$;

create or replace function public.terv_torles(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); mid integer;
begin
  delete from edzoi.tervek t where t.id = p_id and t.tulaj = uid returning t.meccs into mid;
  if mid is null then raise exception 'nincs_terv' using errcode = 'P0002'; end if;
  perform public.chat_torles(mid);
end $$;

-- Megosztás egy jóváhagyott felhasználóval, e-mail-cím alapján. Nem regisztrált és nem jóváhagyott címre ugyanaz a hiba.
create or replace function public.terv_megosztas(p_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); cel uuid;
begin
  if not exists (select 1 from edzoi.tervek t where t.id = p_id and t.tulaj = uid) then raise exception 'nincs_terv' using errcode = 'P0002'; end if;
  select u.id into cel from auth.users u where lower(u.email) = lower(btrim(p_email))
    and (exists (select 1 from edzoi.admins a where a.user_id = u.id) or exists (select 1 from edzoi.kerelmek k where k.user_id = u.id and k.allapot = 'jovahagyva'));
  if cel is null then raise exception 'nincs_ilyen_edzo' using errcode = 'P0002'; end if;
  if cel = uid then raise exception 'sajat_cim' using errcode = '22023'; end if;
  insert into edzoi.megosztasok (terv, kivel) values (p_id, cel) on conflict do nothing;
end $$;

-- Megosztás visszavonása (a készítő), vagy a velem megosztott terv levétele a listámról (a címzett).
create or replace function public.terv_megosztas_vissza(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo();
begin
  delete from edzoi.megosztasok m where m.terv = p_id and m.kivel = coalesce(p_user, uid)
    and (m.kivel = uid or exists (select 1 from edzoi.tervek t where t.id = p_id and t.tulaj = uid));
end $$;

-- ---------------------------------------------------------------- terv Claude-dal (supabase/functions/meccsterv)

-- A meccs és a két csapat számai Claude-nak: a tervhez és a beszélgetéshez ugyanaz.
create or replace function edzoi.ai_alap(p_bajnoksag integer, p_meccs integer, p_csapat integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m jsonb; a jsonb; ok integer;
begin
  select x, b.adat into m, a from edzoi.bajnoksagok b, jsonb_array_elements(b.meccsek) x where b.id = p_bajnoksag and (x ->> 'id')::integer = p_meccs;
  if m is null or p_csapat is null or p_csapat not in ((m ->> 'h')::integer, (m ->> 'v')::integer) then raise exception 'nincs_meccs' using errcode = 'P0002'; end if;
  ok := case when p_csapat = (m ->> 'h')::integer then (m ->> 'v')::integer else (m ->> 'h')::integer end;
  if coalesce((a #>> array['csapatok', p_csapat::text, 'm'])::integer, 0) < 3 or coalesce((a #>> array['csapatok', ok::text, 'm'])::integer, 0) < 3 then
    raise exception 'keves_meccs' using errcode = '22023';
  end if;
  return jsonb_build_object('mi', p_csapat, 'ok', ok, 'csoport', m ->> 'cs',
    'adat', (a - 'csapatok' - 'jeldef') || jsonb_build_object('csapatok', jsonb_build_object(p_csapat::text, a #> array['csapatok', p_csapat::text], ok::text, a #> array['csapatok', ok::text])));
end $$;

-- Az edző beállításaiból csak játékosazonosító és a megadott posztok maradnak, szabad szöveg nem.
create or replace function edzoi.ai_be(p_be jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if octet_length(p_be::text) > 5000 then raise exception 'hibas_keres' using errcode = '22023'; end if;
  return jsonb_build_object(
    'ki', coalesce((select jsonb_agg(x) from jsonb_array_elements(case when jsonb_typeof(p_be -> 'ki') = 'array' then p_be -> 'ki' else '[]' end) x where jsonb_typeof(x) = 'number'), '[]'),
    'poszt', coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each_text(case when jsonb_typeof(p_be -> 'poszt') = 'object' then p_be -> 'poszt' else '{}' end) e
      where e.key ~ '^[0-9]{1,9}$' and e.value in ('C', 'B', 'KH', 'KS', 'RH', 'RS')), '{}'));
end $$;

-- Egyszerre egy kérés futhat edzőnként: a terv négy, a válasz három perc után számít félbemaradtnak.
create or replace function edzoi.ai_fut(p_uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select f.fajta from edzoi.ai_futasok f where f.tulaj = p_uid and f.allapot = 'fut'
    and f.kezdve > now() - case when f.fajta = 'chat' then interval '3 minutes' else interval '4 minutes' end order by f.kezdve desc limit 1
$$;
revoke all on function edzoi.ai_alap(integer, integer, integer), edzoi.ai_be(jsonb), edzoi.ai_fut(uuid) from public;

-- Egy terv elindítása: ellenőrzi a jogosultságot és a keretet, és visszaadja a két csapat számait. A meccsterv függvény hívja, a belépett edző nevében.
-- Keret: edzőnként 10 terv 24 óra alatt; összesen 30 terv 24 óra és 200 terv 30 nap alatt. A sikertelen futás is számít, mert az is pénzbe kerülhet.
-- Ha a p_be-ben chat: true áll, a terv a beszélgetés alapján készül, ezért azt is visszaadja.
create or replace function public.ai_indit(p_bajnoksag integer, p_meccs integer, p_csapat integer, p_be jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); alap jsonb; be jsonb; chat boolean := coalesce(p_be -> 'chat' = 'true', false); fid uuid;
begin
  alap := edzoi.ai_alap(p_bajnoksag, p_meccs, p_csapat);
  be := edzoi.ai_be(p_be);
  perform pg_advisory_xact_lock(72051);   -- egyszerre egy indítás számolja a keretet
  if edzoi.ai_fut(uid) is not null then raise exception 'mar_keszul' using errcode = '54000'; end if;
  if (select count(*) from edzoi.ai_futasok f where f.tulaj = uid and f.fajta = 'terv' and f.kezdve > now() - interval '24 hours') >= 10 then raise exception 'napi_keret' using errcode = '54000'; end if;
  if (select count(*) from edzoi.ai_futasok f where f.fajta = 'terv' and f.kezdve > now() - interval '24 hours') >= 30
    or (select count(*) from edzoi.ai_futasok f where f.fajta = 'terv' and f.kezdve > now() - interval '30 days') >= 200 then raise exception 'kozos_keret' using errcode = '54000'; end if;
  update edzoi.ai_futasok f set terv = null, be = '{}' where f.tulaj = uid and f.meccs = p_meccs;
  insert into edzoi.ai_futasok (tulaj, meccs, csapat, be) values (uid, p_meccs, p_csapat, be || case when chat then '{"chat": true}' else '{}' end::jsonb) returning id into fid;
  return alap || jsonb_build_object('id', fid, 'be', be, 'beszelgetes',
    case when chat then (select c.uzenetek from edzoi.beszelgetesek c where c.tulaj = uid and c.meccs = p_meccs and c.csapat = p_csapat) end);
end $$;

-- A futás eredménye. Az edző csak a saját, éppen futó kérését zárhatja le; ez a saját tervébe kerül, amelyet egyébként is szabadon ír.
create or replace function public.ai_kesz(p_id uuid, p_terv jsonb, p_hiba text, p_be integer, p_ki integer) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); r record;
begin
  if octet_length(p_terv::text) > 60000 then raise exception 'hibas_terv' using errcode = '22023'; end if;
  update edzoi.ai_futasok f set allapot = case when p_terv is null then 'hiba' else 'kesz' end, terv = p_terv, hiba = left(p_hiba, 40), token_be = p_be, token_ki = p_ki, vege = now()
    where f.id = p_id and f.tulaj = uid and f.fajta = 'terv' and f.allapot = 'fut' returning f.meccs, f.be into r;
  if p_terv is not null and r.be ? 'chat' then
    update edzoi.beszelgetesek c set uzenetek = c.uzenetek || jsonb_build_array(jsonb_build_object('k', 't', 'i', now())), modositva = now() where c.tulaj = uid and c.meccs = r.meccs;
  end if;
end $$;

-- A saját legutóbbi futásom egy meccshez; null, ha nincs, vagy már átkerült a tervbe. Négy perc után a félbemaradt futás hibának számít.
create or replace function public.ai_allapot(p_meccs integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo();
begin
  return (select case when f.allapot <> 'atveve' then jsonb_build_object('id', f.id, 'csapat', f.csapat, 'kezdve', f.kezdve, 'terv', f.terv,
      'allapot', case when f.allapot = 'fut' and f.kezdve <= now() - interval '4 minutes' then 'hiba' else f.allapot end,
      'hiba', case when f.allapot = 'fut' and f.kezdve <= now() - interval '4 minutes' then 'ido' else f.hiba end) end
    from edzoi.ai_futasok f where f.tulaj = uid and f.meccs = p_meccs and f.fajta = 'terv' order by f.kezdve desc limit 1);
end $$;

-- A terv bekerült a meccstervbe (vagy a hibát látta az edző): a példányra itt már nincs szükség.
create or replace function public.ai_atveve(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo();
begin
  update edzoi.ai_futasok f set allapot = 'atveve', terv = null, be = '{}' where f.id = p_id and f.tulaj = uid and f.fajta = 'terv' and f.allapot <> 'fut';
end $$;

-- Egy kérdés Claude-nak a tervről. p_szoveg: az edző üzenete (a játékosok azonosítóval, a böngésző cseréli le a neveket); üres, ha Claude kezdi a kérdezést.
-- Keret: edzőnként 40 üzenet 24 óra alatt; összesen 120 üzenet 24 óra és 600 üzenet 30 nap alatt; egy beszélgetésben 60 bejegyzés.
create or replace function public.chat_indit(p_bajnoksag integer, p_meccs integer, p_csapat integer, p_be jsonb, p_szoveg text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); alap jsonb; be jsonb; sz text := btrim(coalesce(p_szoveg, '')); uz jsonb; fid uuid; fut text;
begin
  alap := edzoi.ai_alap(p_bajnoksag, p_meccs, p_csapat);
  be := edzoi.ai_be(p_be);
  if char_length(sz) > 3000 then raise exception 'hosszu_uzenet' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(72051);
  fut := edzoi.ai_fut(uid);
  if fut is not null then raise exception '%', case fut when 'chat' then 'mar_valaszol' else 'mar_keszul' end using errcode = '54000'; end if;
  if (select count(*) from edzoi.ai_futasok f where f.tulaj = uid and f.fajta = 'chat' and f.kezdve > now() - interval '24 hours') >= 40 then raise exception 'napi_uzenet' using errcode = '54000'; end if;
  if (select count(*) from edzoi.ai_futasok f where f.fajta = 'chat' and f.kezdve > now() - interval '24 hours') >= 120
    or (select count(*) from edzoi.ai_futasok f where f.fajta = 'chat' and f.kezdve > now() - interval '30 days') >= 600 then raise exception 'kozos_keret' using errcode = '54000'; end if;
  select c.uzenetek into uz from edzoi.beszelgetesek c where c.tulaj = uid and c.meccs = p_meccs and c.csapat = p_csapat;
  if jsonb_array_length(uz) >= 60 then raise exception 'sok_uzenet' using errcode = '54000'; end if;
  update edzoi.ai_futasok f set be = '{}' where f.tulaj = uid and f.meccs = p_meccs and f.fajta = 'chat';
  insert into edzoi.ai_futasok (tulaj, meccs, csapat, be, fajta) values (uid, p_meccs, p_csapat, jsonb_build_object('sz', sz), 'chat') returning id into fid;
  return alap || jsonb_build_object('id', fid, 'be', be, 'sz', sz, 'beszelgetes', coalesce(uz, '[]'));
end $$;

-- Claude válasza: az edző kérdésével együtt kerül a beszélgetésbe. Hibánál semmi nem kerül bele, a kérdés újra elküldhető.
create or replace function public.chat_kesz(p_id uuid, p_valasz jsonb, p_hiba text, p_be integer, p_ki integer) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); r record; uj jsonb;
begin
  if octet_length(p_valasz::text) > 20000 then raise exception 'hibas_keres' using errcode = '22023'; end if;
  select f.meccs, f.csapat, f.be ->> 'sz' as sz into r from edzoi.ai_futasok f where f.id = p_id and f.tulaj = uid and f.fajta = 'chat' and f.allapot = 'fut' for update;
  if not found then return; end if;
  update edzoi.ai_futasok f set allapot = case when p_valasz is null then 'hiba' else 'atveve' end, hiba = left(p_hiba, 40), be = case when p_valasz is null then f.be else '{}' end,
    token_be = p_be, token_ki = p_ki, vege = now() where f.id = p_id;
  if p_valasz is null then return; end if;
  uj := case when r.sz <> '' then jsonb_build_array(jsonb_build_object('k', 'e', 's', r.sz)) else '[]' end || jsonb_build_array(p_valasz || '{"k": "c"}');
  insert into edzoi.beszelgetesek as c (tulaj, meccs, csapat, uzenetek) values (uid, r.meccs, r.csapat, uj)
    on conflict (tulaj, meccs) do update set uzenetek = case when c.csapat = excluded.csapat then c.uzenetek else '[]' end || excluded.uzenetek, csapat = excluded.csapat, modositva = now();
end $$;

-- A saját beszélgetésem egy meccsről; fut: a kérdés, amelyre most készül a válasz; hiba: a legutóbbi kérdésre tíz percen belül nem jött válasz.
create or replace function public.beszelgetes(p_meccs integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo(); f record; c record; regi boolean;
begin
  select * into c from edzoi.beszelgetesek b where b.tulaj = uid and b.meccs = p_meccs;
  select * into f from edzoi.ai_futasok a where a.tulaj = uid and a.meccs = p_meccs and a.fajta = 'chat' and a.kezdve > now() - interval '10 minutes' order by a.kezdve desc limit 1;
  regi := f.kezdve <= now() - interval '3 minutes';
  return jsonb_build_object('csapat', c.csapat, 'uzenetek', coalesce(c.uzenetek, '[]'),
    'fut', case when f.allapot = 'fut' and not regi then jsonb_build_object('sz', f.be ->> 'sz', 'csapat', f.csapat) end,
    'hiba', case when f.allapot = 'hiba' then coalesce(f.hiba, 'belso') when f.allapot = 'fut' and regi then 'ido' end, 'sz', case when f.allapot in ('fut', 'hiba') then f.be ->> 'sz' end);
end $$;

create or replace function public.chat_torles(p_meccs integer) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := edzoi.edzo();
begin
  delete from edzoi.beszelgetesek c where c.tulaj = uid and c.meccs = p_meccs;
  update edzoi.ai_futasok f set allapot = 'atveve', be = '{}' where f.tulaj = uid and f.meccs = p_meccs and f.fajta = 'chat';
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
  public.admin_dontes(uuid, text), public.admin_uj_jelszo(uuid), public.fiok_torles(),
  public.edzoi_meccsek(), public.edzoi_bajnoksag(integer), public.edzoi_meccsszam(integer, integer), public.tervek(), public.terv(uuid, integer),
  public.terv_mentes(integer, integer, jsonb, integer), public.terv_torles(uuid), public.terv_megosztas(uuid, text), public.terv_megosztas_vissza(uuid, uuid),
  public.ai_indit(integer, integer, integer, jsonb), public.ai_kesz(uuid, jsonb, text, integer, integer), public.ai_allapot(integer), public.ai_atveve(uuid),
  public.chat_indit(integer, integer, integer, jsonb, text), public.chat_kesz(uuid, jsonb, text, integer, integer), public.beszelgetes(integer), public.chat_torles(integer) from public, anon;
grant execute on function public.sajat_allapot(), public.kerelem_bekuldes(text, text, text, boolean), public.admin_kerelmek(),
  public.admin_dontes(uuid, text), public.admin_uj_jelszo(uuid), public.fiok_torles(),
  public.edzoi_meccsek(), public.edzoi_bajnoksag(integer), public.edzoi_meccsszam(integer, integer), public.tervek(), public.terv(uuid, integer),
  public.terv_mentes(integer, integer, jsonb, integer), public.terv_torles(uuid), public.terv_megosztas(uuid, text), public.terv_megosztas_vissza(uuid, uuid),
  public.ai_indit(integer, integer, integer, jsonb), public.ai_kesz(uuid, jsonb, text, integer, integer), public.ai_allapot(integer), public.ai_atveve(uuid),
  public.chat_indit(integer, integer, integer, jsonb, text), public.chat_kesz(uuid, jsonb, text, integer, integer), public.beszelgetes(integer), public.chat_torles(integer) to authenticated;

revoke all on function public.edzoi_feltoltes(text, jsonb) from public, authenticated;
grant execute on function public.edzoi_feltoltes(text, jsonb) to anon;
