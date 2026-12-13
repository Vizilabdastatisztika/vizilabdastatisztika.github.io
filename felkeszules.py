"""
Az edzői felület adatai: a következő, hivatalosan kiírt meccsek és a csapatok összehasonlításához szükséges számok.

A vlstat.py bajnokságonként meghívja a csomag() függvényt, az eredmény az output/edzoi/adat.json. Ez nem kerül a nyilvános oldalra:
a napi futás a védett adatbázisba tölti fel, ahonnan csak a jóváhagyott edzők olvashatják (edzoi/schema.sql).

    python felkeszules.py      # feltöltés; a kulcs az EDZOI_FELTOLTO_KULCS környezeti változóban (lásd edzoi/BEALLITAS.md)
"""
import json
import math
import os
import re
import sys
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ADAT = ROOT / "output" / "edzoi" / "adat.json"

# Felnőtt OB I, valamint az országos ifjúsági, serdülő és gyermek A1 (fiú és leány). Névre szűr, mert az azonosító szezononként változik.
BAJNOKSAGOK = re.compile(r"\bOB I\. |^(?=.*\bOrszágos\b)(?=.*\bA1\b)(?=.*(Ifjúsági|Serdülő|Gyermek))")

TIPUSOK = {"A": "Akció", "C": "Center", "X": "Emberelőny", "T": "Ziccer", "F": "Szabaddobás", "P": "Büntető", "H": "Emberhátrány"}
KIALLITAS = ("EF", "EC", "EP", "EN", "ES", "SR")
EGYEB = {"AS": "as", "TA": "ta", "BR": "br", "TF": "tf", "CS": "cs", "PF": "pf"}

# Mutatók: (csoport, név, számláló, nevező, melyik a jobb, magyarázat). "o" = a csapat, "p" = az ellenfelei a csapat meccsein.
# Nevező nélkül meccsenkénti átlag, nevezővel arány. 1: a több a jobb, -1: a kevesebb.
# Az emberelőnyök száma az ellenfél kiállításaiból jön (jegyzőkönyvi adat), mert a „kiállítás róla” esemény az utánpótlásban kb. 10%-ban hiányzik.
MUTATOK = [
    ("Támadás", "Lőtt gól", "o.g", (), 1, ""),
    ("Támadás", "Lövés", "o.l", (), 1, ""),
    ("Támadás", "Lövéshatékonyság", "o.g", ("o.l",), 1, "Gól az összes lövésből, büntetővel együtt."),
    ("Támadás", "Gólpassz", "o.as", (), 1, ""),
    ("Védekezés", "Kapott gól", "p.g", (), -1, ""),
    ("Védekezés", "Ellenfél lövései", "p.l", (), -1, ""),
    ("Védekezés", "Védési arány", "p.v", ("p.v", "p.g"), 1, "Védés a kaput eltaláló lövésekből."),
    ("Védekezés", "Labdaszerzés", "o.ta", (), 1, ""),
    ("Védekezés", "Blokk", "o.br", (), 1, ""),
    ("Emberelőny és emberhátrány", "Emberelőny", "p.k", (), 1, "Az ellenfél kiállításai."),
    ("Emberelőny és emberhátrány", "Emberelőny-kihasználás", "o.gX", ("p.k",), 1, "Emberelőnyös gól az emberelőnyökből."),
    ("Emberelőny és emberhátrány", "Kiállítás", "o.k", (), -1, "A csapat játékosai ellen ítélt kiállítások."),
    ("Emberelőny és emberhátrány", "Kapott gól emberhátrányban", "p.gX", ("o.k",), -1, "Az ellenfél emberelőnyös góljai a csapat kiállításaiból."),
    ("Büntető és labdabiztonság", "Kiharcolt büntető", "p.pf", (), 1, ""),
    ("Büntető és labdabiztonság", "Okozott büntető", "o.pf", (), -1, ""),
    ("Büntető és labdabiztonság", "Támadóhiba", "o.tf", (), -1, ""),
    ("Büntető és labdabiztonság", "Megnyert ráúszás", "o.cs", (), 1, ""),
]


# Jelzések: miben tér el egy csapat a bajnoki átlagtól annyira, hogy az várhatóan a következő meccsen is látszik. (számláló, nevező), mint fent.
JELZESEK = {
    **{"kap_" + k: ("p.g" + k, ()) for k in "AXTPCF"}, **{"lo_" + k: ("o.g" + k, ()) for k in "AXTPCF"},
    "kiall": ("o.k", ()), "kihar": ("p.k", ()), "okbunt": ("o.pf", ()), "kihbunt": ("p.pf", ()), "szerzes": ("o.ta", ()),
    "kapus": ("p.g", ("p.g", "p.v")), "elony": ("o.gX", ("p.k",)), "hatrany": ("p.gX", ("o.k",)),
}
# Posztok a szövetségi adatlapról (IVR players/position, ugyanez látszik a waterpolo.hu játékosoldalán)
ADATLAP = {"center": "C", "bekk": "B", "kapás hátsó": "KH", "kapás szélső": "KS", "rosszkéz hátsó": "RH", "rosszkéz szélső": "RS", "kapus": "G"}
POSZTFAJL = ROOT / "data" / "cache" / "posztok.json"
# Szerep az események alapján: az utánpótlásban az adatlap gyakran elavult, ezért jelezzük, ha a számok mást mutatnak. C: centerben játszik, B: a centert fogja, K: sokat lő kintről.
# Mihez: (számlálók, legkisebb részesedés a csapatéból azokon a meccseken, ahol játszott, legkevesebb esemény). Egyenlő elosztásnál egy játékosra kb. 8% jutna.
POSZTOK = {"C": (("hC", "lC"), .15, 3), "B": (("kC",), .15, 3), "K": (("lA", "lF"), .12, 8)}
KUSZOB = 1.5      # ennyi szórásnyi eltéréstől jelzés
MIN_MECCS = 5     # ennyi meccs alatt nincs jelzés


def kell(comp) -> bool:
    return bool(BAJNOKSAGOK.search(comp["name"]))


def rovid(nev: str) -> str:
    """Csapatnév listákba; ugyanaz a rövidítés, mint a dashboard_template.html-ben."""
    s = re.sub(r"\s+", " ", re.sub(r"\s+-\s+", "-", nev.strip()))
    s = re.sub(r", ?Mar\S+$", "", re.sub(r"-Goodwill.*$", "", s))
    s = re.sub(r" (Nonprofit )?kft\.?$", "", s, flags=re.I)
    s = re.sub(r" Vízilabda (Sport ?egyesület|Sport Club)$", "", s, flags=re.I)
    s = re.sub(r" (Sport ?egyesület|Sport Club|Waterpolo|Vízilabda)$", "", s, flags=re.I)
    return re.sub(r"^Budapesti Honvéd( Sportegyesület)?", "Honvéd", s)


def csoport(g) -> str:
    return " – ".join(x for x in (g.get("phase"), g.get("group")) if x) or "Bajnokság"


def szamol(events):
    """Csapatonkénti számok egy meccs eseményeiből, az ötösdobás-párbaj nélkül."""
    c = defaultdict(Counter)
    for e in events:
        code, t, p = e["code"] or "", c[e["team_id"]], e["period"] or 0
        if p > 4:
            continue
        if code in EGYEB:
            t[EGYEB[code]] += 1
        elif code in KIALLITAS:
            t["k"] += 1
        elif len(code) == 2 and code[0] in "GSM" and code[1] in TIPUSOK:
            t["l"] += 1
            t["l" + code[1]] += 1
            if code[0] == "S":
                t["v"] += 1
            elif code[0] == "G":
                t["g"] += 1
                t["g" + code[1]] += 1
                t[f"q{p}"] += 1
    return c


def tabella(jatszott):
    """Csoportonként: győzelem 3, ötösdobással 2, ötösdobásos vereség és döntetlen 1 pont. Ugyanaz a szabály, mint a nyilvános kimutatásban."""
    cs = defaultdict(lambda: defaultdict(Counter))
    for j in jatszott:
        for t, gf, ga, rf, ra in ((j["h"], j["hg"], j["vg"], *j["rendes"]), (j["v"], j["vg"], j["hg"], *j["rendes"][::-1])):
            s = cs[j["cs"]][t]
            r = "d" if gf == ga else ("ogy" if j["ot"] else "gy") if gf > ga else ("ov" if j["ot"] else "ve")
            s.update({"m": 1, r: 1, "lg": rf, "kg": ra, "pont": {"gy": 3, "ogy": 2, "d": 1, "ov": 1, "ve": 0}[r]})
    ki = {}
    for nev, sorok in cs.items():
        rend = sorted(sorok.items(), key=lambda x: (-x[1]["pont"], x[1]["kg"] - x[1]["lg"], -x[1]["lg"], x[0]))
        ki[nev] = {str(t): {"hely": i, "n": len(rend), **{k: s[k] for k in ("m", "gy", "ogy", "d", "ov", "ve", "lg", "kg", "pont")}}
                   for i, (t, s) in enumerate(rend, 1)}
    return ki


def mutatok(csapatok):
    """Mutatónként a bajnoki átlag, csapatonként [érték, számláló, nevező, helyezés]."""
    def ertek(t, szl, nev):
        f = lambda k: t[k[0]][k[2:]]
        a, b = f(szl), sum(f(k) for k in nev) if nev else t["m"]
        return (a / b * (100 if nev else 1) if b else None), a, b

    ki = []
    for cs, nev, szl, nevezo, jo, sugo in MUTATOK:
        v = {i: ertek(t, szl, nevezo) for i, t in csapatok.items()}
        b = sum(x[2] for x in v.values())
        ki.append({"cs": cs, "n": nev, "k": [szl, nevezo], "pc": bool(nevezo), "jo": jo, "s": sugo,
                   "atlag": round(sum(x[1] for x in v.values()) / b * (100 if nevezo else 1), 3) if b else None,
                   "t": {str(i): [round(x[0], 3), x[1], x[2], 1 + sum(1 for y in v.values() if y[0] is not None and (y[0] - x[0]) * jo > 1e-9)]
                         for i, x in v.items() if x[0] is not None}})
    return ki


def jelzes(t, liga, kulcs):
    """[számláló, nevező, bajnoki átlag, eltérés szórásban] vagy None. Darabszámnál Poisson-, aránynál binomiális szórással."""
    szl, nevezo = JELZESEK[kulcs]
    f = lambda x, k: x[k[0]][k[2:]]
    n = sum(f(t, k) for k in nevezo) if nevezo else t["m"]
    ln = sum(f(liga, k) for k in nevezo) if nevezo else liga["m"]
    c = f(liga, szl) / ln if ln else 0
    var = n * c * (1 - c if nevezo else 1)
    if t["m"] < MIN_MECCS or var <= 0:
        return None
    return [f(t, szl), n, round(c, 4), round((f(t, szl) - n * c) / math.sqrt(var), 2)]


def ures():
    return {"m": 0, "o": Counter(), "p": Counter()}


def hozzaad(t, sajat, ellen):
    t["m"] += 1
    t["o"].update(sajat)
    t["p"].update(ellen)


def jatekos_szamok(d, stat):
    """Egy meccs játékosai csapatonként: {csapat: {játékos: (név, sapka, számok)}}, az ötösdobás-párbaj nélkül (a pont az IVR-é, azzal együtt)."""
    gp = {p["game_player_id"]: p["player_id"] for p in d["players"]}
    c = defaultdict(Counter)
    er = [e for e in d["events"] if e["code"] == "ER" and e["player_id"]]
    for e in d["events"]:
        code, p = e["code"] or "", e["player_id"]
        if (e["period"] or 0) > 4:
            continue
        loves = len(code) == 2 and code[0] in "GSM" and code[1] in TIPUSOK
        if p:
            if code == "PF" or code in KIALLITAS:
                c[p]["k"] += 1
                if code in ("EC", "EF", "PF"):
                    c[p][{"EC": "kC", "EF": "kF", "PF": "pf"}[code]] += 1
            elif code in EGYEB:
                c[p][EGYEB[code]] += 1
            elif code in ("ER", "PR"):
                c[p]["ki"] += 1
                if code == "PR":
                    c[p]["kiP"] += 1
            elif loves:
                c[p]["l"] += 1
                c[p]["l" + code[1]] += 1
                if code[0] == "G":
                    c[p]["g"] += 1
                    c[p]["g" + code[1]] += 1
        if code in ("EC", "EF"):  # kiről ítélték: az ellenfél ugyanabban a másodpercben rögzített „kiállítás róla” eseménye; hC: centerben, hF: mezőnyben harcolta ki
            x = [x for x in er if (x["period"], x["sec"]) == (e["period"], e["sec"]) and x["team_id"] != e["team_id"]]
            if x:
                x = min(x, key=lambda x: abs(x["id"] - e["id"]))
                er.remove(x)
                c[x["player_id"]]["h" + code[1]] += 1
        kapus = gp.get(e["gk_game_player_id"])
        if kapus and loves and code[0] in "GS":
            k = "v" if code[0] == "S" else "b"
            c[kapus][k] += 1
            if code[1] == "P":
                c[kapus][k + "P"] += 1
    jelolt = {p["team_id"] for p in d["players"] if p["played"]}  # ha egy csapatnál senki nincs játszottnak jelölve, az eseményekből derül ki
    ki = defaultdict(dict)
    for p in d["players"]:
        i = p["player_id"]
        if p["played"] or (p["team_id"] not in jelolt and c[i]):
            c[i]["m"] = 1
            c[i]["k3"] = int(c[i]["k"] >= 3)
            c[i]["pt"] = round(stat.get(i, {}).get("points", 0), 2)
            c[i]["kz"] = int(bool(p["starter"]))
            ki[p["team_id"]][i] = (p["name"], p["cap"], c[i])
    return ki


def jatekosok(meccsek):
    """Egy csapat játékosai. meccsek: időrendben {játékos: (név, sapka, számok)}. u5: hányon játszott az utolsó öt meccsből, f: az utolsó öt számai."""
    ki = {}
    for i, ms in enumerate(meccsek):
        for pid, (nev, sapka, s) in ms.items():
            j = ki.setdefault(pid, {"id": pid, "o": Counter(), "f": Counter(), "u5": 0})
            j["n"], j["s"] = nev, sapka
            j["o"].update(s)
            if i >= len(meccsek) - 5:
                j["u5"] += 1
                j["f"].update({k: s[k] for k in ("m", "g", "l", "k", "ki", "v", "b", "pt")})
    for j in ki.values():
        j["kapus"] = j["o"]["v"] + j["o"]["b"] > sum(j["o"][k] for k in ("l", "k", "ki", "tf"))  # a beugró mezőnyjátékos nem kapus
        for k in ("o", "f"):
            j[k] = {a: round(b, 2) for a, b in j[k].items() if b}
    return sorted(ki.values(), key=lambda j: (-j["u5"], -j["o"].get("pt", 0), j["id"]))


def posztok(meccsek):
    """Játékosonként {poszt: [részesedés a csapat eseményeiből, darab]} a mérhető posztokra, és hogy melyik éri el a küszöböt."""
    ki = {}
    for pid in {p for ms in meccsek for p in ms}:
        ott = [ms for ms in meccsek if pid in ms]
        r = {}
        for k, (mezok, _, _) in POSZTOK.items():
            a, n = (sum(x[2][m] for ms in ott for q, x in ms.items() for m in mezok if q == pid or mind) for mind in (False, True))
            r[k] = [round(a / n, 3) if n else 0, a]
        ki[pid] = r, sorted((k for k, (_, arany, db) in POSZTOK.items() if r[k][0] >= arany and r[k][1] >= db), key=lambda k: -r[k][0] / POSZTOK[k][1])
    return ki


def posztproba(csapatok):
    """Beválik-e a poszt becslése? Az idény első feléből becsült posztúak és a többiek részesedése az idény második felében: [övék, többieké, esetek, beválik-e]."""
    s = {k: [[], []] for k in POSZTOK}
    for ms in csapatok:
        f = len(ms) // 2
        if f < 4:
            continue
        a, z = posztok(ms[:f]), posztok(ms[f:])
        for p in a.keys() & z.keys():
            if min(sum(p in x for x in ms[:f]), sum(p in x for x in ms[f:])) >= 3:
                for k in POSZTOK:
                    s[k][k not in a[p][1]].append(z[p][0][k][0])
    atl = lambda l: round(sum(l) / len(l), 3) if l else 0
    return {k: [atl(x), atl(y), len(x), len(x) >= 5 and atl(x) >= 2 * atl(y)] for k, (x, y) in s.items()}


def proba(bajnoksagok):
    """Beválnak-e a jelzések? Minden meccs előtt csak az addigi meccsekből számol, és megnézi, mi történt a meccsen.
    Csapatjelzés: [tényleges / bajnoki átlag, esetek] felfelé (f) és lefelé (l) térő csapatokra."""
    cs = {k: {"f": [0, 0.0, 0], "l": [0, 0.0, 0]} for k in JELZESEK}
    gol, har, kip, alap, keret = [0, 0, 0], [0, 0, 0], [0, 0], [0, 0], [[0, 0] for _ in range(6)]
    for nyers in bajnoksagok:
        t, liga, mult = defaultdict(ures), ures(), defaultdict(list)
        for h, v, c, jat in nyers:
            for a, b in ((h, v), (v, h)):
                for k, (szl, nevezo) in JELZESEK.items():
                    x = jelzes(t[a], liga, k)
                    if not x or abs(x[3]) < KUSZOB:
                        continue
                    f = lambda q: (c[a] if q[0] == "o" else c[b])[q[2:]]
                    s = cs[k]["f" if x[3] > 0 else "l"]
                    s[0] += f(szl)
                    s[1] += x[2] * (sum(f(q) for q in nevezo) if nevezo else 1)
                    s[2] += 1
                most = jat.get(a, {})
                if len(mult[a]) >= MIN_MECCS and most:
                    ossz = jatekosok(mult[a])
                    tg, tk = t[a]["o"]["g"], sum(j["o"].get("ki", 0) for j in ossz)
                    for j in ossz:
                        keret[j["u5"]][0] += j["id"] in most
                        keret[j["u5"]][1] += 1
                        if j["id"] not in most or j["o"]["m"] < MIN_MECCS:
                            continue
                        s = most[j["id"]][2]
                        if golfelelos(j, tg):
                            gol = [gol[0] + s["g"], gol[1] + c[a]["g"], gol[2] + 1]
                        if kiharcolo(j, tk):
                            har = [har[0] + s["ki"], har[1] + sum(x[2]["ki"] for x in most.values()), har[2] + 1]
                        alap = [alap[0] + s["k3"], alap[1] + 1]
                        if kipontozodo(j):
                            kip = [kip[0] + s["k3"], kip[1] + 1]
            for a, b in ((h, v), (v, h)):
                hozzaad(t[a], c[a], c[b])
                hozzaad(liga, c[a], c[b])
                if jat.get(a):
                    mult[a].append(jat[a])
    ar = lambda a, b: round(a / b, 3) if b else None
    return {"cs": {k: {i: [ar(s[0], s[1]), s[2]] for i, s in x.items()} for k, x in cs.items()},
            "gol": [ar(gol[0], gol[1]), gol[2]], "har": [ar(har[0], har[1]), har[2]], "kip": [ar(*kip), kip[1], ar(*alap)],
            "keret": [[ar(*x), x[1]] for x in keret]}


# Játékosjelzések; legalább MIN_MECCS meccs kell hozzájuk.
def golfelelos(j, csapatgol):
    return csapatgol and j["o"].get("g", 0) >= .25 * csapatgol


def kiharcolo(j, csapatki):
    return csapatki and j["o"].get("ki", 0) >= .25 * csapatki


def kipontozodo(j):
    return j["o"].get("k3", 0) >= .3 * j["o"]["m"]


def posztol(js, meccsek):
    p = posztok(meccsek)
    for j in js:
        if not j["kapus"] and j["o"]["m"] >= 3:
            r, jo = p[j["id"]]
            j["p"], j["pr"] = jo, {k: v for k, v in r.items() if v[1]}
    return js


def jatekosjelzesek(js, csapatgol):
    ki = sum(j["o"].get("ki", 0) for j in js)
    for j in js:
        if j["o"]["m"] >= MIN_MECCS and j["u5"] >= 3:
            j["jel"] = [k for k, jo in (("gol", golfelelos(j, csapatgol)), ("har", kiharcolo(j, ki)), ("kip", kipontozodo(j))) if jo]
    return js


def csomag(comp, games, league, ma=None):
    """Egy bajnokság adatai. league: a vlstat.process_competition (meccs, részletek, …) listája, csak a lezárt meccsek."""
    ma = ma or datetime.now().strftime("%Y-%m-%d")
    nevek = {t["id"]: t["name"] for g in games for t in (g["home"], g["away"])}
    cs = {t: ures() for t in nevek}
    jatszott, nyers, szamok, jat = [], [], {}, defaultdict(list)
    for g, d, stat, *_ in sorted(league, key=lambda b: (b[0]["start"] or "", b[0]["id"])):
        h, v = g["home"]["id"], g["away"]["id"]
        c = szamol(d["events"])
        jatszott.append({"id": g["id"], "nap": (g["start"] or "")[:10], "h": h, "v": v, "hg": g["home_score"], "vg": g["away_score"],
                         "ot": any((e["period"] or 0) > 4 for e in d["events"]), "cs": csoport(g), "rendes": [c[h]["g"], c[v]["g"]]})
        if c[h]["l"] + c[v]["l"]:  # eseménylista nélküli (például játék nélkül eldöntött) meccs csak a tabellába számít
            js = jatekos_szamok(d, stat)
            nyers.append((h, v, c, js))
            # a terv és a valóság összevetéséhez: csapatonként a meccs számai és a játékosoké
            szamok[g["id"]] = {"hg": g["home_score"], "vg": g["away_score"], "ot": jatszott[-1]["ot"],
                               "cs": {t: c[t] for t in (h, v)},
                               "j": {i: {k: s[k] for k in ("g", "l", "k", "ki", "v", "b") if s[k]} for t in (h, v) for i, (_, _, s) in js.get(t, {}).items()}}
            for t, e in ((h, v), (v, h)):
                hozzaad(cs[t], c[t], c[e])
                if js.get(t):
                    jat[t].append(js[t])
    liga = {"m": sum(t["m"] for t in cs.values()), **{k: sum((t[k] for t in cs.values()), Counter()) for k in "op"}}
    kov = [{"id": g["id"], "ido": g["local"] or "", "nincs_ido": bool(g["no_time"] or not g["local"]), "halasztva": bool(g["postponed"]),
            "hely": g["place"], "fordulo": g["round"], "cs": csoport(g), "h": g["home"]["id"], "v": g["away"]["id"],
            "hn": rovid(g["home"]["name"]), "vn": rovid(g["away"]["name"])}
           for g in games if g["status"] == "scheduled" and (not g["local"] or g["local"][:10] >= ma)]
    kov.sort(key=lambda m: (m["ido"][:10] or "9", m["nincs_ido"], m["ido"], m["id"]))
    tipus = {k: n for k, n in TIPUSOK.items() if liga["o"]["g" + k]}
    utolso = {p: t for _, _, _, js in nyers for t, x in js.items() for p in x}  # melyik csapatban játszott legutóbb
    keret = {t: jatekosjelzesek(posztol(jatekosok(jat[t]), jat[t]), x["o"]["g"]) for t, x in cs.items()}
    for t, js in keret.items():
        for j in js:
            if utolso[j["id"]] != t:
                j["el"] = 1
    return {"id": comp["id"], "nev": comp["name"].strip(" ,"), "meccsek": kov, "nyers": nyers, "szamok": szamok, "adat": {"jeldef": JELZESEK,
        "csapatok": {str(t): {"nev": nevek[t].strip(), "r": rovid(nevek[t]), "m": x["m"], "o": x["o"], "p": x["p"],
                              "jel": {k: j for k in JELZESEK if (j := jelzes(x, liga, k))},
                              "jatekosok": keret[t]} for t, x in cs.items()},
        "liga": {"m": liga["m"], "o": liga["o"]}, "tipusok": tipus, "mutatok": mutatok(cs), "tabella": tabella(jatszott),
        "posztproba": posztproba(jat.values()), "utanpotlas": "OB I" not in comp["name"],
        "jatszott": [{k: j[k] for k in ("id", "nap", "h", "v", "hg", "vg", "ot", "cs")} for j in jatszott]}}


def adatlapok(csomagok, get_json):
    """Minden játékoshoz az adatlapon szereplő poszt (pz). Az API a teljes adatlapot adja, de csak az azonosítót és a posztot őrizzük meg.
    Ha a lekérés nem sikerül, a legutóbb letöltött posztok maradnak."""
    ids = sorted({j["id"] for b in csomagok for t in b["adat"]["csapatok"].values() for j in t["jatekosok"]})
    p = json.loads(POSZTFAJL.read_text(encoding="utf-8")) if POSZTFAJL.exists() else {}
    try:
        for i in range(0, len(ids), 100):
            for x in get_json("players?per_page=100&include=position&filter[id]=" + ",".join(map(str, ids[i:i + 100])))["data"]:
                p[str(x["id"])] = ADATLAP.get(((x.get("position") or {}).get("name") or "").strip().lower(), "")
        POSZTFAJL.parent.mkdir(parents=True, exist_ok=True)
        POSZTFAJL.write_text(json.dumps(p, separators=(",", ":")), encoding="utf-8")
    except Exception as e:
        print(f"FIGYELEM: a posztok nem tölthetők le ({e}), a legutóbbiak maradnak.")
    for b in csomagok:
        for t in b["adat"]["csapatok"].values():
            for j in t["jatekosok"]:
                if p.get(str(j["id"])):
                    j["pz"] = p[str(j["id"])]
            t["fel"] = felallas(t["jatekosok"], b["adat"]["utanpotlas"])


def felallas(js, utanpotlas):
    """A legerősebb hetes: egy kapus és hat mezőnyjátékos, köztük legalább egy center és egy bekk. Mérce: meccseinek mekkora részén volt kezdő,
    és meccsenként mennyi IVR-pontot szerez a csapat legjobbjához mérve. Az is bekerülhet, aki az utolsó meccseken hiányzott; aki azóta
    a bajnokság másik csapatában játszik, nem. A +2 a kevés meccsen szereplőket húzza lefelé."""
    js = [j for j in js if not j.get("el")]
    atl = lambda j, k: j["o"].get(k, 0) / (j["o"]["m"] + 2)
    mezo, kapus = [j for j in js if not j["kapus"]], [j for j in js if j["kapus"]]
    mx = max([atl(j, "pt") for j in mezo] + [.01])
    ero = lambda j: atl(j, "kz") + max(atl(j, "pt"), 0) / mx
    mezo.sort(key=lambda j: (-ero(j), j["id"]))
    jo = mezo[:6]
    poszt = lambda j, k: j.get("pz") == k or ((utanpotlas or not j.get("pz")) and k in j.get("p", []))
    for k, masik in (("C", "B"), ("B", "C")):
        uj = next((j for j in mezo[6:] if poszt(j, k)), None)
        if uj and len(jo) == 6 and not any(poszt(j, k) for j in jo):
            maradjon = [j for j in jo if poszt(j, masik)][:1]
            jo.remove([j for j in jo if j not in maradjon][-1])
            jo.append(uj)
    kapus.sort(key=lambda j: (-atl(j, "kz"), -j["o"]["m"], j["id"]))
    return [j["id"] for j in kapus[:1] + jo]


def ment(csomagok):
    p = proba([b.pop("nyers") for b in csomagok])
    for b in csomagok:
        b["adat"]["proba"] = p
    ADAT.parent.mkdir(parents=True, exist_ok=True)
    ADAT.write_text(json.dumps({"frissitve": datetime.now().astimezone().isoformat(timespec="seconds"), "bajnoksagok": csomagok},
                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def feltolt():
    """Feltöltés a védett adatbázisba. A kulcs csak erre jó: olvasni vagy felhasználót kezelni nem lehet vele."""
    kulcs = os.environ.get("EDZOI_FELTOLTO_KULCS", "").strip()
    if not kulcs:
        sys.exit("Hiányzik az EDZOI_FELTOLTO_KULCS.")
    cfg = json.loads((ROOT / "edzoi" / "config.json").read_text(encoding="utf-8"))
    adat = json.loads(ADAT.read_text(encoding="utf-8"))
    body = json.dumps({"p_kulcs": kulcs, "p_adat": adat}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(cfg["supabase_url"] + "/rest/v1/rpc/edzoi_feltoltes", data=body, method="POST",
                                 headers={"apikey": cfg["supabase_key"], "Content-Type": "application/json", "User-Agent": "vlstat/0.1"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            n = json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"A feltöltés nem sikerült ({e.code}): {e.read().decode('utf-8', 'replace')[:300]}")
    print(f"Feltöltve: {n} bajnokság, {sum(len(b['meccsek']) for b in adat['bajnoksagok'])} következő meccs, {len(body) // 1024} KB.")


if __name__ == "__main__":
    feltolt()
