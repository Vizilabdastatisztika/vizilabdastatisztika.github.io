# Vízilabda utánpótlás statisztika

Az MVLSZ IVR nyilvános adataiból (eseménylisták, jegyzőkönyvek) játékos- és csapatstatisztikát készít.
A pontszámítás és az adatforrások leírása: [MODSZERTAN.md](MODSZERTAN.md).

## Futtatás (Python 3.10+, külső csomag nem kell)

```
python vlstat.py --competition 2221 --team "MA-KA Szentes"
python vlstat.py --competition 2221 --team "MA-KA Szentes" --refresh
```

- `--competition`: IVR bajnokság-azonosító. Például 2221 = Telekom Országos Fiú A1 Gyermek, 2219 = Serdülő A1, 2217 = Ifjúsági A1 (2026/27).
- `--team`: a csapatnév része. Az ékezet, a szóköz és a kötőjel nem számít.
- `--refresh`: a már letöltött meccseket is újratölti. Enélkül csak a bajnokság meccslistája frissül, a meccsadatok a gyorsítótárból jönnek.

## Kimenet

A program a bajnokság **összes lezárt meccsét** feldolgozza (a `--team` csak azt dönti el, melyik csapat CSV-i készüljenek el, és melyik csapattal nyíljon meg a kimutatás először).

### `output/<bajnokság>_bajnoksag/` – a teljes bajnokság

| Fájl | Tartalom |
|---|---|
| `kimutatas.html` | **böngészős kimutatás**, dupla kattintással megnyílik (lásd lent) |
| `jatekosok_szezon.csv` | a bajnokság minden játékosának szezon-összesítője, csapattal |
| `validalas.csv` | ahol a számolt érték eltér az IVR hivatalos meccsstatisztikájától (meccs, játékos, mező, számolt, hivatalos) |
| `web/index.html` + `web/data.json` | ugyanez a kimutatás külön adatfájllal, webes közzétételhez |

### `output/<bajnokság>_<csapat>/` – a `--team` csapat részletes CSV-i

| Fájl | Tartalom |
|---|---|
| `meccsek.csv` | meccslista, eredmény, negyedenkénti eredmény, link a PDF jegyzőkönyvre |
| `jatekos_szezon.csv` | játékosonkénti szezon-összesítő: pont, pont/meccs, lövés%, védés%, minden részstatisztika (kapusnál lövéstípusonként is) |
| `jatekos_meccsenkent.csv` | játékos × meccs bontás |
| `csapat_meccsenkent.csv` | csapatstatisztika meccsenként a saját csapatra és az ellenfélre, csapatszintű eseményekkel (időkérés, sarokdobás, labdabirtoklás, sárga lap, kapuscsere) |
| `esemenyek.csv` | a teljes eseménylista olvashatóan: negyed, idő, csapat, sapka, név, esemény, pont, kapus, állás |
| `kimutatas.html` | átirányítás a bajnoksági kimutatásra |

### A kimutatás

- **Csapatválasztó** a fejlécben: bármelyik csapat nézhető, a választást a böngésző megjegyzi.
- **Szezon:** bajnoki tabella (a meccseredményekből számolva, utolsó 5 meccs formája; sorra kattintva csapatot vált), a kiválasztott csapat mutatói meccsről meccsre, negyedek, fejlődés, játékosrangsor.
- **Meccs:** meccsválasztó, eredmény alakulása, csapat-összevetés, minden mutató negyedenként és játékosonként, eseménynapló.
- **Játékos:** csempék és minden mutató meccsről meccsre; gombbal hozzáadható az összehasonlításhoz.
- **Összehasonlítás:** legfeljebb 4 játékos **bármelyik csapatból** (csapat + játékos választóval, vagy kereséssel a bajnokság teljes játékoslistájában). A meccsek a játékos csapatának sorszáma szerint (1., 2., 3. meccs…) kerülnek egymás mellé; a tooltip mutatja az ellenfelet és a dátumot.

A kimutatás sablonja a `dashboard_template.html`, az adatcsomagot a `dashboard.py` készíti. Minden futtatás újragenerálja.

A CSV-k Excelben közvetlenül megnyithatók (`;` elválasztó, UTF-8).

A program minden meccsnél összeveti a saját számítását az IVR hivatalos statisztikájával. Az eltéréseket a `validalas.csv` tartalmazza; ezek jellemzően az IVR összesítő táblájának hibái (lásd [MODSZERTAN.md](MODSZERTAN.md), 4. pont).

## Automatikus frissítés (GitHub Actions + GitHub Pages)

A `.github/workflows/frissites.yml` minden nap 04:00 UTC-kor (és minden `main`-re pusholáskor) lefuttatja a `vlstat.py`-t a GitHub szerverén, és a kimutatást közzéteszi:

**https://langizolihma.github.io/Vizilabda_statisztika/**

- Kézi indítás: a repó **Actions** fülén → „Kimutatás frissítése” → **Run workflow**.
- A bajnokság és a csapat a workflow `env` részében állítható (`COMPETITION`, `TEAM`).
- Az adat nem kerül a repóba, csak a közzétett oldalba. A már letöltött meccseket a GitHub gyorsítótára őrzi, így naponta csak az újakat kéri le.
- Az oldal `noindex` jelölést és `robots.txt`-t kap, hogy a keresők ne listázzák a játékosok nevét.
- Egyszeri beállítás: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- A GitHub 60 nap repó-aktivitás nélkül automatikusan kikapcsolja az ütemezett futást; ilyenkor az Actions fülön egy kattintással újra bekapcsolható.

## Fájlok

- `vlstat.py`: letöltés, számítás, export
- `rules.py`: eseménykódok, statisztikai mezők, pontsúlyok (itt kell módosítani, ha a szabály változik)
- `data/cache/`: letöltött, személyes adatoktól megtisztított meccsadatok (nincs a repóban)
- `.github/workflows/frissites.yml`: napi automatikus frissítés és közzététel
