"""
Böngészős kimutatás generálása: adatcsomag (JSON) + önálló HTML.

A sablon: dashboard_template.html. Az adatcsomag a teljes bajnokságot tartalmazza (minden csapat, meccs,
játékos, esemény); a böngészőben csapatválasztóval lehet csapatot váltani. A generált fájlok:
  output/<…>/kimutatas.html      – adatokkal együtt, dupla kattintással megnyitható
  output/<…>/web/index.html      – ugyanaz a sablon, az adatot a mellette lévő data.json-ból tölti
  output/<…>/web/data.json
"""
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from rules import EVENTS, HU, PLAYER_FIELDS, PT_BUCKET, PT_BUCKET_GK, TEAM_FIELDS

TEMPLATE = Path(__file__).resolve().parent / "dashboard_template.html"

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
        games.append({
            "id": g["id"], "date": (g["start"] or "")[:10], "h": ti[h], "a": ti[a], "gr": groups.index(gkey(g)),
            "hs": g["home_score"], "as": g["away_score"], "hp": g.get("home_points"), "ap": g.get("away_points"),
            "q": [[quarters[h][p], quarters[a][p]] for p in periods], "plen": plen, "pdf": g["report_pdf"],
            "tev": [{k: tev[h][k] for k in TEAM_FIELDS}, {k: tev[a][k] for k in TEAM_FIELDS}],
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
    tpl = TEMPLATE.read_text(encoding="utf-8")
    outdir.mkdir(parents=True, exist_ok=True)
    (outdir / "kimutatas.html").write_text(tpl.replace("/*__DATA__*/null", js.replace("</", "<\\/")), encoding="utf-8")
    web = outdir / "web"
    web.mkdir(exist_ok=True)
    (web / "index.html").write_text(tpl, encoding="utf-8")
    (web / "data.json").write_text(js, encoding="utf-8")
    return outdir / "kimutatas.html", len(js)


PAGE_CSS = """:root{color-scheme:light dark;--bg:light-dark(#fff,#11181d);--ink:light-dark(#14202a,#e8eef2);--ink2:light-dark(#5b6873,#9aa8b3);
--rule:light-dark(#dfe5e9,#2a3740);--panel:light-dark(#f3f6f8,#18222a);--pool:light-dark(#0a3550,#0a2638);--own:light-dark(#257de0,#338ced)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 Barlow,system-ui,-apple-system,"Segoe UI",sans-serif}
h1,h2{font-family:"Barlow Condensed",Barlow,system-ui,sans-serif;margin:0;line-height:1.1}h1{font-size:clamp(32px,4.4vw,50px)}h2{font-size:24px;margin:36px 0 10px}
header{background:var(--pool);color:#eaf4fa;padding:40px max(4vw,16px) 28px}header p{color:#a9c6d8;max-width:70ch;margin:10px 0 0}
main{padding:8px max(4vw,16px) 48px;max-width:1240px;margin:0 auto}header>div{max-width:1240px;margin:0 auto}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:10px}
a.c{display:block;text-decoration:none;color:inherit;background:var(--panel);border-radius:8px;padding:12px 14px;border-left:4px solid var(--own)}
a.c:hover{outline:2px solid var(--own)}a.c b{display:block;font-weight:600}a.c span{color:var(--ink2);font-size:14px}
footer{color:var(--ink2);font-size:14px;padding:20px max(4vw,16px);border-top:1px solid var(--rule)}"""


def index_page(infos, href, generated):
    """Nyitóoldal: a bajnokságok listája kategóriánként."""
    from html import escape as e
    cats = []
    for i in infos:
        if i["cat"] not in cats:
            cats.append(i["cat"])
    body = "".join(
        f'<h2>{e(c)}</h2><div class="grid">' + "".join(
            f'<a class="c" href="{e(href(i["id"]))}"><b>{e(i["name"])}</b><span>{i["games"]} lejátszott meccs · {i["teams"]} csapat</span></a>'
            for i in infos if i["cat"] == c) + "</div>" for c in cats)
    return f"""<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Vízilabda statisztika – bajnokságok</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;600&family=Barlow+Condensed:wght@600;700&display=swap" rel="stylesheet">
<style>{PAGE_CSS}</style></head><body>
<header><div><h1>Vízilabda statisztika</h1><p>{len(infos)} bajnokság, {sum(i["games"] for i in infos)} lejátszott meccs a szezonban. Válassz bajnokságot: csapatonként, meccsenként és játékosonként minden mutató, összehasonlítással.</p></div></header>
<main>{body}</main>
<footer>Forrás: MVLSZ IVR (ivr.waterpolo.hu) eseménylisták. Generálva: {e(generated)}.</footer></body></html>"""


def build_site(out: Path, infos):
    """output/index.html (helyi nyitóoldal) és output/site/ (webes változat: /<id>/index.html + data.json)."""
    import shutil
    gen = datetime.now().strftime("%Y-%m-%d %H:%M")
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
    (site / "index.html").write_text(index_page(infos, lambda i: f"{i}/", gen), encoding="utf-8")
    (site / "robots.txt").write_text("User-agent: *\nDisallow: /\n", encoding="utf-8")
    return site
