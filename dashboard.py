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


def build_league(outdir: Path, comp_id: int, comp_name: str, default_team_id: int, tnames: dict, bundle):
    """Bajnoksági adatcsomag: minden csapat, minden meccs, minden játékos. A böngésző csapatonként nézi."""
    tids = sorted(tnames, key=lambda t: tnames[t])
    ti = {t: i for i, t in enumerate(tids)}
    games, rows, events, names = [], [], [], {}
    for gi, (g, d, comp, tev, quarters) in enumerate(bundle):
        h, a = g["home"]["id"], g["away"]["id"]
        periods = sorted({p for q in quarters.values() for p in q} | {1, 2, 3, 4})
        plen = max((e["sec"] or 0) for e in d["events"] if (e["period"] or 0) <= 4) or 480
        games.append({
            "id": g["id"], "date": (g["start"] or "")[:10], "h": ti[h], "a": ti[a],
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
            hs, as_ = (int(x) for x in e["score"].split("-"))
            events.append([gi, e["period"], e["sec"], ti.get(e["team_id"], -1), e["player_id"] or 0, e["code"], hs, as_])
    data = {
        "meta": {"competition_id": comp_id, "competition": comp_name, "default_team": ti.get(default_team_id, 0),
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
