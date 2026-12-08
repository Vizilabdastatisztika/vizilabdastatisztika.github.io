# Vízilabda statisztika

Az MVLSZ IVR nyilvános adataiból (eseménylisták, jegyzőkönyvek) játékos- és csapatstatisztikát készít az aktuális szezon **összes bajnokságára**: felnőtt férfi és női, országos utánpótlás (fiú, leány), regionális bajnokságok.
A pontszámítás és az adatforrások leírása: [MODSZERTAN.md](MODSZERTAN.md).

## Futtatás (Python 3.10+, külső csomag nem kell)

```
python vlstat.py                              # az aktuális szezon összes bajnoksága
python vlstat.py --competition 2221 2219      # csak a megadott bajnokságok
python vlstat.py --refresh                    # a már letöltött meccsek újratöltése is
```

- `--competition`: egy vagy több IVR bajnokság-azonosító. Például 2203 = Férfi OB I, 2207 = Női OB I, 2217 / 2219 / 2221 = Fiú Ifjúsági / Serdülő / Gyermek A1 (2026/27). Ha nincs megadva, az aktuális szezon minden olyan bajnoksága, amelyben már van lejátszott meccs.
- `--season`: IVR szezon-azonosító (alapértelmezés: az IVR szerint aktuális szezon).
- `--team` (alapértelmezés: MA-KA Szentes): ahol ez a csapat szerepel, ott elkészülnek a részletes csapat-CSV-k, és a kimutatás vele nyílik meg. A csapatnév része is elég; az ékezet, a szóköz és a kötőjel nem számít.
- `--refresh`: a már letöltött meccseket is újratölti. Enélkül csak a bajnokság meccslistája frissül, a meccsadatok a gyorsítótárból jönnek.

## Kimenet

A program minden bajnokság **összes lezárt meccsét** feldolgozza.

- `output/index.html`: **nyitóoldal**, a bajnokságok jegyzéke kategóriánként, keresővel: egy csapat nevére minden bajnokságot megmutat, amelyben szerepel.
- `output/site/`: a teljes webes változat (ezt teszi közzé a GitHub Pages).

### `output/<bajnokság-id>_bajnoksag/` – bajnokságonként

| Fájl | Tartalom |
|---|---|
| `kimutatas.html` | **böngészős kimutatás**, dupla kattintással megnyílik (lásd lent) |
| `jatekosok_szezon.csv` | a bajnokság minden játékosának szezon-összesítője, csapattal |
| `validalas.csv` | ahol a számolt érték eltér az IVR hivatalos meccsstatisztikájától (meccs, játékos, mező, számolt, hivatalos) |
| `web/index.html` + `web/data.json` | ugyanez a kimutatás külön adatfájllal, webes közzétételhez |

### `output/<bajnokság-id>_<csapat>/` – a `--team` csapat részletes CSV-i (ahol szerepel)

| Fájl | Tartalom |
|---|---|
| `meccsek.csv` | meccslista, eredmény, negyedenkénti eredmény, link a PDF jegyzőkönyvre |
| `jatekos_szezon.csv` | játékosonkénti szezon-összesítő: pont, pont/meccs, lövés%, védés%, minden részstatisztika (kapusnál lövéstípusonként is) |
| `jatekos_meccsenkent.csv` | játékos × meccs bontás |
| `csapat_meccsenkent.csv` | csapatstatisztika meccsenként a saját csapatra és az ellenfélre, csapatszintű eseményekkel (időkérés, sarokdobás, labdabirtoklás, sárga lap, kapuscsere) |
| `esemenyek.csv` | a teljes eseménylista olvashatóan: negyed, idő, csapat, sapka, név, esemény, pont, kapus, állás |
| `kimutatas.html` | átirányítás a bajnoksági kimutatásra |

### A kimutatás

- **Választás:** a bajnokság a jobb felső sarokban, a csapat, a meccs és a játékos a saját címére kattintva váltható. A csapatválasztást a böngésző bajnokságonként megjegyzi; `#csapat-<id>` végű linkkel közvetlenül is megnyitható egy csapat.
- **Világos és sötét mód:** alapból a készülék beállítását követi; a jobb felső gombbal átváltható, és a böngésző megjegyzi.
- **Medence:** minden nézet tetején a legfontosabb ábra. Csapatnál minden meccs egy kapszula: a sárga vége a lőtt, a fehér karikás vége a kapott gól, tehát ha a sárga van felül, az győzelem. Meccsen az előny alakulása gólról gólra, játékosnál a pont meccsenként.
- **Lövéstérkép:** lövések és gólok helyzet szerint (akció, center, emberelőny, büntető…). A helyek jelképesek, mert az IVR csak a lövés típusát rögzíti, a helyét nem.
- **Csapat:** tabella szakaszonként és csoportonként (pl. „Alapszakasz – Észak-kelet”, „Negyeddöntők – 1. párosítás”), a meccseredményekből számolva, utolsó 5 meccs formájával; sorra kattintva csapatot vált. Meccslista; 19 csapatmutató az ellenfelekhez és a bajnoki mezőnyhöz mérve (egy sorra kattintva meccsről meccsre és játékosonként), negyedek, fejlődés, játékostábla.
- **Meccs:** negyedenkénti eredmény, az előny alakulása, a két csapat számai (egy sorra kattintva negyedenként és játékosonként, a szezonátlaghoz mérve), játékostábla, eseménynapló.
- **Játékos:** pont és minden mutató meccsről meccsre, helyezés a csapatban és a bajnokságban; gombbal hozzáadható az összehasonlításhoz.
- **Összehasonlítás:** legfeljebb 4 játékos a bajnokság **bármelyik csapatából** (csapat + játékos választóval, vagy kereséssel a bajnokság teljes játékoslistájában). A meccsek a játékos csapatának sorszáma szerint (1., 2., 3. meccs…) kerülnek egymás mellé; a tooltip mutatja az ellenfelet és a dátumot.

A kimutatás sablonja a `dashboard_template.html`, a nyitóoldalé az `index_template.html`, a fejlécek mozgó vize a `pool.js`, a világos/sötét kapcsoló a `theme.js`, a látogatottság-mérés a `count.js` (mindhárom beépül mindkét sablonba), az adatcsomagot a `dashboard.py` készíti. Minden futtatás újragenerálja.

A CSV-k Excelben közvetlenül megnyithatók (`;` elválasztó, UTF-8).

A program minden meccsnél összeveti a saját számítását az IVR hivatalos statisztikájával. Az eltéréseket a `validalas.csv` tartalmazza; ezek jellemzően az IVR összesítő táblájának hibái (lásd [MODSZERTAN.md](MODSZERTAN.md), 4. pont).

## Automatikus frissítés (GitHub Actions + GitHub Pages)

A `.github/workflows/frissites.yml` minden nap 04:00 UTC-kor (és minden `main`-re pusholáskor) lefuttatja a `vlstat.py`-t a GitHub szerverén, és a kimutatást közzéteszi:

**https://vizilabdastatisztika.github.io/**

- Kézi indítás: a repó **Actions** fülén → „Kimutatás frissítése” → **Run workflow**.
- Mindig az IVR szerint aktuális szezon összes bajnokságát dolgozza fel; az alapértelmezett csapat a workflow `env` részében állítható (`TEAM`).
- Az első futás üres gyorsítótárral kb. egy óra, utána néhány perc.
- Az adat nem kerül a repóba, csak a közzétett oldalba. A már letöltött meccseket a GitHub gyorsítótára őrzi, így naponta csak az újakat kéri le.
- Az oldal `noindex` jelölést és `robots.txt`-t kap, hogy a keresők ne listázzák a játékosok nevét.
- Egyszeri beállítás: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- A GitHub 60 nap repó-aktivitás nélkül automatikusan kikapcsolja az ütemezett futást; ilyenkor az Actions fülön egy kattintással újra bekapcsolható.

## Látogatottság

A közzétett oldal megnyitásait saját számláló méri (`szamlalo/`: Cloudflare Worker és D1 adatbázis, EU-s tárolással). Statisztika, jelszóval: **https://vizilabda-szamlalo.vizilabdastat.workers.dev/** (a felhasználónév bármi lehet).

- Tárolt adat: napi megnyitások bajnokságonként és nézetenként, napi látogatók száma, ebből telefonos, forrásoldalak. Nincs süti, IP-cím, és az sem, hogy melyik csapatot, meccset vagy játékost nézték. A napi látogatókat megkülönböztető kódokat a napi takarítás legfeljebb két nap után törli.
- Telepítés módosítás után: a `szamlalo/` mappában `npx wrangler@4 deploy`.
- Jelszó megadása vagy cseréje: ugyanott `npx wrangler@4 secret put STAT_JELSZO`.
- Mentés: a `/adat.json?nap=400` cím ugyanezzel a jelszóval adja vissza az összesített számokat.

## Edzői felület (belépéssel)

Az `edzoi/` mappa a nyilvános oldal mellett egy belépéshez kötött részt ad (`/edzoi/`): regisztráció és jelszavas belépés, hozzáférés-kérelem, kézi jóváhagyás az admin oldalon. A háttere Supabase; a jogosultságot az adatbázis ellenőrzi (`edzoi/schema.sql`). A jóváhagyott edzők a következő, hivatalosan kiírt meccseket és a két csapat összehasonlítását látják: forma, egymás elleni és közös ellenfelek elleni eredmények, gólok helyzet szerint, 17 mutató a mezőnyhöz mérve, negyedek; kulcsjátékosok, várható keret, két játékos egymás mellett; a játékosok posztja a szövetségi adatlapról és a csapatok legerősebb felállása; szabályalapú javaslatok, mindegyiknél az adat és a próba eredménye ([MODSZERTAN.md](MODSZERTAN.md), 5. és 6. pont). Minden meccshez készíthetnek meccstervet (támadás, védekezés, emberelőny, emberhátrány, ki kit fog, jegyzet). A tervet kérésre Claude írja meg a két csapat számaiból, nevek nélkül (`supabase/functions/meccsterv`), és az edző szabadon átírja, vagy maga írja meg; a terv magától mentődik és nyomtatható, a meccs után pedig a terv mellett látszanak a meccs számai. A tervet a készítője írja; rajta kívül az a jóváhagyott edző olvashatja, akivel megosztja, és az admin (`edzoi/terv.js`). Bajnokságok: OB I, valamint az országos ifjúsági, serdülő és gyermek A1, mindkét ágon. Az adatot a `felkeszules.py` számolja, és a napi futás a védett adatbázisba tölti fel; a nyilvános oldalra nem kerül. Csak akkor kerül ki az oldalra, ha az `edzoi/config.json` ki van töltve. Beállítás: [edzoi/BEALLITAS.md](edzoi/BEALLITAS.md).

## Fájlok

- `vlstat.py`: letöltés, számítás, export
- `rules.py`: eseménykódok, statisztikai mezők, pontsúlyok (itt kell módosítani, ha a szabály változik)
- `edzoi/chat.js`: beszélgetés Claude-dal a tervről, névcsere küldés előtt, új terv a döntésekből
- `supabase/functions/meccsterv/index.ts`: a meccstervet író és a tervről beszélgető Claude-hívás, a válaszok ellenőrzése
- `felkeszules.py`: az edzői felület adatai (következő meccsek, csapat-összehasonlítás) és a feltöltésük
- `data/cache/`: letöltött, személyes adatoktól megtisztított meccsadatok (nincs a repóban)
- `.github/workflows/frissites.yml`: napi automatikus frissítés és közzététel
