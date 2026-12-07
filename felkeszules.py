"""
Az edzői felület adatai: a következő, hivatalosan kiírt meccsek és a csapatok összehasonlításához szükséges számok.

A vlstat.py bajnokságonként meghívja a csomag() függvényt, az eredmény az output/edzoi/adat.json. Ez nem kerül a nyilvános oldalra:
a napi futás a védett adatbázisba tölti fel, ahonnan csak a jóváhagyott edzők olvashatják (edzoi/schema.sql).

    python felkeszules.py      # feltöltés; a kulcs az EDZOI_FELTOLTO_KULCS környezeti változóban (lásd edzoi/BEALLITAS.md)
"""
import json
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
KIALLITAS = ("EF", "EC", "EN", "ES", "SR")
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
        ki.append({"cs": cs, "n": nev, "pc": bool(nevezo), "jo": jo, "s": sugo,
                   "atlag": round(sum(x[1] for x in v.values()) / b * (100 if nevezo else 1), 3) if b else None,
                   "t": {str(i): [round(x[0], 3), x[1], x[2], 1 + sum(1 for y in v.values() if y[0] is not None and (y[0] - x[0]) * jo > 1e-9)]
                         for i, x in v.items() if x[0] is not None}})
    return ki


def csomag(comp, games, league, ma=None):
    """Egy bajnokság adatai. league: a vlstat.process_competition (meccs, részletek, …) listája, csak a lezárt meccsek."""
    ma = ma or datetime.now().strftime("%Y-%m-%d")
    nevek = {t["id"]: t["name"] for g in games for t in (g["home"], g["away"])}
    cs = {t: {"m": 0, "o": Counter(), "p": Counter()} for t in nevek}
    jatszott = []
    for g, d, *_ in league:
        h, v = g["home"]["id"], g["away"]["id"]
        c = szamol(d["events"])
        jatszott.append({"id": g["id"], "nap": (g["start"] or "")[:10], "h": h, "v": v, "hg": g["home_score"], "vg": g["away_score"],
                         "ot": any((e["period"] or 0) > 4 for e in d["events"]), "cs": csoport(g), "rendes": [c[h]["g"], c[v]["g"]]})
        if c[h]["l"] + c[v]["l"]:  # eseménylista nélküli (például játék nélkül eldöntött) meccs csak a tabellába számít
            for t, e in ((h, v), (v, h)):
                cs[t]["m"] += 1
                cs[t]["o"].update(c[t])
                cs[t]["p"].update(c[e])
    jatszott.sort(key=lambda j: (j["nap"], j["id"]))
    liga = {"m": sum(t["m"] for t in cs.values()), "o": sum((t["o"] for t in cs.values()), Counter())}
    kov = [{"id": g["id"], "ido": g["local"] or "", "nincs_ido": bool(g["no_time"] or not g["local"]), "halasztva": bool(g["postponed"]),
            "hely": g["place"], "fordulo": g["round"], "cs": csoport(g), "h": g["home"]["id"], "v": g["away"]["id"],
            "hn": rovid(g["home"]["name"]), "vn": rovid(g["away"]["name"])}
           for g in games if g["status"] == "scheduled" and (not g["local"] or g["local"][:10] >= ma)]
    kov.sort(key=lambda m: (m["ido"][:10] or "9", m["nincs_ido"], m["ido"], m["id"]))
    tipus = {k: n for k, n in TIPUSOK.items() if liga["o"]["g" + k]}
    return {"id": comp["id"], "nev": comp["name"].strip(" ,"), "meccsek": kov, "adat": {
        "csapatok": {str(t): {"nev": nevek[t].strip(), "r": rovid(nevek[t]), "m": x["m"], "o": x["o"], "p": x["p"]} for t, x in cs.items()},
        "liga": liga, "tipusok": tipus, "mutatok": mutatok(cs), "tabella": tabella(jatszott),
        "jatszott": [{k: j[k] for k in ("id", "nap", "h", "v", "hg", "vg", "ot", "cs")} for j in jatszott]}}


def ment(csomagok):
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
