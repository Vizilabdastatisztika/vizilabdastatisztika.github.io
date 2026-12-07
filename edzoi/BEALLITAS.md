# Edzői felület – beállítás

Regisztráció e-mail-címmel és jelszóval, hozzáférés-kérelem, kézi jóváhagyás az admin oldalon. Levélküldő nem kell. Az oldal csak akkor kerül ki, ha a `config.json` minden mezője ki van töltve.

**Titkos, soha ne kerüljön a repóba vagy üzenetbe:** az adatbázis jelszava és a Supabase „secret” / „service_role” kulcsa. A repó nyilvános.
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
