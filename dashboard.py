"""
Böngészős kimutatás generálása: adatcsomag (JSON) + önálló HTML.

A sablon: dashboard_template.html (nyitóoldal: index_template.html). Az adatcsomag a teljes bajnokságot tartalmazza (minden csapat, meccs,
játékos, esemény); a böngészőben csapatválasztóval lehet csapatot váltani. A generált fájlok:
  output/<…>/kimutatas.html      – adatokkal együtt, dupla kattintással megnyitható
  output/<…>/web/index.html      – ugyanaz a sablon, az adatot a mellette lévő data.json-ból tölti
  output/<…>/web/data.json
"""
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from felkeszules import KIALLITAS
from rules import EVENTS, HU, PLAYER_FIELDS, PT_BUCKET, PT_BUCKET_GK, TEAM_FIELDS

TEMPLATE = Path(__file__).resolve().parent / "dashboard_template.html"
INDEX_TEMPLATE = TEMPLATE.with_name("index_template.html")
POOL_JS = TEMPLATE.with_name("pool.js")  # a fejléc vize, mindkét sablonba bekerül
THEME_JS = TEMPLATE.with_name("theme.js")  # világos/sötét kapcsoló, mindkét sablonba bekerül
COUNT_JS = TEMPLATE.with_name("count.js")  # névtelen látogatottság-mérés, mindkét sablonba bekerül
EDZOI = TEMPLATE.with_name("edzoi")  # belépéshez kötött edzői felület (lásd edzoi/BEALLITAS.md)
EDZOI_FILES = ("index.html", "app.js", "meccsek.js", "terv.js", "chat.js", "javaslat.js", "style.css", "adatkezeles.html", "adatkezeles.js", "supabase.js", "supabase.LICENSE.txt", "config.json")


def read_template(path: Path) -> str:
    html = path.read_text(encoding="utf-8")
    for mark, js in (("/*__POOL_JS__*/", POOL_JS), ("/*__THEME_JS__*/", THEME_JS), ("/*__COUNT_JS__*/", COUNT_JS)):
        html = html.replace(mark, js.read_text(encoding="utf-8"))
    return html


# A kimutatásba kerülő játékosmezők (rövid kulcs -> rules mező). A kulcsok rövidek, hogy a fájl kicsi maradjon.
F = {
    "g": "goals", "sh": "shots", "ms": "missed_shots", "sv_": "saved_shots", "swc": "shots_with_corner",
    "ag": "action_goals", "as_": "action_shots", "cg": "center_goals", "cs": "center_shots",
    "fg": "free_throw_goals", "fs": "free_throw_shots", "tg": "fast_break_goals", "ts": "fast_break_shots",
    "xg": "man_up_goals", "xs": "man_up_shots", "hg": "man_down_goals", "hs": "man_down_shots",
    "pg": "penalty_goals", "ps": "penalty_shots",
    "gto": "goals_after_timeout", "sto": "shots_after_timeout",
    "a": "assists", "st": "steals", "b": "blocks", "sp": "sprints_won",
    "ed": "exclusions_drawn", "pd": "penalties_drawn",
    "ex": "exclusions", "ef": "exclusion_from_field", "ec": "exclusion_from_center", "ep": "exclusion_with_penalty",
    "e4": "exclusion_4min", "fo": "fouled_outs", "of": "offensive_fouls",
    "sv": "saves", "gc": "goals_conceded", "svp": "saved_penalty_shots", "svt": "saved_fast_breaks",
    "svx": "saved_man_up_shots", "pgc": "penalty_shot_saves_missed",
}


def point_parts(detail):
    """Játékosonként a pont felbontása forrás szerint (gól, kiharcolt, gólpassz, labdaszerzés, védés, sikertelen lövés, hiba)."""
    gp_by_id = {p["game_player_id"]: p for p in detail["players"]}
    parts = defaultdict(Counter)
    for e in detail["events"]:
        rule = EVENTS.get(e["code"])
        if not rule:
            continue
        if e["player_id"] and rule[2] and e["code"] in PT_BUCKET:
            parts[e["player_id"]][PT_BUCKET[e["code"]]] += rule[2]
        gk = gp_by_id.get(e["gk_game_player_id"])
        if gk and rule[4]:
            parts[gk["player_id"]][PT_BUCKET_GK] += rule[4]
    return {pid: {k: round(v, 2) for k, v in c.items() if abs(v) > 1e-9} for pid, c in parts.items()}


def build_league(outdir: Path, comp_id: int, comp_name: str, default_team_id, tnames: dict, bundle, comps=None):
    """Bajnoksági adatcsomag: minden csapat, minden meccs, minden játékos. A böngésző csapatonként nézi."""
    tids = sorted(tnames, key=lambda t: tnames[t])
    ti = {t: i for i, t in enumerate(tids)}
    games, rows, events, names = [], [], [], {}
    # szakasz/csoport (pl. „Alapszakasz – Észak-kelet”), az első meccsük időrendjében
    gkey = lambda g: " – ".join(x for x in (g.get("phase"), g.get("group")) if x) or "Bajnokság"
    groups = []
    for g, *_ in sorted(bundle, key=lambda b: (b[0]["start"] or "", b[0]["id"])):
        if gkey(g) not in groups:
            groups.append(gkey(g))
    for gi, (g, d, comp, tev, quarters) in enumerate(bundle):
        h, a = g["home"]["id"], g["away"]["id"]
        periods = sorted({p for q in quarters.values() for p in q} | {1, 2, 3, 4})
        plen = max(((e["sec"] or 0) for e in d["events"] if (e["period"] or 0) <= 4), default=0) or 480
        # emberelőny: az ellenfél kiállításai, az ötösdobás-párbaj nélkül; ugyanaz a szabály, mint az edzői felületen
        kiall = Counter(e["team_id"] for e in d["events"] if e["code"] in KIALLITAS and (e["period"] or 0) <= 4)
        games.append({
            "id": g["id"], "date": (g["start"] or "")[:10], "h": ti[h], "a": ti[a], "gr": groups.index(gkey(g)),
            "hs": g["home_score"], "as": g["away_score"], "hp": g.get("home_points"), "ap": g.get("away_points"),
            "q": [[quarters[h][p], quarters[a][p]] for p in periods], "plen": plen, "pdf": g["report_pdf"],
            "tev": [{**{k: tev[t][k] for k in TEAM_FIELDS}, "mu": kiall[o]} for t, o in ((h, a), (a, h))],
        })
        parts = point_parts(d)
        for p in d["players"]:
            pid = p["player_id"]
            names[pid] = p["name"]
            s = comp.get(pid, Counter())
            row = {"gi": gi, "p": pid, "t": ti.get(p["team_id"], -1), "cap": p["cap"],
                   "pl": bool(p["played"]), "st0": bool(p["starter"]), "pts": s["points"], "pp": parts.get(pid, {})}
            row.update({k: s[f] for k, f in F.items() if s[f]})
            rows.append(row)
        for e in sorted(d["events"], key=lambda e: (e["period"] or 0, -(e["sec"] or 0), e["id"])):
            try:
                hs, as_ = (int(x) for x in e["score"].split("-"))
            except ValueError:
                hs = as_ = 0
            events.append([gi, e["period"], e["sec"], ti.get(e["team_id"], -1), e["player_id"] or 0, e["code"], hs, as_])
    data = {
        "meta": {"competition_id": comp_id, "competition": comp_name, "default_team": ti.get(default_team_id),
                 "groups": groups, "comps": comps or [],
                 "generated": datetime.now().strftime("%Y-%m-%d %H:%M"), "source": "MVLSZ IVR (ivr.waterpolo.hu) eseménylisták"},
        "teams": [{"id": t, "name": tnames[t]} for t in tids],
        "games": games, "rows": rows, "events": events,
        "names": {str(k): v for k, v in names.items()},
        "codes": {c: [r[0], r[2], r[4]] for c, r in EVENTS.items()},
    }
    js = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    tpl = read_template(TEMPLATE)
    outdir.mkdir(parents=True, exist_ok=True)
    (outdir / "kimutatas.html").write_text(tpl.replace("/*__DATA__*/null", js.replace("</", "<\\/")), encoding="utf-8")
    web = outdir / "web"
    web.mkdir(exist_ok=True)
    (web / "index.html").write_text(tpl, encoding="utf-8")
    (web / "data.json").write_text(js, encoding="utf-8")
    return outdir / "kimutatas.html", len(js)


MONTHS = ("jan.", "febr.", "márc.", "ápr.", "máj.", "jún.", "júl.", "aug.", "szept.", "okt.", "nov.", "dec.")
CAT_ORDER = ("Felnőtt", "Országos", "Regionális")


def hu_day(iso):
    """'2026-12-06' -> 'dec. 6.'"""
    return f"{MONTHS[int(iso[5:7]) - 1]} {int(iso[8:10])}." if iso else ""


def edzoi_ready() -> bool:
    """Az edzői felület csak akkor kerül ki az oldalra, ha az edzoi/config.json ki van töltve (a claude kapcsoló nem számít bele)."""
    cfg = json.loads((EDZOI / "config.json").read_text(encoding="utf-8"))
    return all(cfg.get(k) for k in ("supabase_url", "supabase_key", "adatkezelo", "kapcsolat"))


def index_page(infos, href, generated, coach=False):
    """Nyitóoldal (index_template.html): a bajnokságok jegyzéke kategóriánként, csapatkeresővel."""
    from html import escape as e
    cats = list(dict.fromkeys(i["cat"] for i in infos))
    cats.sort(key=lambda c: next((k for k, x in enumerate(CAT_ORDER) if c.startswith(x)), len(CAT_ORDER)))
    body = "\n".join(
        f"<section><h2>{e(c)}</h2><ul>" + "".join(
            f'<li data-id="{i["id"]}"><a href="{e(href(i["id"]))}"><b>{e(i["name"].strip(" ,"))}</b><span>{i["teams"]} csapat</span>'
            f'<span>{i["games"]} meccs</span><span>{e(hu_day(i.get("last")))}</span></a></li>'
            for i in infos if i["cat"] == c) + "</ul></section>" for c in cats)
    foot = (f"{len(infos)} bajnokság, {sum(i['games'] for i in infos)} lejátszott meccs; a dátum az utolsó meccs napja. "
            f"Forrás: MVLSZ IVR (ivr.waterpolo.hu) eseménylisták. Frissítve: {generated[:4]}. {hu_day(generated)} {generated[11:]}")
    teams = json.dumps({i["id"]: i.get("team_list", []) for i in infos}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    return (read_template(INDEX_TEMPLATE).replace("<!--__LIST__-->", body)
            .replace("<!--__EDZOI__-->", '<a class="coach" href="edzoi/">Edzői belépés</a>' if coach else "")
            .replace("<!--__FOOT__-->", e(foot)).replace("/*__TEAMS__*/{}", teams))


def build_site(out: Path, infos):
    """output/index.html (helyi nyitóoldal) és output/site/ (webes változat: /<id>/index.html + data.json)."""
    import shutil
    gen = datetime.now().strftime("%Y-%m-%d %H:%M")
    for i in infos:  # a nyitóoldal csapatkeresőjéhez és az utolsó játéknaphoz
        d = json.loads((out / f"{i['id']}_bajnoksag" / "web" / "data.json").read_text(encoding="utf-8"))
        i["team_list"] = [[t["id"], t["name"].strip()] for t in d["teams"]]
        i["last"] = max((g["date"] for g in d["games"]), default="")
    (out / "index.html").write_text(index_page(infos, lambda i: f"{i}_bajnoksag/kimutatas.html", gen), encoding="utf-8")
    site = out / "site"
    if site.exists():
        shutil.rmtree(site)
    site.mkdir(parents=True)
    for i in infos:
        src = out / f"{i['id']}_bajnoksag" / "web"
        dst = site / str(i["id"])
        dst.mkdir()
        for f in ("index.html", "data.json"):
            shutil.copy2(src / f, dst / f)
    coach = edzoi_ready()
    if coach:
        (site / "edzoi").mkdir()
        for f in EDZOI_FILES:
            shutil.copy2(EDZOI / f, site / "edzoi" / f)
        shutil.copy2(THEME_JS, site / "edzoi" / "theme.js")
    (site / "index.html").write_text(index_page(infos, lambda i: f"{i}/", gen, coach), encoding="utf-8")
    (site / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    return site
