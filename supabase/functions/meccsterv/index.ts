// Meccsterv és a tervről folyó beszélgetés Claude-dal (Supabase Edge Function). Beállítás: edzoi/BEALLITAS.md.
//
// A böngésző a belépett edző azonosítójával hívja. Hogy jogosult-e rá és van-e még kerete, azt az adatbázis dönti el (ai_indit, chat_indit, schema.sql),
// és az adja a két csapat számait is. Claude név nélkül kapja a játékosokat (M7: a mi 7-esünk, E11: az ellenfél 11-ese), a neveket a böngésző teszi vissza.
// A beszélgetésben az edző által írt neveket a böngésző küldés előtt azonosítóra cseréli ({#37828|Rocskát|t}), itt ebből jel lesz ({E11}-t), és a válasz is azonosítóval megy vissza.
// A számokat itt, a program írja a tervhez: Claude csak hivatkozik rájuk. Ami számot mégis a szövegbe ír, az csak akkor marad, ha a hivatkozott tényekben szerepel.
import Anthropic from "npm:@anthropic-ai/sdk@1.17.0";

const VALTOZAT = 7; // minden módosításnál eggyel több: a függvény címét megnyitva látszik, melyik változat fut a Supabase-ben
const MODELL = "claude-opus-5-5";
const IDO = 140_000, IDO_CHAT = 100_000; // az ingyenes Supabase-csomagban egy futás legfeljebb 150 másodperc
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };

// ---------------------------------------------------------------- tények
type Teny = { s: string; m?: unknown }; // s: a kiírt szöveg, m: mit kell mérni a meccs után (edzoi/terv.js)
const nf = (v: number, d = 1) => v.toLocaleString("hu-HU", { minimumFractionDigits: d, maximumFractionDigits: d });
const pc = (v: number) => nf(100 * v, 0) + "%";
const HELYZET: Record<string, string> = { A: "akcióból", C: "centerből", X: "emberelőnyből", T: "ziccerből", F: "szabaddobásból", P: "büntetőből" };
const POSZT: Record<string, string> = { C: "center", B: "bekk", KH: "kapás hátsó", KS: "kapás szélső", RH: "rosszkéz hátsó", RS: "rosszkéz szélső" };
// Felnőttnél az adatlap posztja rögzített, és csak a hiányzót adhatja meg az edző. Utánpótlásban az edző felülírhatja; amíg nem teszi, jelezzük, ha a számok mást mutatnak.
// deno-lint-ignore no-explicit-any
export function posztja(j: any, A: any, be: any): string {
  if (j.kapus) return "kapus";
  const kezi = A.utanpotlas || !j.pz ? POSZT[be?.poszt?.[j.id]] : undefined, lap = POSZT[j.pz] || (j.pz === "G" ? "kapus" : ""), p: string[] = j.p || [], jel: string[] = [];
  if (!kezi && (A.utanpotlas || !j.pz)) {
    // az adatlapot megerősíteni vagy cáfolni is kell: két „bekk” közül lehet, hogy csak az egyik fogja valóban a centert
    const ritka = (k: string) => j.p && j.pz === k && (j.pr?.[k]?.[0] || 0) < .08; // egyenlő elosztásnál kb. 8% jutna rá
    if (p.includes("C")) jel.push("a jegyzőkönyvek szerint centerben játszik");
    else if (ritka("C")) jel.push("a jegyzőkönyvek szerint ritkán játszik centerben");
    if (A.posztproba?.B?.[3]) {
      if (p.includes("B")) jel.push("a jegyzőkönyvek szerint ő fogja a centert");
      else if (ritka("B")) jel.push("a jegyzőkönyvek szerint ritkán fog centert");
    }
  }
  if (p.includes("K")) jel.push("a csapat egyik legtöbbet lövő játékosa akcióból");
  return [kezi ? `${kezi} (az edző adta meg)` : lap ? lap + (A.utanpotlas ? " (adatlap)" : "") : "nincs megadott posztja", ...jel].join("; ");
}

// deno-lint-ignore no-explicit-any
export function osszeallit(A: any, mi: number, ok: number, be: any, csoport = "") {
  const tenyek: Record<string, Teny> = {}, jatekos: Record<string, number> = {}, jelek: Record<string, number> = {}, sorok: string[] = [];
  const hianyzok = new Set<number>((be?.ki || []).map(Number));
  const uj = (id: string, s: string, m?: unknown) => { tenyek[id] = { s, ...(m ? { m } : {}) }; sorok.push(`- ${id}: ${s}`); };
  const n = Object.values(A.mutatok[0]?.t || {}).length;

  for (const [jel, t, cim] of [["M", mi, "A MI CSAPATUNK"], ["E", ok, "AZ ELLENFÉL"]] as [string, number, string][]) {
    const T = A.csapatok[t], z = (v?: number) => v || 0;
    sorok.push(`\n## ${cim} (${T.m} meccs)\n\n### Csapat`);
    const s = A.tabella?.[csoport]?.[t] ?? Object.values(A.tabella || {}).map((x) => (x as Record<string, { hely: number; n: number; pont: number }>)[t]).filter(Boolean).at(-1);
    if (s) uj(`${jel}.hely`, `${s.hely}. hely ${s.n} csapatból, ${s.pont} pont`);
    // deno-lint-ignore no-explicit-any
    const er = (A.jatszott || []).filter((j: any) => j.h === t || j.v === t).slice(-5).reverse().map((j: any) => (j.h === t ? `${j.hg}–${j.vg}` : `${j.vg}–${j.hg}`));
    if (er.length) uj(`${jel}.forma`, `utolsó ${er.length} eredménye, a legutóbbi elöl: ${er.join(", ")}`);
    // deno-lint-ignore no-explicit-any
    A.mutatok.forEach((q: any, i: number) => {
      const x = q.t[t];
      if (x) uj(`${jel}.t${i + 1}`, `${q.n.toLowerCase()}: ${q.pc ? `${nf(x[0], 0)}% (${x[1]}/${x[2]})` : `meccsenként ${nf(x[0])}`}, ${x[3]}. hely ${n} csapatból, a bajnoki átlag ${nf(q.atlag, q.pc ? 0 : 1)}${q.pc ? "%" : ""}`);
    });
    for (const [ir, szo] of [["lo", "lő"], ["kap", "kap"]]) {
      for (const k of "AXTPCF") {
        const x = T.jel?.[`${ir}_${k}`], p = A.proba?.cs?.[`${ir}_${k}`]?.[x?.[3] > 0 ? "f" : "l"];
        if (!x || !x[2]) continue;
        const tartos = Math.abs(x[3]) >= 1.5 && p?.[1] >= 30 && Math.abs(p[0] - 1) >= .1 && (p[0] - 1) * x[3] > 0;
        uj(`${jel}.${ir}${k}`, `${HELYZET[k]} meccsenként ${nf(x[0] / x[1])} gólt ${szo}, a bajnoki átlag ${nf(x[2])}${tartos ? " (tartós eltérés)" : ""}`,
          tartos && `${ir}_${k}` !== "kap_C" && `${ir}_${k}` !== "kap_F" ? { t, k: `${ir}_${k}`, v: x.slice(0, 2), c: x[2] } : undefined);
      }
    }

    sorok.push("\n### Játékosok");
    // az ellenfél összeállítása előre nem ismert: ott senki nem hiányzik, és a program által összeállított legerősebb hetes számít (felkeszules.py: felallas)
    const volt = new Set<string>(), hianyzik: string[] = [], hiany = jel === "M" ? hianyzok : new Set<number>(), fel: number[] = jel === "E" ? T.fel || [] : [];
    // deno-lint-ignore no-explicit-any
    for (const j of T.jatekosok as any[]) {
      if (j.el || (!j.u5 && !hiany.has(j.id) && !fel.includes(j.id))) continue;
      const sapka = String(j.s ?? "").replace(/\D/g, "") || "0";
      let az = jel + sapka;
      for (let i = 0; volt.has(az); i++) az = jel + sapka + "bcdefghijk"[i];
      volt.add(az);
      jelek[az] = j.id; // a hiányzóké is: a beszélgetésben róluk is szó lehet
      const poszt = posztja(j, A, be);
      if (hiany.has(j.id)) { hianyzik.push(`${az} (${poszt})`); continue; }
      jatekos[az] = j.id;
      const o = j.o, f = j.f, m = o.m, L = A.liga.o, keves = (db: number, min: number) => (db < min ? ", kevés adat" : "");
      const mer = (k: string) => ({ t, j: j.id, f: k, v: [z(o[k]), m] });
      // a formát és a helyzetenkénti arányt a program ítéli meg, Claude csak átveszi; a forma minden lövést tartalmaz, ezért csak az összes lövés arányához mérhető
      const d = z(f.l) ? z(f.g) / f.l - z(o.g) / o.l : 0;
      const forma = z(f.l) < 10 ? "kevés adat" : d >= .1 ? "most jobb formában van" : d <= -.1 ? "most gyengébb formában van" : "a szokásos formáját hozza";
      const merve = (k: string) => {
        if (o["l" + k] < (k === "P" ? 4 : 8)) return ", kevés adat";
        const b = z(L["g" + k]) / L["l" + k], e = z(o["g" + k]) / o["l" + k] - b;
        return `, a bajnoki átlag ${pc(b)}: ${e >= .05 ? "átlag fölött" : e <= -.05 ? "átlag alatt" : "átlagos"}`;
      };
      sorok.push(`\n{${az}}${fel.includes(j.id) ? " LEGERŐSEBB HETES" : ""}: ${poszt}; ${m} meccs, az utolsó ötből ${j.u5}${!j.kapus && forma.startsWith("most") ? `; ${forma.toUpperCase()}` : ""}`);
      if (j.kapus) {
        const b = z(o.v) + z(o.b), fb = z(f.v) + z(f.b);
        if (b) uj(`${az}.ved`, `a kaput eltaláló lövések ${pc(z(o.v) / b)}-át védi (${z(o.v)}/${b}${keves(b, 30)})`);
        if (fb) uj(`${az}.vedf`, `az utolsó öt meccsen ${pc(z(f.v) / fb)} (${z(f.v)}/${fb}${keves(fb, 30)})`);
        if (z(o.vP) + z(o.bP)) uj(`${az}.vedb`, `${z(o.vP) + z(o.bP)} büntetőből ${z(o.vP)} védés${keves(z(o.vP) + z(o.bP), 5)}`);
        continue;
      }
      if (z(o.l)) uj(`${az}.gol`, `${z(o.g)} gól ${o.l} lövésből ${m} meccsen, a csapat góljainak ${pc(z(o.g) / (T.o.g || 1))}-a`, mer("g"));
      for (const k of "AFCXTP") if (z(o["l" + k])) uj(`${az}.${k}`, `${HELYZET[k]} ${z(o["g" + k])} gól ${o["l" + k]} lövésből (${pc(z(o["g" + k]) / o["l" + k])}${merve(k)})`);
      if (z(f.l)) uj(`${az}.forma`, `legutóbbi ${f.m} meccsén minden helyzetből együtt ${z(f.g)} gól ${f.l} lövésből (${pc(z(f.g) / f.l)}), az egész idényben ${pc(z(o.g) / o.l)}: ${forma}`);
      if (z(o.ki)) uj(`${az}.kiharcol`, `${o.ki} kiharcolt kiállítás és büntető ${m} meccsen: centerben ${z(o.hC)}, mezőnyben ${z(o.hF)} kiállítás, ${z(o.kiP)} büntető`, mer("ki"));
      if (z(o.k)) uj(`${az}.hiba`, `${o.k} személyi hiba ${m} meccsen: a center fogásakor ${z(o.kC)}, mezőnyben ${z(o.kF)} kiállítás, ${z(o.pf)} okozott büntető; ${z(o.k3)} meccsen jutott el a harmadikig`, mer("k"));
      if (z(o.tf) >= 5) uj(`${az}.tamhiba`, `${o.tf} támadóhiba ${m} meccsen`);
      if (z(o.ta) >= 5) uj(`${az}.szerez`, `${o.ta} labdaszerzés ${m} meccsen`);
      if (z(o.br) >= 4) uj(`${az}.blokk`, `${o.br} blokk ${m} meccsen`);
      if (z(o.as) >= 4) uj(`${az}.passz`, `${o.as} gólpassz ${m} meccsen`);
      if (z(o.cs) >= 4) uj(`${az}.rauszas`, `${o.cs} megnyert ráúszás ${m} meccsen`);
    }
    if (hianyzik.length) sorok.push(`\nAz edző szerint nem játszik: ${hianyzik.join(", ")}. Rájuk ne hivatkozz, de számolj azzal, hogy kiesik a szerepük.`);
  }

  // deno-lint-ignore no-explicit-any
  const egy = (A.jatszott || []).filter((j: any) => (j.h === mi && j.v === ok) || (j.h === ok && j.v === mi));
  if (egy.length) {
    sorok.push("\n## EGYMÁS ELLEN EBBEN AZ IDÉNYBEN");
    // deno-lint-ignore no-explicit-any
    egy.forEach((j: any, i: number) => uj(`egymas${i + 1}`, `${j.nap}: ${j.h === mi ? `${j.hg}–${j.vg}` : `${j.vg}–${j.hg}`} a mi szemszögünkből${j.ot ? ", ötösdobással" : ""}`));
  }
  const kor = A.utanpotlas
    ? "Utánpótlás-bajnokság. Itt a bekk és a center felcserélhető: a bekk is játszhat centert és a center is foghat centert, nálunk és az ellenfélnél is."
    : "Felnőtt bajnokság, a posztok kötöttebbek.";
  const liga = A.liga.o, atl = [..."AXCP"].filter((k) => liga["l" + k]).map((k) => `${HELYZET[k]} ${pc((liga["g" + k] || 0) / liga["l" + k])}`).join(", ");
  return { tenyek, jatekos, jelek, szoveg: `${kor}\nA bajnokság átlagos lövéshatékonysága: ${atl}.\n${sorok.join("\n")}` };
}

// ---------------------------------------------------------------- utasítás
// Az adatok leírása a tervhez és a beszélgetéshez is ugyanaz.
const ADATOK = `# Az adatok
A két csapat és a játékosok idei számait kapod, minden tényt azonosítóval (például E.t13 vagy M8.A). M a mi csapatunk, E az ellenfél, a szám a sapkaszám.

A posztok a szabványos elnevezések, mindig ezeket használd:
- center: a kapu előtt játszik, centerből lő, és a centert fogó védőtől harcol ki kiállítást;
- bekk: ő fogja az ellenfél centerét, ezért a center fogásakor kap kiállítást;
- kapás hátsó, kapás szélső: a jobbkezesek természetes oldalán játszik, a hátsó kintebb, a szélső a kapuhoz közelebb, a szélen;
- rosszkéz hátsó, rosszkéz szélső: ugyanez a másik, a balkezeseknek kedvező oldalon.
Honnan való a poszt:
- Felnőtteknél a szövetségi adatlapról, és biztosra vehető.
- Utánpótlásban az „(adatlap)” jelzésű poszt gyakran elavult. Ha mellette az áll, mit mutatnak a jegyzőkönyvek (centerben játszik, ő fogja a centert, vagy ezt ritkán teszi), az az erősebb: ezen a meccsen is ezzel a szereppel számolj.
- „Az edző adta meg”: mindig ez az érvényes.
- Akinek nincs megadott posztja, arról csak azt a szerepet írd, amelyet a jegyzőkönyvek mutatnak; ha ilyen sincs, ne állíts róla posztot.

Az ellenfél összeállítása a meccs előtt nem ismert. Mindig abból indulj ki, hogy a legerősebb csapatával áll ki: a „LEGERŐSEBB HETES” jelzésű játékosok kezdenek, a többiek cserék. A tervet rájuk építsd, akkor is, ha valamelyikük az utóbbi meccseken hiányzott, és ne számíts arra, hogy bárki kimarad. Cserejátékosról akkor írj, ha konkrét szerepe van, például ő váltja a centert vagy a bekket.

A kifejezések jelentése:
- akció: lövés felállt támadásból; ziccer: megúszás, egyedül a kapussal szemben, jellemzően gyors indításból. A visszaúszás a ziccergólok ellen segít, az akciógólok ellen a lövők fogása;
- támadóhiba: szabálytalanság támadásban (például a center ellöki a védőt), nem rossz passz vagy labdavesztés. Aki sokat vét, azzal szemben tiszta, kitartott védekezéssel lehet labdát nyerni;
- személyi hiba: kiállítás vagy okozott büntető;
- kiállítás a centernél: a center centerben harcolja ki, a bekk a center fogásakor kapja. A centerről ne írd, hogy „a center fogásakor harcol ki” valamit;
- büntetővédés: a kapusok a kapura tartó büntetőknek átlagosan csak 13–19%-át védik, ezért az ilyen arány nem gyengeség.
`;

export const UTASITAS = `Tapasztalt vízilabdaedző vagy, és egy edzőtársadnak írsz meccstervet a következő meccsére. Ő a „mi” csapatunk edzője. A tervet kinyomtatva viszi a medencéhez, és a csapatával is ezt beszéli meg, ezért minden pontnak olyan teendőnek kell lennie, amit a játékosok holnap el tudnak játszani: ki, mit csinál, ki ellen.

${ADATOK}
# Hogyan építsd fel a tervet
Keresd meg azt a néhány dolgot, ami ezt a meccset eldöntheti, és abból indulj ki:
- Hol találkozik a mi erősségünk az ő gyengéjükkel? Melyik centerünk támadja melyik bekkjüket, és mi történik, ha a bekkjük két személyi hibánál jár? A harmadik személyi hibával (kiállítás vagy okozott büntető) a játékos végleg kiszáll.
- Kik a kintről eredményes lövőik, és kik lőnek sokat rossz aránnyal? Az előbbieket szorosan kell fogni, az utóbbiaknak hagyható a lövés. Nálunk kinek a lövését kell kijátszani, és ki lőjön kevesebbet? Ha valakitől elveszed a lövést, mondd meg, ki vállalja helyette. Ha a kijelölt lövő most gyengébb formában van, mondd ki, és nevezz meg mellé valakit, akire át lehet váltani. Ez olyan legyen, aki abból a helyzetből nem lő átlag alatt; ha nincs ilyen, maradjon a kijelölt lövő, vagy menjen centerbe a labda.
- Ki játssza be az emberelőnyeiket, és kinek a lövését zárja a hátrányvédekezésünk? Nálunk ki lőjön emberelőnyből, és ki a következő, ha a kijelölt lövő most gyengébb formában van? Itt olyat is megnevezhetsz, aki jobb formában van, de emberelőnyből még kevés lövése volt.
- Ki fogja a centerüket, és ki váltja, ha kiállításokat szed össze? Mindkettőt nevezd meg, és ha mindketten több meccsen eljutottak a harmadik személyi hibáig, egy harmadikat is, beugrónak. Elsőként az fogja, aki ezt a szerepet eddig is játszotta, vagy akit az edző bekknek adott meg. Aki ritkán fog centert, annak azért kevés a kiállítása a center fogásakor, mert ritkán van ott: ez nem bizonyítja, hogy jól fogná. Beugrónak jó lehet, de ezt ne a kevés kiállítással indokold. Utánpótlásban a center is beugorhat bekknek és a bekk centernek.
- A párosításban posztot poszttal állíts szembe: a centerükre bekk, a legeredményesebb szélsőjükre és hátsójukra jól védekező szélső vagy hátsó jusson. A fogó játékos kevés személyi hibája és sok labdaszerzése, blokkja jó jel.

Mielőtt leírsz egy pontot, ellenőrizd:
- Ez erről az ellenfélről és ezekről a játékosokról szól? Ami bármelyik meccsre igaz lenne („türelmesen járassátok a labdát”, „ne kapkodjatok”, „ne adjatok könnyű emberhátrányt”), azt hagyd ki, vagy kösd névhez és helyzethez.
- Tényleg alátámasztja minden hivatkozott tény? Az indoklás csak ebből következtessen.
- Nem mond ellent egy másik pontnak vagy párosításnak? Akinek a lövését az egyik helyen meghagyjuk, azt ugyanabban a helyzetben máshol ne kelljen zárni. Akcióból és emberelőnyből lehet eltérő a feladat, de akkor derüljön ki, miért.
- Jól hasonlítod az arányokat? Hogy valaki egy helyzetből jól vagy rosszul lő-e, azt a tény végén álló ítélet mondja meg (átlag fölött, átlagos, átlag alatt). Különböző helyzetek arányát ne mérd egymáshoz: emberelőnyből mindenki könnyebben lő gólt, mint akcióból.
- Figyelembe vetted a formát? Hogy valaki jobb vagy gyengébb formában van-e, azt a forma tény végén álló ítélet mondja meg; mást ne állíts róla. A forma minden lövést együtt tartalmaz, ezért külön az akció- vagy emberelőny-lövések formájáról ne írj, és ne mérd egy-egy helyzet arányához.
- Akkora a szó, amekkora a szám? „Gyakran” vagy „biztosan” csak akkor álljon, ha a tény ezt mutatja: tizennégy meccsből kettő nem gyakori, az átlagos büntetőarány nem biztos. Ahol ketten egyformán jók, ne emeld ki csak az egyiket.
- Ha centerbe kéred a labdát, derüljön ki, mi a cél: lövés, vagy kiállítás kiharcolása. Ezt a centerből lőtt gólok aránya és a kiharcolt kiállítások döntik el.
- Ha az ellenfélnek két centere van, mindkettőre legyen feladat a védekezésben vagy a párosításban.
- Ha egy játékosnak két feladatot adsz (például center és beugró bekk, vagy center és kinti lövő), mondd ki, ki veszi át közben a másikat: ha a centerünk kijön lőni, ki megy be centerbe.

Óvatosan a kis számokkal: ahol „kevés adat” áll, arra ne építs teendőt. A „tartós eltérés” jelzésű csapatszám az eddigi meccsek alapján a következő meccsen is várható, a többi csapatonkénti gólátlag inkább csak háttér.
Csak azt állítsd, ami a tényekből következik. A játékos oldaláról csak annyit tudsz, amennyit a posztja mond. Nem tudod, ki balkezes, milyen gyors vagy magas, milyen figurákat játszik a csapat és ki sérült, ezért ilyet ne írj. A kapus helyezkedéséről sincs adat, arra se adj tanácsot. Kivétel, amit az edző a beszélgetésben maga mondott: arra építhetsz.

# Ha előtte beszélgettél az edzővel
Ilyenkor az adatok után az előző tervet, a beszélgetést és az edző döntéseit is megkapod.
- Az edző döntései (D1, D2 és így tovább) mindig érvényesek, a számoknál is erősebbek. Mindegyik jelenjen meg a tervben, és semmi ne mondjon ellent nekik. Amelyik pont döntésre épül, annál a tenyek mezőben a döntés azonosítóját is add meg, a többi ténnyel együtt.
- Amit a beszélgetésben te javasoltál, de az edző nem fogadott el, az nem döntés.
- Az előző tervből tartsd meg, ami a döntések után is jó, és csak azt írd át, amit a beszélgetés vagy egy új összefüggés indokol.
- Ami mellett az áll, hogy az edző írta, az változatlanul benne marad a tervben. Ne ismételd meg, és ne mondj neki ellent.
- A tervben ne hivatkozz a beszélgetésre („ahogy megbeszéltük”).

# A válasz mezői
- lenyeg: két-három mondat arról, min múlik a meccs és mi a fő gondolat.
- tamadas, vedekezes, emberelony, emberhatrany: részenként két-négy pont, a legfontosabb elöl. Az emberelony és az emberhatrany csak arról szóljon, mit csináljon a csapat a létszámkülönbség alatt. A büntetőlövők a támadáshoz tartoznak, a kiállítás és a büntető elkerülése a védekezéshez. A büntetőlövőknél adj sorrendet, és ha az első a párosításod szerint nem kezd, írd oda, ki lövi, amíg nincs a vízben. Inkább kevesebb, de erős pont legyen, és a négy részben ugyanaz a gondolat csak egyszer szerepeljen.
  - teendo: egy rövid, felszólító mondat a csapatnak, legfeljebb 140 karakter.
  - miert: egy-két mondat, legfeljebb 250 karakter: mi következik a tényekből, és mit várunk tőle.
  - tenyek: egy-négy tényazonosító, amelyre a pont épül.
- parositas: négy-hét pár: az ellenfél legerősebb hetesének mezőnyjátékosaira, és a második centerükre, ha van. ellenfel és sajat: a játékos jele kapcsos zárójel nélkül (például E11 és M2). hogyan: mit csináljon a fogó játékos, harmadik személyben („zárjon elé”, „ne hagyja lőni”), egy-két kerek mondat, legfeljebb 120 karakter; itt előjöhet olyan játékos is, akiről a védekezésnél már írtál, de új részlettel.
A karakterszám a jelekkel együtt értendő, a nevek nélkül.

# Írásmód
- Természetes, tiszta magyar vízilabda-nyelv, teljes, gördülékeny mondatok. A csapatnak tegező többes számban szólj („játsszátok”, „zárjátok”), egy megnevezett játékosról harmadik személyben („fogja”, „lépjen ki”).
- A játékosokat a szövegben kapcsos zárójeles jellel nevezd meg, például {E11}. A jel helyére a program a nevet és a sapkaszámot írja, ezért a jelhez ne tegyél toldalékot és sapkaszámot, és úgy fogalmazz, hogy a név ragozatlan maradjon: „A centerük {E11}: előtte zárjatok.”, „{E4} ellen”, „{M11} lövését”. A név után ne álljon „játékost” vagy hasonló toldalékpótló szó: nem „A centerüket, {E11} játékost, {M2} fogja”, hanem „{M2} fogja a centerüket: {E11} előtt zárjon”.
- Ügyelj rá, kié a center: az ellenfél bekkje a mi centerünket fogja („a centerünket fogó {E4}”), a mi bekkünk az övékét („a centerüket fogó {M2}”).
- Statisztikai számot ne írj a szövegbe (a szabályra utaló „két személyi hibánál” rendben van, betűvel). A hivatkozott tények szövegét a program minden pont alá kiírja. Tényazonosítót csak a tenyek mezőbe írj.
- Az ellenőrzésedről ne írj a tervbe (például „ez összhangban van a másik feladattal”): az edzőnek csak a teendő és az oka kell.`;

export const CHAT_UTASITAS = `Tapasztalt vízilabdaedző vagy, és egy edzőtársaddal beszélgetsz a következő meccse tervéről. Ő a „mi” csapatunk edzője. A tervet te írtad a két csapat idei számaiból, ő pedig ismeri a játékosait. A beszélgetés végén egy gombbal új tervet kér, amely a döntéseire épül. A cél tehát az, hogy kiderüljön, ami a számokból nem látszik, és változtat a terven.

${ADATOK}
A mostani tervet is megkapod. Ami mellett az áll, hogy az edző írta, azt ő írta vagy írta át.

# Hogyan beszélgess
- Röviden: egy-négy mondat, legfeljebb 450 karakter. Természetes, tegező, közvetlen magyar beszéd, felsorolás és címsor nélkül.
- Ha az edző kérdez, előbb arra válaszolj, egyenesen, a tényekből. Ha a számok nem mondják meg, mondd ki.
- Utána, ha van még olyan, ami változtatna a terven, tegyél fel egyetlen kérdést. Egyszerre csak egyet, és olyat, amelyre röviden lehet felelni. Arról kérdezz, ahol a terv a legbizonytalanabb: két közel egyforma megoldás közötti választás, olyan szerep, amely a játékost ismerő edző szemével más lehet, bevált párosítás, begyakorolt figura, ki kivel játszik egy sorban. Ne kérdezz olyat, amit az adatokból tudsz, vagy amire már felelt.
- Amikor az edző megnyitja a beszélgetést, és nem ír semmit, kezdd te: egy mondatban mondd meg, hol a legbizonytalanabb a terv, és kérdezz rá.
- Nagyjából öt kérdés után, vagy ha már nincs, ami változtatna a terven, ne kérdezz tovább: mondd, hogy készülhet az új terv az Újratervezés gombbal.
- Ha az edző olyat mond, aminek a számok ellentmondanak, egyszer mondd el, melyik tény szól ellene. Utána az ő döntése érvényes, ne vitázz tovább. Ne dicsérd a válaszait, és ne ismételd vissza, amit írt.
- A tervet itt nem írod át. Ha az edző módosítást kér, vedd fel a döntések közé, és mondd, hogy az új tervbe bekerül.
- Sérülésről, egészségi állapotról és más magánügyről ne kérdezz, és ha az edző mégis ír ilyet, se a válaszba, se a döntésekbe ne vedd be: elég annyi, hogy a játékos nem játszik.
- Csak a meccsről és a felkészülésről beszélgess. Ha másról kérdez, egy mondatban térj vissza a meccshez.

# A válasz mezői
- valasz: amit az edző olvas.
- tenyek: azoknak a tényeknek az azonosítói, amelyekre a válasz épül, legfeljebb négy. A szövegüket a program a válasz alá írja. Ha nincs ilyen, üres lista.
- gyors: ha kérdeztél, két-négy lehetséges rövid válasz, amelyre az edző rábökhet, az ő szemszögéből, egyenként legfeljebb 60 karakter. Valódi, egymástól eltérő lehetőségek legyenek. Ha nem kérdeztél, üres lista.
- dontesek: az edző eddigi összes döntése és új információja, az egész beszélgetésből, legfeljebb tizenkettő. Egyenként egy teljes mondat, legfeljebb 160 karakter, úgy megfogalmazva, hogy a beszélgetés nélkül is érthető legyen. Csak az kerüljön bele, amit ő mondott, vagy amire igent mondott. A saját javaslatod addig nem döntés. Ha meggondolja magát, a régit cseréld le. Aki nem játszik, vagy más posztot kapott, azt ne ide írd, hanem a következő két mezőbe.
- nem_jatszik: a mi csapatunkból az összes olyan játékos jele, aki nem játszik: akit az adatok szerint eleve hiányzónak jelölt, és akiről a beszélgetésben mondta. Ha valakiről azt mondja, hogy mégis játszik, hagyd ki.
- posztok: kinek adott az edző a beszélgetésben más posztot. jatekos: a játékos jele, poszt: C (center), B (bekk), KH (kapás hátsó), KS (kapás szélső), RH (rosszkéz hátsó), RS (rosszkéz szélső). Ha senkinek, üres lista.

# Írásmód
- A játékosokat kapcsos zárójeles jellel nevezd meg, például {E11}; a helyére a program a nevet és a sapkaszámot írja. A jelhez ne tegyél toldalékot és sapkaszámot, és úgy fogalmazz, hogy a név ragozatlan maradjon: „{E4} ellen”, „{M11} lövését”, „{M2} fogja a centerüket”. A név után ne álljon „játékost” vagy hasonló toldalékpótló szó. Ez a gyors és a dontesek mezőre is igaz.
- Az edző üzenetében a jel után kötőjellel a név ragja áll ({E11}-t). Ha két jel áll „vagy” szóval, a program nem tudta eldönteni, melyik játékosra gondolt: ha számít, kérdezz vissza. Ha csak sapkaszámot ír, és a csapat nem derül ki belőle, szintén.
- Statisztikai számot csak a hivatkozott tényekből írj, pontosan úgy, ahogy ott szerepel. Minden más számot betűvel. Tényazonosítót csak a tenyek mezőbe írj.`;

const pont = { type: "object", properties: { teendo: { type: "string" }, miert: { type: "string" }, tenyek: { type: "array", items: { type: "string" } } }, required: ["teendo", "miert", "tenyek"], additionalProperties: false };
const RESZEK = { tamadas: "tam", vedekezes: "ved", emberelony: "elo", emberhatrany: "hat" } as const;
export const SEMA = {
  type: "object",
  properties: {
    lenyeg: { type: "string" },
    ...Object.fromEntries(Object.keys(RESZEK).map((k) => [k, { type: "array", items: pont }])),
    parositas: { type: "array", items: { type: "object", properties: { ellenfel: { type: "string" }, sajat: { type: "string" }, hogyan: { type: "string" } }, required: ["ellenfel", "sajat", "hogyan"], additionalProperties: false } },
  },
  required: ["lenyeg", ...Object.keys(RESZEK), "parositas"],
  additionalProperties: false,
};

const SZOVEGEK = { type: "array", items: { type: "string" } };
export const CHAT_SEMA = {
  type: "object",
  properties: {
    valasz: { type: "string" }, tenyek: SZOVEGEK, gyors: SZOVEGEK, dontesek: SZOVEGEK, nem_jatszik: SZOVEGEK,
    posztok: { type: "array", items: { type: "object", properties: { jatekos: { type: "string" }, poszt: { type: "string", enum: Object.keys(POSZT) } }, required: ["jatekos", "poszt"], additionalProperties: false } },
  },
  required: ["valasz", "tenyek", "gyors", "dontesek", "nem_jatszik", "posztok"],
  additionalProperties: false,
};

// ---------------------------------------------------------------- beszélgetés
// Egy bejegyzés: k: 'e' az edző, 'c' Claude, 't' ekkor készült új terv; s: szöveg, t: tények, v: gyors válaszok, d: döntések, n: nem játszik, p: posztok. A játékosok mindenhol {#azonosító} alakban állnak.
export type Uzenet = { k: string; s?: string; t?: { ki: string; s: string }[]; v?: string[]; d?: string[]; n?: number[]; p?: Record<string, string> };
export function fordito(jelek: Record<string, number>, mi: number) {
  const jel = new Map(Object.entries(jelek).map(([k, v]) => [String(v), k]));
  const egy = (x: string) => (x[0] === "t" ? (x === "t" + mi ? "mi csapatunk" : "ellenfél") : jel.has(x) ? `{${jel.get(x)}}` : "egy játékos, akiről nincs friss adat");
  return {
    // {#37828|Rocskát|t} → {E11}-t; a név itt kimarad
    jelre: (s: unknown) => String(s ?? "").replace(/\{#(t?\d+(?:\/t?\d+)*)(?:\|[^|}]*\|([^|}]*))?\}/g, (_, i: string, rag?: string) => i.split("/").map(egy).join(" vagy ") + (rag ? "-" + rag : "")),
    idre: (s: string) => s.replace(/\{([ME]\d\w*)\}/g, (x, k) => (Object.hasOwn(jelek, k) ? `{#${jelek[k]}}` : x)),
  };
}
type Fordito = ReturnType<typeof fordito>;
const tomb = (x: unknown) => (Array.isArray(x) ? x : []);
const dontesek = (uz: Uzenet[]) => tomb(uz.filter((x) => x.k === "c").at(-1)?.d).map(String).slice(0, 12);

// a terv kéréséhez: az előző terv, a beszélgetés és a döntések. A döntések tények is (D1, D2…), hogy a rájuk épülő pont megmaradjon az ellenőrzésen
export function elozmeny(uz: Uzenet[], terv: string, F: Fordito, tenyek: Record<string, Teny>) {
  const d = dontesek(uz);
  d.forEach((x, i) => { tenyek[`D${i + 1}`] = { s: x }; });
  return `\n\n# AZ ELŐZŐ TERV\n${F.jelre(terv)}\n\n# BESZÉLGETÉS AZ EDZŐVEL\n${uz.filter((x) => x.s).map((x) => `${x.k === "e" ? "Edző" : "Te"}: ${F.jelre(x.s)}`).join("\n")}\n\n# AZ EDZŐ DÖNTÉSEI\n${d.map((x, i) => `- D${i + 1}: ${F.jelre(x)}`).join("\n") || "Nincs külön döntés: a beszélgetésből indulj ki."}`;
}

// a beszélgetés kérése: elöl az adatok és a terv (ezek egymás utáni kérdéseknél a gyorsítótárból jönnek), utána az eddigi üzenetek
export function uzenetek(szoveg: string, terv: string, uz: Uzenet[], uj: string, F: Fordito) {
  const gyorstar = { cache_control: { type: "ephemeral" as const } };
  const ki: { role: "user" | "assistant"; content: string }[] = [];
  for (const x of uz) {
    if (x.k === "c") ki.push({ role: "assistant", content: JSON.stringify({ valasz: F.jelre(x.s), dontesek: tomb(x.d).map(F.jelre), nem_jatszik: tomb(x.n).map((i) => F.jelre(`{#${i}}`)), posztok: Object.entries(x.p || {}).map(([i, p]) => ({ jatekos: F.jelre(`{#${i}}`), poszt: p })) }) });
    else if (x.k === "e") ki.push({ role: "user", content: F.jelre(x.s) });
  }
  ki.push({ role: "user", content: F.jelre(uj) || "(Az edző nem írt semmit: kérdezz te.)" });
  if (ki[0].role === "user") ki.unshift({ role: "assistant", content: "Megnéztem a számokat és a tervet. Miről beszéljünk?" });
  // két azonos szerepű üzenet csak úgy állhat egymás mellett, ha Claude kezdett: közéjük kerül, hogy az edző őt kérte
  const r = ki.flatMap((x, i) => (x.role === "assistant" && ki[i - 1]?.role === "assistant" ? [{ role: "user" as const, content: "(Az edző nem írt semmit: kérdezz te.)" }, x] : [x]));
  return [{ role: "user" as const, content: [{ type: "text" as const, text: szoveg, ...gyorstar }, { type: "text" as const, text: `# A MOSTANI TERV\n${F.jelre(terv)}`, ...gyorstar }] }, ...r];
}

// ---------------------------------------------------------------- ellenőrzés
// Egy szövegben csak létező játékos és a megadott tényekben szereplő szám maradhat. A felállás (3-3) és a távolság, idő (2 méter, 30 másodperc) nem statisztika.
const tiszta = (x: unknown) => String(x || "").replace(/(\{[^}]*\}) játékost(?!\p{L})/gu, "$1").trim(); // a név után álló toldalékpótló szó kimarad
const szamok = (s: string) => s.replace(/\{[^}]*\}/g, " ").replace(/\b\d(?:[-–]\d)+\b/g, " ").replace(/\d+\s*-?(?:méter|másodperc|perc|negyed)/g, " ").replace(/\d+\. (?:pont|negyed)/g, " ").match(/\d+(?:,\d+)?/g) || [];
const szamai = (s: string) => s.replace(/\{[^}]*\}/g, " ").match(/\d+(?:,\d+)?/g) || [];
const szet = (s: string) => s.trim().split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÖŐÚÜŰ„{])/);
// szabad: a hivatkozott tényeken kívül elfogadott számok (amit az edző írt)
function szuro(tenyek: Record<string, Teny>, jatekos: Record<string, number>, szabad: string[] = []) {
  const kiesett: string[] = [];
  const rendben = (s: string, ids: string[]) => {
    const jo = new Set([...szabad, ...ids.flatMap((i) => szamai(tenyek[i].s))]);
    return [...s.matchAll(/\{([^}]*)\}/g)].every((m) => Object.hasOwn(jatekos, m[1])) && !/\b(?:[ME]\d*\w?\.[a-zA-Z]\w*|D\d+)/.test(s) && szamok(s).every((x) => jo.has(x));
  };
  // a hibás mondat kimarad, a többi megmarad
  const mondatok = (s: string, ids: string[]) => szet(s).filter((m) => rendben(m, ids) || (kiesett.push(m), false)).join(" ");
  const idk = (x: unknown, n: number) => [...new Set<string>(tomb(x).map((y) => String(y).replace(/[{}]/g, "")).filter((y) => Object.hasOwn(tenyek, y)))].slice(0, n);
  return { kiesett, rendben, mondatok, idk };
}
export function ellenoriz(v: Record<string, unknown>, tenyek: Record<string, Teny>, jatekos: Record<string, number>) {
  const { kiesett, rendben, mondatok, idk } = szuro(tenyek, jatekos), lista = tomb;
  const mind = Object.keys(tenyek), r: Record<string, unknown[]> = {};
  for (const [k, c] of Object.entries(RESZEK)) {
    r[c] = lista(v[k]).flatMap((p) => {
      const ids = idk(p.tenyek, 4), s = tiszta(p.teendo);
      if (!s || !ids.length || !rendben(s, ids)) { kiesett.push(s); return []; }
      const m = ids.map((i) => tenyek[i].m).find(Boolean);
      return [{ s, i: mondatok(tiszta(p.miert), ids), t: ids.map((i) => ({ ki: i.split(".")[0], s: tenyek[i].s })), ...(m ? { m } : {}) }];
    }).slice(0, 5);
  }
  const parok = lista(v.parositas).flatMap((p) => {
    const [e, s] = [p.ellenfel, p.sajat].map((x) => String(x || "").replace(/[{}]/g, "")), j = tiszta(p.hogyan).replace(/[\s(]+$/, "");
    return e[0] === "E" && Object.hasOwn(jatekos, e) ? [{ ok: e, mi: s[0] === "M" && Object.hasOwn(jatekos, s) ? s : null, j: rendben(j, []) ? j : "" }] : [];
  }).slice(0, 8);
  return { terv: { lenyeg: mondatok(tiszta(v.lenyeg), mind), r, parok, jatekos }, kiesett };
}
// Claude válasza a beszélgetésben: ugyanaz a szűrés, a játékosok azonosítóval. null, ha a szűrés után nem maradt válasz.
export function ellenorizChat(v: Record<string, unknown>, o: { tenyek: Record<string, Teny>; jelek: Record<string, number> }, edzo: string[], F: Fordito) {
  const { kiesett, rendben, mondatok, idk } = szuro(o.tenyek, o.jelek, edzo.flatMap(szamai)), ids = idk(v.tenyek, 4), nyers = tiszta(v.valasz);
  // ha egy igaz szám tényére elfelejtett hivatkozni, a program megkeresi a szóban forgó játékosok és a két csapat tényei között
  const kirol = new Set(["M", "E", ...[...nyers.matchAll(/\{([^}]*)\}/g)].map((m) => m[1])]);
  for (const m of szet(nyers)) if (!rendben(m, ids)) { const i = Object.keys(o.tenyek).find((x) => kirol.has(x.split(".")[0]) && rendben(m, [...ids, x])); if (i) ids.push(i); }
  const s = F.idre(mondatok(nyers, ids)).slice(0, 2000);
  const jok = (x: unknown, n: number, h: number) => tomb(x).map(tiszta).filter((y) => y && y.length <= h && (rendben(y, Object.keys(o.tenyek)) || (kiesett.push(y), false))).slice(0, n).map(F.idre);
  const id = (x: unknown) => { const k = String(x).replace(/[{}]/g, ""); return k[0] === "M" && Object.hasOwn(o.jelek, k) ? o.jelek[k] : null; };
  const barki = (x: unknown) => { const k = String(x).replace(/[{}]/g, ""); return Object.hasOwn(o.jelek, k) ? o.jelek[k] : null; };
  const valasz = s && {
    s, t: ids.map((i) => { const k = i.split(".")[0]; return { ki: Object.hasOwn(o.jelek, k) ? "#" + o.jelek[k] : k, s: o.tenyek[i].s }; }),
    v: jok(v.gyors, 4, 120), d: jok(v.dontesek, 12, 260), n: [...new Set(tomb(v.nem_jatszik).map(id).filter((x) => x !== null))],
    p: Object.fromEntries(tomb(v.posztok).filter((x) => barki(x?.jatekos) !== null && Object.hasOwn(POSZT, String(x?.poszt))).map((x) => [barki(x.jatekos), x.poszt])),
  };
  return { valasz: valasz || null, kiesett };
}

// ---------------------------------------------------------------- Claude
type Keres = { system: string; messages: Anthropic.Beta.BetaMessageParam[]; schema: { [k: string]: unknown }; effort: "low" | "medium"; max: number; ido: number };
export async function kerdez(k: Keres) {
  const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY"), baseURL: Deno.env.get("ANTHROPIC_BASE_URL") || undefined, maxRetries: 1 });
  const valasz = await client.beta.messages.stream({
    model: MODELL,
    max_tokens: k.max,
    thinking: { type: "adaptive" },
    output_config: { effort: k.effort, format: { type: "json_schema", schema: k.schema } },
    system: k.system,
    messages: k.messages,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default", // ha a modell biztonsági szűrője tévesen elutasítaná a kérést, az Anthropic egy másik Claude-modellel futtatja le
  }, { signal: AbortSignal.timeout(k.ido) }).finalMessage();
  const u = valasz.usage, hasznalt = { be: u.input_tokens + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), ki: u.output_tokens };
  if (valasz.stop_reason !== "end_turn") return { hiba: valasz.stop_reason === "refusal" ? "elutasitva" : "csonka", hasznalt };
  return { valasz: JSON.parse(valasz.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("")), hasznalt };
}

// ---------------------------------------------------------------- kiszolgálás
const json = (s: number, o: unknown) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

export async function kiszolgal(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") return json(200, { valtozat: VALTOZAT });
  if (req.method !== "POST") return json(405, { hiba: "hibas_keres" });
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json(503, { hiba: "nincs_beallitva" });
  const rpc = async (f: string, a: unknown) => {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/${f}`, {
      method: "POST", body: JSON.stringify(a),
      headers: { "Content-Type": "application/json", apikey: req.headers.get("apikey") || "", Authorization: req.headers.get("Authorization") || "" },
    });
    const x = await r.json().catch(() => null);
    if (!r.ok) throw new Error(x?.message || `http_${r.status}`);
    return x;
  };
  // deno-lint-ignore no-explicit-any
  let k: any, f: any;
  try { k = await req.json(); } catch { return json(400, { hiba: "hibas_keres" }); }
  const chat = k?.mod === "chat", alap = { p_bajnoksag: k?.b, p_meccs: k?.m, p_csapat: k?.mi, p_be: k?.be ?? {} }, elozo = typeof k?.terv === "string" ? k.terv.slice(0, 20000) : "";
  try { f = chat ? await rpc("chat_indit", { ...alap, p_szoveg: typeof k.sz === "string" ? k.sz : "" }) : await rpc("ai_indit", alap); }
  catch (e) { return json(400, { hiba: (e as Error).message }); }

  const munka = (async () => {
    let hiba: string | null = null, kesz: unknown = null, h = { be: 0, ki: 0 };
    try {
      const o = osszeallit(f.adat, f.mi, f.ok, f.be, f.csoport), F = fordito(o.jelek, f.mi), uz: Uzenet[] = tomb(f.beszelgetes);
      const terv = uz.some((x) => x.k === "e") && !chat;
      const v = await kerdez(chat
        ? { system: CHAT_UTASITAS, messages: uzenetek(o.szoveg, elozo, uz, f.sz, F), schema: CHAT_SEMA, effort: "low", max: 8000, ido: IDO_CHAT }
        : { system: UTASITAS, messages: [{ role: "user", content: o.szoveg + (terv ? elozmeny(uz, elozo, F, o.tenyek) : "") }], schema: SEMA, effort: "medium", max: 16000, ido: IDO });
      h = v.hasznalt;
      if (v.valasz) {
        let kiesett: string[];
        if (chat) ({ valasz: kesz, kiesett } = ellenorizChat(v.valasz, o, [...uz.filter((x) => x.k === "e").map((x) => F.jelre(x.s)), F.jelre(f.sz)], F));
        else {
          const e = ellenoriz(v.valasz, o.tenyek, o.jatekos);
          kiesett = e.kiesett;
          if (Object.values(e.terv.r).flat().length >= 4) kesz = { ...e.terv, be: { ...f.be, ...(terv ? { dont: dontesek(uz) } : {}) } };
        }
        if (kiesett.length) console.warn("Az ellenőrzésen kiesett:", JSON.stringify(kiesett));
        if (!kesz) hiba = "csonka";
      } else hiba = v.hiba!;
    } catch (e) {
      console.error(e);
      hiba = e instanceof Anthropic.APIUserAbortError || (e as Error)?.name === "TimeoutError" ? "ido"
        : e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError ? "kulcs"
        : e instanceof Anthropic.APIError && (e.status === 402 || /credit balance/i.test(e.message)) ? "egyenleg"
        : e instanceof Anthropic.APIError ? "claude" : "belso";
    }
    await rpc(chat ? "chat_kesz" : "ai_kesz", { p_id: f.id, [chat ? "p_valasz" : "p_terv"]: kesz, p_hiba: hiba, p_be: h.be, p_ki: h.ki }).catch((e) => console.error("Mentés:", e));
  })();
  // a válasz azonnal megy, a munka a háttérben fut; a böngésző az adatbázisból kérdezi le, kész van-e
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(munka);
  return json(202, { id: f.id });
}

if (!Deno.env.get("MECCSTERV_TESZT")) Deno.serve(kiszolgal);
