# Edzői felület – beállítás

Regisztráció e-mail-címmel és jelszóval, hozzáférés-kérelem, kézi jóváhagyás az admin oldalon. Levélküldő nem kell. Az oldal csak akkor kerül ki, ha a `config.json` minden mezője ki van töltve.

**Titkos, soha ne kerüljön a repóba vagy üzenetbe:** az adatbázis jelszava, a Supabase „secret” / „service_role” kulcsa, a feltöltő kulcs (`vlf_…`) és az Anthropic API-kulcs (`sk-ant-…`). A repó nyilvános.
**Nyilvános, mehet a `config.json`-ba:** a projekt címe (Project URL) és a „publishable” (régebbi nevén „anon”) kulcs.

## 1. Supabase-projekt

1. supabase.com → **New project**. Régió: **EU**, például Frankfurt (`eu-central-1`). Csomag: Free.
2. **SQL Editor** → New query → a `schema.sql` teljes tartalma → **Run**. Ha a fájl változik, újra le kell futtatni; a meglévő adatok megmaradnak.

## 2. Belépés

**Authentication → Sign In / Providers**:

- **Allow new users to sign up**: bekapcsolva.
- **Email**: bekapcsolva, azon belül a **Confirm email kikapcsolva** (különben a regisztráció levélre várna), a legkisebb jelszóhossz (Minimum password length) **10**.
- Minden más belépési mód kikapcsolva.

## 3. `config.json`

| Mező | Érték |
|---|---|
| `supabase_url` | Project URL, például `https://abcd.supabase.co` |
| `supabase_key` | publishable kulcs (Project Settings → API Keys) |
| `adatkezelo` | az adatkezelő neve; megjelenik az adatkezelési tájékoztatóban |
| `kapcsolat` | nyilvános kapcsolati e-mail-cím; megjelenik a tájékoztatóban és a belépésnél (elfelejtett jelszó) |

Az `adatkezeles.html` szövegét élesítés előtt olvasd át.

## 4. Admin jog

Közzététel után regisztrálj az edzői felületen a saját címeddel (kérelmet nem kell küldened), majd az SQL Editorban:

```sql
insert into edzoi.admins select id from auth.users where email = 'A_TE_CIMED';
```

Az eredmény egy beszúrt sor. Csak akkor futtasd, ha a regisztráció neked sikerült: ha a felület szerint a címeddel már van fiók, azt más hozta létre, és előbb törölni kell (Authentication → Users). Frissítsd az oldalt: a kérelmek listája jelenik meg. Admin jogot csak innen lehet adni, a weboldalról nem.

## 5. Napi feltöltés

A következő meccseket és a csapatszámokat a napi GitHub-futás tölti fel az adatbázisba. Ehhez saját kulcsa van, amellyel csak ezt az egy táblát lehet felülírni: olvasni vagy felhasználót kezelni nem lehet vele.

1. SQL Editor: `select edzoi.uj_feltolto_kulcs();` A kapott `vlf_…` kulcs csak egyszer látszik.
2. GitHub-repó → **Settings → Secrets and variables → Actions → New repository secret**. Név: `EDZOI_FELTOLTO_KULCS`, érték: a kulcs.
3. **Actions → Kimutatás frissítése → Run workflow**.

Kulcscsere: ugyanez újra; a régi kulcs azonnal megszűnik. Ha nincs beállítva kulcs, a feltöltés kimarad, a nyilvános oldal attól még frissül.

## 6. Tervkészítés Claude-dal

A „Terv készítése” gomb és a tervről folyó beszélgetés mögött a `supabase/functions/meccsterv/index.ts` fut a Supabase-ben. Az API-kulcsot csak ez a függvény látja, a böngésző nem.

1. **Kulcs:** platform.claude.com → regisztráció → **Billing**: egyenleg feltöltése, az automatikus utántöltés (auto-reload) **kikapcsolva**. Így legfeljebb a feltöltött összeg fogyhat el. Utána **API Keys → Create Key**. A kulcs csak egyszer látszik.
2. **Adatbázis:** SQL Editor → a `schema.sql` teljes tartalma → **Run**.
3. **Titok:** Supabase → **Edge Functions → Secrets** → név: `ANTHROPIC_API_KEY`, érték: a kulcs → mentés.
4. **Függvény:** **Edge Functions → Deploy a new function → Via Editor**. Név: `meccsterv`. A mintakód helyére az `index.ts` teljes tartalma → **Deploy**.
5. A függvény beállításainál (Details vagy Settings) a **Verify JWT** legyen **kikapcsolva**. A belépést és a jóváhagyást az adatbázis ellenőrzi, még mielőtt a függvény Claude-hoz fordulna.
6. `config.json`: `"claude": true`. Kikapcsolás: `false`; ekkor a tervet az edző maga írja, a többi változatlan.

**Keret:** edzőnként 10 terv 24 óra alatt, összesen 30 terv 24 óra és 200 terv 30 nap alatt (`ai_indit` a `schema.sql`-ben). A beszélgetésben edzőnként 40 üzenet 24 óra alatt, összesen 120 üzenet 24 óra és 600 üzenet 30 nap alatt (`chat_indit`). Egy terv becsült ára 0,1–0,3 dollár, egy üzeneté 0,02–0,15 dollár: az első a drágább, az öt percen belül küldött következők olcsóbbak; a tényleges költség a platform.claude.com oldalon látszik. Ha egy terv nem készül el, az ok a **Edge Functions → meccsterv → Logs** alatt van.

Az `index.ts` módosítása a push-sal nem kerül ki: a 4. lépés szerint újra be kell illeszteni. Ha a `schema.sql` is változott, előbb azt kell lefuttatni, utána jön az `index.ts`, végül a push.

## Használat

- **Jóváhagyás:** az e-mail-címet semmi nem igazolja, bárki bárki nevében regisztrálhat. Jóváhagyás előtt kérdezd meg az illetőt egy általad ismert elérhetőségen, hogy tényleg ő regisztrált-e azzal a címmel.
- **Értesítés nincs:** az új kérelmeket az admin oldalon látod, a döntést az edző belépés után látja.
- **Elfelejtett jelszó:** admin oldal → Jóváhagyva → **Új jelszó**. Egyszer jelenik meg; add át az edzőnek, aki belépés után módosíthatja.
- **Ha te felejted el a jelszavad**, az SQL Editorban (utána töröld a lekérdezést):

  ```sql
  update auth.users set encrypted_password = extensions.crypt('UJ_JELSZO', extensions.gen_salt('bf', 10)) where email = 'A_TE_CIMED';
  ```

## Jó tudni

- Az ingyenes Supabase-projekt kb. egy hét tétlenség után leáll; a Supabase felületén indítható újra.
- A `supabase.js` a `@supabase/supabase-js` 2.120.0 változata, a saját oldalról kiszolgálva.
