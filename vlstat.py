"""
Magyar vízilabda utánpótlás statisztika-gyűjtő.

Forrás: MVLSZ IVR nyilvános API (https://ivr.waterpolo.hu/api/public), ugyanaz,
amiből a waterpolo.hu adatbank és a PDF jegyzőkönyvek készülnek.

Használat:
    python vlstat.py                          # az aktuális szezon összes bajnoksága
    python vlstat.py --competition 2221 2219  # csak a megadott bajnokságok
    python vlstat.py --refresh                # a meccsadatok újratöltése a cache helyett

Kimenet: output/index.html (nyitóoldal), output/<id>_bajnoksag/ (kimutatás + CSV),
         output/<id>_<csapat>/ (a --team csapat CSV-i), output/site/ (webes változat)
"""
import argparse
import csv
import json
import re
import sys
import time
import unicodedata
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import dashboard
import felkeszules
from rules import EVENTS, HU, OFFICIAL_FIELD, PLAYER_FIELDS, TEAM_EVENTS, TEAM_FIELDS

API = "https://ivr.waterpolo.hu/api/public"
ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "data" / "cache"
OUT = ROOT / "output"


# ----------------------------------------------------------------------------- letöltés
def get_json(path: str, tries: int = 3):
    req = urllib.request.Request(f"{API}/{path}", headers={"Accept": "application/json", "User-Agent": "vlstat/0.1"})
    for k in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.loads(r.read().decode("utf-8"))
            time.sleep(0.3)  # kíméljük a szervert
            return data
        except Exception:
            if k == tries - 1:
                raise
            time.sleep(5 * (k + 1))


def cached(name: str, fetch, refresh: bool):
    f = CACHE / name
    if f.exists() and not refresh:
        return json.loads(f.read_text(encoding="utf-8"))
    data = fetch()
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


def team_brief(ct):
    return {"id": ct["id"], "name": ct["name"], "club": (ct.get("club") or {}).get("name")}


def place(f):
    """Helyszín: a város csak akkor kell elé, ha az uszoda nevében nincs benne."""
    city, name = (f.get("city") or "").strip(), (f.get("name") or "").strip()
    return name if city.lower() in name.lower() else ", ".join(x for x in (city, name) if x)


def fetch_games(comp_id: int, refresh: bool):
    """A bajnokság összes meccse (a lista mindig frissül, hogy az új eredmények bekerüljenek).
    A már kiírt, de még csapat nélküli meccs (pl. kupadöntő az elődöntők előtt) kimarad, amíg meg nem lesznek a résztvevői."""
    def f():
        d = get_json(f"games?filter[competition_id]={comp_id}&per_page=500&include=competitionGroup,competitionRound,facility")
        return [{
            "id": g["id"], "start": g["start_date_time"], "status": g["status"],
            "group_id": g["competition_group_id"],
            "phase": (g.get("competitionPhase") or {}).get("name") or "",
            "group": (g.get("competitionGroup") or {}).get("name") or "",
            "home": team_brief(g["homeCompetitionTeam"]), "away": team_brief(g["awayCompetitionTeam"]),
            "home_score": g["home_team_score"], "away_score": g["away_team_score"],
            "home_points": g["home_team_point"], "away_points": g["away_team_point"],
            "report_pdf": g["match_report_attachment_url"],
            # a következő meccsekhez: helyi idő (az IVR UTC-jelöléssel adja, de már átszámolva), helyszín, forduló
            "local": (g.get("start_date_time_in_location_time_zone") or "")[:16], "no_time": g.get("is_without_start_time"),
            "postponed": g.get("is_postponed"), "round": (g.get("competitionRound") or {}).get("name") or "",
            "place": place(g.get("facility") or {}),
        } for g in d["data"] if g["homeCompetitionTeam"] and g["awayCompetitionTeam"]]
    return cached(f"games_{comp_id}.json", f, True)


def fetch_competitions(season_id=None):
    """Az aktuális (vagy megadott) szezon összes bajnoksága, az IVR sorrendjében."""
    if season_id is None:
        season_id = next(x["id"] for x in get_json("seasons?per_page=200")["data"] if x["is_actual"])
    comps = get_json(f"competitions?filter[season_id]={season_id}&per_page=500")["data"]
    return [{"id": c["id"], "name": c["name"], "sort": c["sort"], "gender": c["gender"]}
            for c in sorted(comps, key=lambda c: (c["sort"], c["id"]))]


def category(c):
    """A nyitóoldal csoportosítása a bajnokság neve és IVR-sorrendje alapján."""
    n, so = c["name"], c["sort"]
    for prefix, label in (("Budapesti", "Regionális – Budapest"), ("Dél-Keleti", "Regionális – Dél-Kelet"),
                          ("DVL", "Regionális – Dunántúl (DVL)"), ("Észak-Keleti", "Regionális – Észak-Kelet")):
        if n.startswith(prefix):
            return label
    if so < 14 or so >= 9999999:
        return "Felnőtt férfi"
    if so < 100:
        return "Országos utánpótlás – fiú"
    if so < 103:
        return "Felnőtt női"
    if so < 200:
        return "Országos utánpótlás – leány"
    return "Egyéb"


def fetch_game_detail(game_id: int, refresh: bool):
    """Meccs: játékoskeret + eseménylista + hivatalos statisztika. Személyes adatot nem mentünk."""
    def f():
        g = get_json(f"games/{game_id}?include=gamePlayers.player,gameEvents.eventSubType,teamGameStats")
        stats = get_json(f"stats/games/{game_id}/players?per_page=200")["data"]
        return {
            "id": g["id"],
            "players": [{
                "game_player_id": p["id"], "player_id": p["player_id"], "team_id": p["competition_team_id"],
                "cap": p["jersey_number"], "starter": p["is_starter"], "played": p["is_played"],
                "name": (p.get("player") or {}).get("name"),
            } for p in g["gamePlayers"]],
            "events": [{
                "id": e["id"], "period": e["game_period_id"], "sec": e["seconds_in_period"],
                "team_id": e["competition_team_id"], "player_id": e["player_id"],
                "gk_game_player_id": e["game_goal_keeper_id"],
                "code": (e.get("eventSubType") or {}).get("code"),
                "name": (e.get("eventSubType") or {}).get("name"),
                "score": f'{e["actual_game_home_score"]}-{e["actual_game_away_score"]}',
            } for e in g["gameEvents"]],
            "official_player_stats": stats,
            "official_team_stats": g.get("teamGameStats") or [],
        }
    c = CACHE / f"game_{game_id}.json"
    if not refresh and c.exists() and not json.loads(c.read_text(encoding="utf-8"))["events"]:
        refresh = True  # az üresen letöltött meccset újra lekérjük: a jegyzőkönyv később is felkerülhet az IVR-be
    return cached(f"game_{game_id}.json", f, refresh)


# ----------------------------------------------------------------------------- számítás
def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def compute_game(detail):
    """Eseménylistából játékosonkénti statisztika és pont. Visszaad: {player_id: Counter}, ismeretlen kódok."""
    gp_by_id = {p["game_player_id"]: p for p in detail["players"]}
    stats = defaultdict(Counter)
    unknown = Counter()
    for e in detail["events"]:
        rule = EVENTS.get(e["code"])
        if rule is None:
            unknown[(e["code"], e["name"])] += 1
            continue
        _, fields, pts, gk_fields, gk_pts = rule
        if e["player_id"]:
            s = stats[e["player_id"]]
            for fld in fields:
                s[fld] += 1
            s["points"] += pts
        gk = gp_by_id.get(e["gk_game_player_id"])
        if gk and (gk_fields or gk_pts):
            s = stats[gk["player_id"]]
            for fld in gk_fields:
                s[fld] += 1
            s["points"] += gk_pts
    context_stats(detail, stats)
    for s in stats.values():
        s["points"] = round(s["points"], 2)
    return stats, unknown


def ordered(events):
    """Időrend: negyed, majd a hátralévő idő csökkenő sorrendben (az óra visszafelé jár)."""
    return sorted(events, key=lambda e: (e["period"] or 0, -(e["sec"] or 0), e["id"]))


def is_shot(code):
    return bool(code) and code[0] in "GSM" and code != "GK"


def context_stats(detail, stats):
    """Az esemény-sorrendből levezetett mezők; a szabályok az IVR hivatalos értékeivel 0 eltéréssel egyeznek.
    - shots_with_corner: a sarokdobás előtti utolsó, ugyanabban a negyedben leadott, nem gólt hozó
      és nem büntető lövése ugyanannak a csapatnak (egy lövés egyszer)
    - *_after_timeout: az időkérés utáni első érdemi esemény a kérő csapat lövése
      (kapuscsere, gólpassz, sarokdobás, negyedvége és a saját labdabirtoklás nem szakítja meg)
    - fouled_outs: legalább 3 személyi hiba (EF+EC+PF+EP+EN+SR+ES) a meccsen"""
    ev = ordered(detail["events"])
    used = set()
    for i, e in enumerate(ev):
        if e["code"] == "CT":
            for x in reversed(ev[:i]):
                if x["period"] != e["period"]:
                    break
                if (is_shot(x["code"]) and x["team_id"] == e["team_id"] and x["code"][0] != "G"
                        and x["code"] not in ("SP", "MP")):
                    if x["id"] not in used and x["player_id"]:
                        used.add(x["id"])
                        stats[x["player_id"]]["shots_with_corner"] += 1
                    break
        elif e["code"] == "TO":
            for x in ev[i + 1:]:
                if x["code"] in ("GK", "AS", "CT", "PE") or (x["code"] == "PS" and x["team_id"] == e["team_id"]):
                    continue
                if is_shot(x["code"]) and x["team_id"] == e["team_id"] and x["player_id"]:
                    s = stats[x["player_id"]]
                    goal = x["code"][0] == "G"
                    s["shots_after_timeout"] += 1
                    s["goals_after_timeout"] += goal
                    if x["code"][1] == "X":
                        s["man_up_shots_after_timeout"] += 1
                        s["man_up_goals_after_timeout"] += goal
                break
    for s in stats.values():
        if s["exclusions"] >= 3:
            s["fouled_outs"] = 1


def team_events(detail):
    """Csapatszintű események (időkérés, sarokdobás, labdabirtoklás, sárga lap, kapuscsere) és negyedenkénti gólok."""
    tc = defaultdict(Counter)
    quarters = defaultdict(Counter)
    for e in detail["events"]:
        fld = TEAM_EVENTS.get(e["code"])
        if fld and e["team_id"]:
            tc[e["team_id"]][fld] += 1
        if e["code"] and e["code"][0] == "G" and e["code"] != "GK" and e["team_id"]:
            quarters[e["team_id"]][e["period"]] += 1
    return tc, quarters


def clock(sec):
    return f"{sec // 60}:{sec % 60:02d}" if sec is not None else ""


def validate(detail, computed):
    """Összeveti a számolt értékeket az IVR hivatalos meccsstatisztikájával."""
    diffs = []
    for off in detail["official_player_stats"]:
        mine = computed.get(off["player_id"], Counter())
        for fld in PLAYER_FIELDS + ["points"]:
            key = OFFICIAL_FIELD.get(fld, fld)
            if key not in off:
                continue
            if abs(float(mine[fld]) - float(off[key])) > 1e-6:
                diffs.append((off["player_id"], fld, mine[fld], off[key]))
    return diffs


def pct(a, b):
    return round(100.0 * a / b, 1) if b else ""


def fmt(x):
    return str(x).replace(".", ",") if isinstance(x, float) else x


def write_csv(path: Path, header, rows):
    with path.open("w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(header)
        for r in rows:
            w.writerow([fmt(v) for v in r])


# ----------------------------------------------------------------------------- fő folyamat
def process_competition(comp, games, team, refresh, comps_meta):
    """Egy bajnokság összes lezárt meccse: számítás, validálás, CSV-k, kimutatás. Visszaad: összefoglaló dict."""
    cid, comp_name = comp["id"], comp["name"]
    done = sorted((g for g in games if g["status"] == "completed"), key=lambda g: (g["start"] or "", g["id"]))
    league, total_diffs, all_unknown, failed, empty = [], [], Counter(), [], []
    for n, g in enumerate(done, 1):
        try:
            d = fetch_game_detail(g["id"], refresh)
        except Exception as e:  # egy hibás meccs ne állítsa le az egészet
            failed.append(g["id"])
            print(f"  FIGYELEM: a {g['id']} meccs nem tölthető le ({e}), kimarad.")
            continue
        if not d["events"] and not (g["home_score"] or g["away_score"]):
            # lezártnak jelölt, de üres meccs (nincs még jegyzőkönyv): ne számítson 0–0-s döntetlennek
            empty.append(g["id"])
            continue
        comp_stats, unknown = compute_game(d)
        all_unknown.update(unknown)
        total_diffs += [(g["id"],) + x for x in validate(d, comp_stats)]
        tev, quarters = team_events(d)
        league.append((g, d, comp_stats, tev, quarters))
        if n % 50 == 0:
            print(f"  {n}/{len(done)} meccs")
    if empty:
        print(f"  FIGYELEM: {len(empty)} lezárt meccsnek még nincs eseménylistája, kimarad: {', '.join(map(str, empty))}")
    if not league:
        return None
    tnames = {}
    for g in games:
        tnames[g["home"]["id"]] = g["home"]["name"]; tnames[g["away"]["id"]] = g["away"]["name"]
    lg_dir = OUT / f"{cid}_bajnoksag"
    lg_dir.mkdir(parents=True, exist_ok=True)

    # a megadott csapat részletes CSV-i, ha szerepel ebben a bajnokságban
    team_id = None
    tkey = norm(team) if team else ""
    if tkey:
        hit = next((t for t in tnames if tkey in norm(tnames[t])), None)
        if hit is not None:
            team_id = hit
            tdir = OUT / f"{cid}_{norm(tnames[hit])}"
            write_team_csv(tdir, hit, tnames[hit], [b for b in league if hit in (b[0]["home"]["id"], b[0]["away"]["id"])])
            (tdir / "kimutatas.html").write_text(
                f'<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=../{lg_dir.name}/kimutatas.html">'
                f'<title>Átirányítás</title><a href="../{lg_dir.name}/kimutatas.html">Tovább a kimutatásra</a>', encoding="utf-8")

    # bajnoksági játékos-összesítő
    season, names = defaultdict(Counter), {}
    for g, d, cs, tev, quarters in league:
        for p in d["players"]:
            if p["played"]:
                key = (p["player_id"], p["team_id"])
                names[key] = p["name"]
                season[key]["games"] += 1
                season[key].update(cs.get(p["player_id"], Counter()))
    rows = [[tnames.get(tid, ""), names[(pid, tid)], s["games"], round(s["points"], 2), round(s["points"] / s["games"], 2),
             pct(s["goals"], s["shots"]), pct(s["saves"], s["saves"] + s["goals_conceded"])] + [s[f] for f in PLAYER_FIELDS]
            for (pid, tid), s in season.items()]
    rows.sort(key=lambda r: -r[3])
    write_csv(lg_dir / "jatekosok_szezon.csv", ["Csapat", "Név", "Meccs", "Pont", "Pont/meccs", "Lövés %", "Védés %"]
              + [HU[f] for f in PLAYER_FIELDS], rows)
    write_csv(lg_dir / "validalas.csv", ["Meccs", "Játékos", "Mező", "Számolt", "Hivatalos"], total_diffs)
    html, size = dashboard.build_league(lg_dir, cid, comp_name, team_id, tnames, league, comps_meta)
    bad = len({x[0] for x in total_diffs})
    print(f"  {len(league)} meccs, {len(tnames)} csapat; IVR-egyezés: {len(league) - bad}/{len(league)} meccs"
          + (f", {len(total_diffs)} eltérő mező" if total_diffs else "") + f"; {size // 1024} KB")
    if all_unknown:
        print("  FIGYELEM, ismeretlen eseménykódok (nem számoltuk):", dict(all_unknown))
    return {"id": cid, "name": comp_name, "cat": category(comp), "games": len(league), "teams": len(tnames),
            "diff_games": bad, "diffs": len(total_diffs), "failed": failed, "unknown": dict(all_unknown),
            "edzoi": felkeszules.csomag(comp, games, league) if felkeszules.kell(comp) else None}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--competition", type=int, nargs="*", default=[],
                    help="IVR bajnokság-azonosító(k), pl. 2221 (Telekom Országos Fiú A1 Gyermek). Ha nincs megadva: az aktuális szezon összes bajnoksága.")
    ap.add_argument("--season", type=int, help="IVR szezon-azonosító (alapértelmezés: az aktuális szezon)")
    ap.add_argument("--team", default="MA-KA Szentes", help="csapatnév: ahol szerepel, ott elkészülnek a csapat CSV-i, és a kimutatás vele nyílik meg")
    ap.add_argument("--refresh", action="store_true", help="a meccsadatok újratöltése a cache helyett")
    a = ap.parse_args()

    all_comps = fetch_competitions(a.season)
    if a.competition:
        known = {c["id"]: c for c in all_comps}
        comps = [known.get(i) or {"id": i, "sort": 0, "gender": "",
                                  "name": get_json(f"competitions/{i}")["name"]} for i in a.competition]
    else:
        comps = all_comps
    # első kör: meccslisták, hogy a kimutatások bajnokságválasztója előre ismerje a teljes listát
    lists = {}
    for c in comps:
        lists[c["id"]] = fetch_games(c["id"], a.refresh)
    active = [c for c in comps if any(g["status"] == "completed" for g in lists[c["id"]])]
    print(f"{len(comps)} bajnokság, ebből {len(active)}-ban van lejátszott meccs.")
    comps_meta = [{"id": c["id"], "name": c["name"], "cat": category(c)} for c in active]

    infos = []
    for k, c in enumerate(active, 1):
        print(f"\n[{k}/{len(active)}] {c['name']} ({c['id']})")
        info = process_competition(c, lists[c["id"]], a.team, a.refresh, comps_meta)
        if info:
            infos.append(info)

    edzoi = {i["id"]: i["edzoi"] for i in infos}
    csomagok = [edzoi.get(c["id"]) or felkeszules.csomag(c, lists[c["id"]], []) for c in comps if felkeszules.kell(c)]
    felkeszules.adatlapok(csomagok, get_json)
    felkeszules.ment(csomagok)
    site = dashboard.build_site(OUT, infos)
    print(f"\nKész: {len(infos)} bajnokság, {sum(i['games'] for i in infos)} meccs.")
    tot_bad = sum(i["diff_games"] for i in infos)
    print(f"Összevetés az IVR hivatalos meccsstatisztikájával: {sum(i['games'] for i in infos) - tot_bad} meccs teljesen egyezik, "
          f"{tot_bad} meccsen van eltérés (bajnokságonként: output/<id>_bajnoksag/validalas.csv).")
    print("  Ezek az IVR összesítő táblája és az eseménylista közötti ellentmondások; a kimutatás az eseménylistából számol.")
    failed = [g for i in infos for g in i["failed"]]
    if failed:
        print(f"FIGYELEM: {len(failed)} meccs letöltése nem sikerült, kimaradt: {failed[:20]}")
    unknown = Counter()
    for i in infos:
        unknown.update(i["unknown"])
    if unknown:
        print("FIGYELEM, ismeretlen eseménykódok:", dict(unknown))
    print(f"Nyitóoldal: {OUT / 'index.html'}")
    print(f"Webes változat (GitHub Pages): {site}")


def write_team_csv(outdir, team_id, team_name, bundle):
    """A kiválasztott csapat CSV-i (meccsek, játékosok, csapatstatisztika, események)."""
    outdir.mkdir(parents=True, exist_ok=True)
    names, caps = {}, defaultdict(set)
    per_game_rows, match_rows, team_rows, event_rows = [], [], [], []
    season = defaultdict(Counter)
    for g, d, comp, tev, quarters in bundle:
        home = g["home"]["id"] == team_id
        opp = g["away"] if home else g["home"]
        gf, ga = (g["home_score"], g["away_score"]) if home else (g["away_score"], g["home_score"])
        res = "GY" if gf > ga else ("V" if gf < ga else "D")
        date = (g["start"] or "")[:10]
        periods = sorted({p for q in quarters.values() for p in q} | {1, 2, 3, 4})
        qstr = ", ".join(("ötösök " if p == 5 else "") + f"{quarters[team_id][p]}-{quarters[opp['id']][p]}" for p in periods)
        match_rows.append([date, g["id"], "hazai" if home else "vendég", opp["name"], gf, ga, res, qstr, g["report_pdf"] or ""])
        for side_id, label in ((team_id, team_name), (opp["id"], opp["name"])):
            tc = Counter()
            for p in d["players"]:
                if p["team_id"] == side_id:
                    tc.update(comp.get(p["player_id"], Counter()))
            team_rows.append([date, g["id"], label, "saját" if side_id == team_id else "ellenfél"]
                             + [tc[f] for f in PLAYER_FIELDS] + [tev[side_id][f] for f in TEAM_FIELDS]
                             + [round(tc["points"], 2)])
        gp_by_id = {p["game_player_id"]: p for p in d["players"]}
        by_pid = {p["player_id"]: p for p in d["players"]}
        tname = {team_id: team_name, opp["id"]: opp["name"]}
        for e in ordered(d["events"]):
            p = by_pid.get(e["player_id"], {})
            gk = gp_by_id.get(e["gk_game_player_id"], {})
            rule = EVENTS.get(e["code"])
            event_rows.append([date, g["id"], e["period"], clock(e["sec"]), tname.get(e["team_id"], ""),
                               p.get("cap", ""), p.get("name", ""), e["code"], e["name"],
                               rule[2] if rule and e["player_id"] else "",
                               gk.get("name", "") if e["code"] and e["code"][0] in "GS" and e["code"] != "GK" else "",
                               e["score"]])
        for p in d["players"]:
            if p["team_id"] != team_id:
                continue
            pid = p["player_id"]
            names[pid] = p["name"]
            s = comp.get(pid, Counter())
            if p["played"]:
                caps[pid].add(p["cap"])
                season[pid]["games"] += 1
                season[pid]["starts"] += int(bool(p["starter"]))
                season[pid].update(s)
            per_game_rows.append([date, g["id"], opp["name"], p["cap"], p["name"], "igen" if p["played"] else "nem"]
                                 + [s[f] for f in PLAYER_FIELDS] + [s["points"]])

    fields_hu = [HU[f] for f in PLAYER_FIELDS]
    write_csv(outdir / "meccsek.csv", ["Dátum", "Meccs ID", "Helyszín", "Ellenfél", "Lőtt", "Kapott", "Eredmény", "Negyedek", "Jegyzőkönyv PDF"], match_rows)
    write_csv(outdir / "jatekos_meccsenkent.csv", ["Dátum", "Meccs ID", "Ellenfél", "Sapka", "Név", "Játszott"] + fields_hu + ["Pont"], per_game_rows)
    write_csv(outdir / "csapat_meccsenkent.csv", ["Dátum", "Meccs ID", "Csapat", "Oldal"] + fields_hu + [HU[f] for f in TEAM_FIELDS] + ["Pont"], team_rows)
    write_csv(outdir / "esemenyek.csv", ["Dátum", "Meccs ID", "Negyed", "Hátralévő idő", "Csapat", "Sapka", "Név", "Kód", "Esemény",
                                         "Pont (végrehajtó)", "Kapus", "Állás"], event_rows)
    summary = []
    for pid, s in season.items():
        s["points"] = round(s["points"], 2)
        summary.append([names[pid], "/".join(str(c) for c in sorted(caps[pid])), s["games"], s["starts"], s["points"],
                        round(s["points"] / s["games"], 2) if s["games"] else 0,
                        round(s["goals"] / s["games"], 2) if s["games"] else 0,
                        pct(s["goals"], s["shots"]), pct(s["saves"], s["saves"] + s["goals_conceded"])]
                       + [s[f] for f in PLAYER_FIELDS])
    summary.sort(key=lambda r: -r[4])
    write_csv(outdir / "jatekos_szezon.csv",
              ["Név", "Sapka", "Meccs", "Kezdő", "Pont", "Pont/meccs", "Gól/meccs", "Lövés %", "Védés %"] + fields_hu, summary)
    w = sum(1 for r in match_rows if r[6] == "GY"); l = sum(1 for r in match_rows if r[6] == "V")
    print(f"{team_name}: {len(match_rows)} meccs – {w} győzelem, {len(match_rows) - w - l} döntetlen, {l} vereség; "
          f"gólarány {sum(r[4] for r in match_rows)}:{sum(r[5] for r in match_rows)}")


if __name__ == "__main__":
    main()
