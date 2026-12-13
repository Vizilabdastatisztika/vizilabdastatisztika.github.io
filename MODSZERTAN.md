# Módszertan – honnan jönnek a statisztikák és hogyan számolódik a pont

*Vizsgálat: 2026. 12. 06., Telekom Országos Fiú A1 Gyermek Bajnokság (IVR id: 2221): MA - KA Szentes részletesen, majd a bajnokság mind a 109 lezárt meccse*

## 1. Adatforrás

Az MVLSZ minden bajnoki adata az **IVR** rendszerben van (ivr.waterpolo.hu). Ebből épül a waterpolo.hu adatbank is. A meccseket a helyszínen a versenybíró **DigiTitkárban** rögzíti, eseményről eseményre. Ebből három dolog készül:

| Forrás | Mit tartalmaz | Használható pontszámításra? |
|---|---|---|
| **PDF jegyzőkönyv** (`match_report_attachment_url`, „MatchReturnData_…pdf”) | keretek, sapkaszámok, gólok (idő, sapka, típus: GA/GE/GT/5/C…), személyi hibák (EF/EC/PF), negyedenkénti eredmény, időkérések, hivatalos személyek | **Nem.** Nincs benne lövéskísérlet, védés, labdaszerzés, gólpassz és kiharcolt kiállítás. |
| **Eseménylista** (`/api/public/games/{id}?include=gameEvents.eventSubType`) | minden esemény időponttal: játékos, kapus, altípus-kód | **Igen**, ez az elsődleges forrás |
| **Hivatalos statisztika** (`/api/public/stats/games/{id}/players`, `/stats/competitions/{id}/players`) | az eseménylistából az IVR által összesített számok és a `points` mező | ellenőrzésre használjuk |

A rendszer az eseménylistából számol, és minden meccsnél összeveti az eredményt a hivatalos statisztikával.

## 2. A pontszám (IVR `points`) képlete

A súlyokat a hivatalos pontértékekből fejtettük vissza lineáris regresszióval:
- 8 bajnokság (OB I férfi/női, ifi/serdülő/gyermek A1 fiú/leány), 2042 játékos-szezon sor;
- MA-KA Szentes 14 meccse, 408 játékos-meccs sor.

**Mindkét adathalmazon 0 az eltérés.** A súlyok kerek számok, és minden korosztályban azonosak.

### Mezőnyjátékos

| Esemény (kód) | Pont |
|---|---:|
| Akciógól (GA), centergól (GC), szabaddobásgól (GF), megúszásgól/ziccer (GT), gól hátrányból | **+1,5** |
| Gól emberelőnyből (GX) | **+1,0** |
| Büntetőgól (GP) | **+0,5** |
| Gólpassz (AS) | **+0,5** |
| Kiharcolt büntető – „büntető róla” (PR) | **+0,7** |
| Kiharcolt kiállítás – „kiállítás róla” (ER) | **+0,3** |
| Labdaszerzés (TA) | **+0,3** |
| Kivédett lövés: akció, center, szabaddobás, előny, hátrány (SA/SC/SF/SX/SH) | **−0,3** |
| Kihagyott (mellé/kapufa) lövés: akció, center, szabaddobás, előny, hátrány (MA/MC/MF/MX/MH) | **−0,4** |
| Kivédett ziccer (ST) | **−0,5** |
| Kihagyott ziccer (MT) | **−0,6** |
| Kihagyott vagy kivédett büntető (MP/SP) | **−0,7** |
| Támadóhiba (TF) | **−0,2** |
| Kiállítás 20 mp mezőnyből vagy centerből (EF/EC) | **−0,3** |
| Büntetőt okozó hiba (PF) | **−0,5** |
| Cserés kiállítás (ES), illetve cserés kiállítás piros lappal (SR), durvaság* | **−1,5** |
| Kiállítás 4 percre, brutalitás (EN)* | **−2,5** |
| Kiállítás büntetővel (EP): a büntető mellé egy másik játékost is kiállítanak | 0 |

### Kapus

| Esemény | Pont |
|---|---:|
| Védés: akció, center, szabaddobás, előny, hátrány | **+0,3** |
| Védett ziccer | **+0,5** |
| Védett büntető | **+0,7** |
| Kapott gól | 0 |

### 0 pontot érő, de rögzített események
Blokk (BR), megnyert sprint / „labdaelhozás” (CS), sarokdobás (CT), labdabirtoklás (PS), sárga és piros lap (YC, RC), kipontozódás (3 személyi hiba), pályán töltött meccs, kezdés.

\* Ritka események: a 4 perces kiállításra 7 sor volt, a cserés kiállításra 58. A súly ezekből jött ki pontosan, de érdemes figyelni rájuk. A „gól hátrányból” kódja a vizsgált meccseken nem fordult elő. A `rules.py`-ban `GH` szerepel feltételezésként, és a program jelez, ha ismeretlen kódot talál.

### Mit jelent ez a gyakorlatban

- **A gól nettó értéke ellenőrizhetően „össze van rakva”.** Egy emberelőnyös gól 1,0 pont, de aki a kiállítást kiharcolta, 0,3-at kap; együtt 1,3. A büntetőgól csak 0,5, mert a büntetőt kiharcoló játékos 0,7-et kap; együtt 1,2. Ha a kiharcoló és a dobó ugyanaz, mindkettőt megkapja.
- **A sikertelen lövés büntet.** 0,3–0,4 pont mínusz, ziccernél 0,5–0,6. Így a sokat, de rossz hatékonysággal lövő játékos pontja alacsony lehet, sőt negatív is.
- **A védekező munka csak részben számít.** A labdaszerzés +0,3 pont, a blokk 0. A kiállítás −0,3 akkor is, ha taktikai volt.
- **A csapat pontja = a játékosok pontjainak összege** (28/28 csapat-meccsen ellenőrizve).
- A pont **meccsenként összeadódik**, és nincs normálva játékpercre. Az IVR nem rögzít pályán töltött időt, így ez nem is lehetséges.

## 3. Statisztikai mezők és eseménykódok megfeleltetése

Összevetés a hivatalos meccsstatisztikával, 408 játékos-meccs soron, 0 eltéréssel:

| Statisztika | Számítás az eseménylistából |
|---|---|
| Gól | GA+GC+GF+GT+GX+GP (+GH) |
| Lövés | összes gól + összes kivédett (S*) + összes kihagyott (M*) |
| Kihagyott lövés (`missed_shots`) | MA+MC+MF+MX+MH+MT (**a kihagyott büntető nem tartozik ide**) |
| Akció / center / szabaddobás / ziccer / előny / hátrány / büntető lövés | a megfelelő G* + S* + M* kód |
| Kiállítás | EF+EC+PF+EP+EN+SR+ES |
| Kiharcolt kiállítás / büntető | ER / PR |
| Gólpassz, labdaszerzés, blokk, támadóhiba | AS, TA, BR, TF |
| Kapus védés / kapott gól | S* illetve G* események, ahol a kapus az esemény `game_goal_keeper_id`-ja |

### Az esemény-sorrendből levezetett mezők (szintén 0 eltéréssel)

| Statisztika | Szabály |
|---|---|
| Sarokdobást hozó lövés | A sarokdobás előtti utolsó lövés ugyanattól a csapattól, ugyanabban a negyedben. Csak kivédett vagy kihagyott lövés számít, büntető nem. Egy lövés egyszer számít. |
| Lövés / gól időkérés után (és ezek emberelőnyös változata) | Az időkérés utáni első érdemi esemény a kérő csapat lövése. Kapuscsere, gólpassz, sarokdobás, negyedvége és a saját labdabirtoklás nem szakítja meg; minden más (pl. labdavesztés, kiállítás) igen. |
| Kipontozódás | Legalább 3 személyi hiba a meccsen (EF+EC+PF+EP+EN+SR+ES) |

### Emberelőny-kihasználás (saját mutató, nem az IVR-é)
Csapatnál: emberelőnyös gól / az ellenfél kiállításai (EF, EC, EP, EN, ES, SR; büntetős hiba és ötösdobás-párbaj nélkül). 2026. 12. 07. előtt a nyilvános kimutatás a „kiállítás róla” (ER) eseményekkel osztott. Azt nem minden kiállításnál rögzítik: az OB I-ben kb. 2%, az országos utánpótlásban 8–16%, néhány kis bajnokságban a kiállítások fele hiányzik, ezért a kihasználás túl magasnak látszott. A nyilvános oldal és az edzői felület most ugyanúgy számol. Játékosnál a nevező a saját emberelőnyös lövései. A játékosok pontja nem változott.

**Kivétel:** ahol a bajnokság kiállításainak legalább 25%-ánál hiányzik az ER esemény, ott a nyilvános kimutatás az eredeti módon, az ER eseményekkel oszt, és nem mutatja az „Emberelőny” sort. Ezt a program bajnokságonként, minden frissítéskor az aktuális adatokból dönti el. Az így számolt érték a valósnál magasabb lehet (ezt az oldal is kiírja), ezért más bajnokságokéval nem vethető össze. 2026. 12. 07-én hat bajnokság ilyen: DVL Gyermek III. és Baby, Észak-Keleti Gyermek III., Gyermek IV. és Baby, Dél-Keleti Baby. Az edzői felület bajnokságait ez nem érinti.

### Csapatszintű események (nincs hozzájuk játékos)
Időkérés (TO), kiharcolt sarokdobás (CT), labdabirtoklás-váltás (PS), sárga lap a kispadnak (YC), kapuscsere (GK). Ezek a csapatstatisztikában szerepelnek. A negyedenkénti eredményt a gólesemények negyedéből számoljuk.

**Ötösdobás-párbaj:** a döntetlen utáni ötösdobások (5. „negyed”) a hivatalos statisztikában a játékos büntetői közé számítanak, és pontot is érnek. Ugyanígy van nálunk is.

Apró eltérés az IVR-ben: a hivatalos `saved_man_down_shots` mező a vizsgált mintában az MH („kihagyott lövés hátrányból”) eseményt számolja a kapusnál. A `saves` összesen és a pont ettől nem változik.

## 4. Korlátok, amikre figyelni kell

1. **A statisztika minősége a versenybírón múlik.** A gól és a kiállítás biztos adat (jegyzőkönyvi). A labdaszerzést, gólpasszt, blokkot és a kivédett/kihagyott megkülönböztetést viszont a DigiTitkár kezelője ítéli meg, és ez helyszínenként eltérhet. A gólpassz-szám például feltűnően alacsony: 34 darab 14 meccsen, mindkét csapatot együtt számolva.
2. **A PDF jegyzőkönyv egymagában nem elég** a pontszámhoz. Csak a gólok és a személyi hibák ellenőrzésére jó.
3. **Személyes adatok.** Az IVR API a játékosoknál (kiskorúak!) e-mailt, születési adatot, orvosi alkalmassági adatot is visszaad. A rendszer ezeket **nem menti**: csak nevet, sapkaszámot és azonosítót tárol.
4. **Az IVR összesítő táblája néha ellentmond a saját eseménylistájának.** A teljes bajnokságon (109 meccs) 89 meccsen minden mező egyezik, 20 meccsen összesen 81 mező tér el (`validalas.csv`). Ellenőrzött példa: a 312053-as meccsen a hivatalos tábla egy szabaddobásgólt az ellenfél azonos sapkaszámú játékosához írt, az eseménylista és a PDF jegyzőkönyv viszont egyezik egymással. A rendszer ezért az eseménylistából számol. Néhány eltérés a levezetett mezők (sarokdobást hozó lövés, időkérés utáni lövés) ritka határeseteiből jön.
5. **A tabella számolt, nem hivatalos.** Az IVR nem ad tabellapontot a meccsekhez (a `home_team_point` mező minden bajnokságban üres), ezért a kimutatás a meccseredményekből számol, **szakaszonként és csoportonként külön** (az IVR `competitionPhase` és `competitionGroup` adata szerint): győzelem 3, ötösdobásos győzelem 2, ötösdobásos vereség 1, vereség 0 pont. A gólarányban csak a rendes játékidő gólja szerepel. Az egyik szakaszból a másikba átvitt pontokat nem számolja, és ha a versenykiírás más pontozást ír elő, a sorrend eltérhet a hivatalostól. Kupa-párosításoknál a „tabella” csak a két csapat mérlegét mutatja.
6. A meccsadat a lezárás után is változhat (pl. `reopened` státusz). Ezért a `--refresh` kapcsolóval időnként újra kell tölteni.

## 5. Az edzői felület javaslatai

A javaslatokat nem nyelvi modell írja, hanem rögzített szabályok adják (`felkeszules.py`: `JELZESEK`, `proba`; `edzoi/javaslat.js`: a szövegek és a feltételek).

1. **Jelzés:** egy csapat értéke legalább 1,5 szórással és 10%-kal eltér a bajnoki átlagtól, legalább 5 meccsből. Darabszámnál (például kapott ziccergól meccsenként) Poisson-, aránynál (például emberelőny-kihasználás) binomiális szórással.
2. **Próba:** a program a nyolc bajnokság minden lejátszott meccse előtt kiszámolja a jelzéseket csak az addigi meccsekből, és megnézi, mi történt a meccsen. Jelzésből csak akkor lesz javaslat, ha legalább 30 eset van rá, és a következő meccs értéke átlagosan legalább 10%-kal ugyanabba az irányba tért el. A próba naponta újraszámolódik, az eredményét minden javaslat mellett kiírjuk.
3. **Játékosjelzések** (legalább 5 meccs, és az utolsó ötből legalább 3): a csapat góljainak legalább 25%-a; a csapat kiharcolt kiállításainak és büntetőinek legalább 25%-a; a meccsek legalább 30%-án elért harmadik személyi hiba.

A 2026. 12. 07-i állapot (583 meccs) néhány eredménye:

| Jelzés | A következő meccs a bajnoki átlaghoz képest | Esetek |
|---|---:|---:|
| sok kapott ziccergól | 2,16-szoros | 87 |
| sok kapott akciógól | 1,30-szoros | 179 |
| sok kapott büntetőgól | 1,33-szoros | 80 |
| magas emberelőny-kihasználás | 1,16-szoros | 101 |
| sok kapott centergól | 0,99-szoros, **nem használjuk** | 83 |
| sok kapott szabaddobásgól | 0,81-szoros, **nem használjuk** | 60 |

A negyedenkénti erősség sem bizonyult tartósnak: a csapatok saját átlagától való eltérés a páros és a páratlan meccseken gyakorlatilag független (r = 0,05), ezért nem készül belőle javaslat.

Korlátok: a bajnoki átlaghoz mért eltérés részben a csapat általános erejét mutatja, nem csak a stílusát; az ellenfelek erejével nem korrigálunk; a hiányzókat a rendszer nem ismeri. A próba azt igazolja, hogy a jelzett eltérés megmarad, azt nem, hogy a tanács követése megnyeri a meccset.

**Terv és valóság:** a meccstervbe átvett javaslat elmenti a csapat akkori átlagát és a bajnoki átlagot. A meccs után ugyanaz a mutató jelenik meg a meccs eseményeiből, az ötösdobás-párbaj nélkül. A program nem ítéli meg, hogy a terv sikerült-e: egy meccs értéke nagyon szór, ezért ezt az edző jelöli.

## 6. Posztok, legerősebb felállás és a Claude-dal írt terv

**Posztok.** A hat szabványos poszt (center, bekk, kapás hátsó, kapás szélső, rosszkéz hátsó, rosszkéz szélső) a szövetségi adatlapról való: az IVR `players?include=position` végpontjából, ugyanabból, amit a waterpolo.hu játékosoldala mutat (`felkeszules.py`, `adatlapok`). Naponta frissül. A válaszból csak a játékos azonosítóját és a posztját őrizzük meg. 2026. 12. 07-én a nyolc edzői bajnokság 1534 játékosának 93%-ánál volt megadva. Kapus az, aki a meccseken véd; ezt az események döntik el.

- **Felnőtt:** az adatlap posztja rögzített. Az edző csak azt adhatja meg, ami ott hiányzik.
- **Utánpótlás:** az adatlap gyakran elavult, ezért az edző mindkét csapatnál átállíthatja.

**Mit mutatnak a számok.** Utánpótlásban, és ahol az adatlapon nincs poszt, az oldal és Claude jelzést kap, ha az események más szerepre utalnak (`POSZTOK`, `posztok`). Ha az edző megadja a posztot, a jelzés eltűnik. Claude azt is megkapja, ha a számok megerősítik az adatlapot, vagy ha a center, illetve a bekk a csapata ilyen eseményeinek 8%-át sem adja („ritkán játszik centerben”, „ritkán fog centert”): több „bekk” közül így derül ki, melyik fogja valóban a centert.

| Jelzés | Amit számol | Feltétel |
|---|---|---|
| centerben játszik | centerlövések és a centert fogó védőtől kiharcolt kiállítások | a csapatáénak legalább 15%-a, legalább 3 |
| ő fogja a centert | kiállítás a center fogásakor (EC) | legalább 15%, legalább 3 |
| sokat lő akcióból (csak Claude kapja meg) | akció- és szabaddobás-lövések | legalább 12%, legalább 8 |

A részesedés csak azokra a meccsekre vonatkozik, amelyeken a játékos szerepelt; egyenlő elosztásnál egy mezőnyjátékosra kb. 8% jutna. Hogy kiről ítélték a kiállítást, azt az ugyanabban a másodpercben rögzített „kiállítás róla” (ER) esemény mondja meg; az EC kiállítások 96–100%-ának van ilyen párja. Próba (`posztproba`, minden frissítéskor újraszámolva): az idény első feléből becsült szerepűek mekkora részt adnak a csapatuk megfelelő eseményeiből a második felében. 2026. 12. 07-én: center 23–46%, a többiek 2–6%; sokat lövők 15–19%, a többiek 4–6%; a centert fogók a fiú és férfi bajnokságokban 16–20%, a többiek 6–7%. A lány és női bajnokságokban ez utóbbi nem megbízható, ezért ott nem jelenik meg.

**Legerősebb felállás** (`felallas`). Az ellenfél összeállítása a meccs előtt nem ismert, ezért a terv mindig a legerősebb hetesével számol: egy kapus és hat mezőnyjátékos. Mérce: meccsei mekkora részén volt kezdő, és meccsenként mennyi IVR-pontot szerez a csapat legjobbjához mérve. Ha nincs köztük center vagy bekk, de a csapatban van, a hatodik helyére ő kerül. Az is benne lehet, aki az utolsó meccseken hiányzott. Próba: minden meccs előtt csak az addigi meccsekből összeállítva a hat mezőnyjátékos 81–92%-a játszott a következő meccsen, 68–81%-uk kezdőként, és ők adták a csapat góljainak és kiharcolt kiállításainak 61–79%-át (bajnokságonként; a center- és bekkcsere nélkül mérve).

**A terv.** A számokat a program válogatja össze, és mindegyik azonosítót kap. Claude név nélkül kapja a játékosokat, és minden pontnál megadja, melyik tényekre épít. Az arányokat és a formát is a program ítéli meg. Egy helyzetből (például emberelőnyből) átlag fölött vagy alatt lő, akinek az aránya legalább 5 százalékponttal eltér a bajnoki átlagtól, legalább 8 lövésből (büntetőnél 4). Jobb vagy gyengébb formában van, akinek az utolsó öt meccsen legalább 10 lövése volt, és az aránya legalább 10 százalékponttal eltér az idei arányától. A terv alatti számokat a program írja ki a saját adatából. Kiesik az a pont, amely nem létező tényre vagy játékosra hivatkozik, és az a mondat, amelyben olyan szám áll, amely nincs a hivatkozott tények között. A következtetéseket a program nem tudja ellenőrizni, azokat az edzőnek kell megítélnie. Azt, hogy az ilyen tervek mennyire válnak be, még nem mértük.

**A beszélgetés.** A kész tervről az edző beszélgethet Claude-dal (`edzoi/chat.js`). Claude ugyanazokat a számokat kapja, a mostani tervet és az eddigi üzeneteket. A játékosok nevét a böngésző küldés előtt azonosítóra cseréli, ragozva és ékezet nélkül is; ha egy név többekre illik, mindegyik jelét elküldi, és Claude visszakérdez. A válaszokra ugyanaz a szűrés érvényes, mint a tervre; szám csak a tényekből vagy az edző üzenetéből maradhat bennük. Claude minden válasznál összefoglalja az edző döntéseit. Az új tervnél ezek erősebbek a számoknál, és tényként hivatkozhatók („Az edző döntése”), ezért a rájuk épülő pont akkor is megmarad, ha szám nem támasztja alá.
