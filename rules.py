"""
Pontszámítási és statisztikai szabályok az MVLSZ IVR (ivr.waterpolo.hu) eseménylistájához.

Minden eseménynek van egy altípus-kódja (eventSubType.code). Az esemény
  - a végrehajtó játékoshoz (event.player_id) ír statisztikát és pontot,
  - lövéseknél a védekező kapushoz (event.game_goal_keeper_id) is (védés / kapott gól).

A súlyokat az IVR hivatalos 'points' mezőjéből fejtettük vissza (lásd MODSZERTAN.md):
2026/27-es idény, 8 bajnokság, 2042 játékos-szezon sor és 408 játékos-meccs sor
alapján 0 eltéréssel.
"""

# code: (magyar név, a játékosnál növelt mezők, játékos pont, kapusnál növelt mezők, kapus pont)
EVENTS = {
    # --- Gólok ---------------------------------------------------------------
    "GA": ("Akciógól",                 ["goals", "shots", "action_goals", "action_shots"],           1.5, ["goals_conceded", "action_shot_saves_missed"], 0.0),
    "GC": ("Centergól",                ["goals", "shots", "center_goals", "center_shots"],           1.5, ["goals_conceded", "center_shot_saves_missed"], 0.0),
    "GF": ("Szabaddobásgól",           ["goals", "shots", "free_throw_goals", "free_throw_shots"],   1.5, ["goals_conceded", "free_throw_saves_missed"], 0.0),
    "GT": ("Megúszásgól (ziccer)",     ["goals", "shots", "fast_break_goals", "fast_break_shots"],   1.5, ["goals_conceded", "fast_break_saves_missed"], 0.0),
    "GH": ("Gól hátrányból",           ["goals", "shots", "man_down_goals", "man_down_shots"],       1.5, ["goals_conceded", "man_down_shot_saves_missed"], 0.0),
    "GX": ("Gól emberelőnyből",        ["goals", "shots", "man_up_goals", "man_up_shots"],           1.0, ["goals_conceded", "man_up_shot_saves_missed"], 0.0),
    "GP": ("Büntetődobás - gól",       ["goals", "shots", "penalty_goals", "penalty_shots"],         0.5, ["goals_conceded", "penalty_shot_saves_missed"], 0.0),
    # --- Kapus által védett lövések ----------------------------------------------------
    "SA": ("Kivédett lövés",           ["shots", "saved_shots", "action_shots"],                    -0.3, ["saves", "saved_action_shots"], 0.3),
    "SC": ("Kivédett centerlövés",     ["shots", "saved_shots", "center_shots"],                    -0.3, ["saves", "saved_center_shots"], 0.3),
    "SF": ("Kivédett szabaddobás",     ["shots", "saved_shots", "free_throw_shots"],                -0.3, ["saves", "saved_free_throws"], 0.3),
    "SH": ("Kivédett lövés hátrányból",["shots", "saved_shots", "man_down_shots"],                  -0.3, ["saves", "saved_man_down_shots"], 0.3),
    "SX": ("Kivédett lövés előnyből",  ["shots", "saved_shots", "man_up_shots"],                    -0.3, ["saves", "saved_man_up_shots"], 0.3),
    "ST": ("Kivédett ziccer",          ["shots", "saved_shots", "fast_break_shots"],                -0.5, ["saves", "saved_fast_breaks"], 0.5),
    "SP": ("Büntetődobás - kivédve",   ["shots", "saved_shots", "penalty_shots", "penalty_misses"], -0.7, ["saves", "saved_penalty_shots"], 0.7),
    # --- Kihagyott lövések (mellé / kapufa / blokk) ------------------------------------------
    "MA": ("Kihagyott lövés",          ["shots", "missed_shots", "action_shots"],                   -0.4, [], 0.0),
    "MC": ("Kihagyott centerlövés",    ["shots", "missed_shots", "center_shots"],                   -0.4, [], 0.0),
    "MF": ("Kihagyott szabaddobás",    ["shots", "missed_shots", "free_throw_shots"],               -0.4, [], 0.0),
    "MH": ("Kihagyott lövés hátrányból",["shots", "missed_shots", "man_down_shots"],                -0.4, [], 0.0),
    "MX": ("Kihagyott lövés előnyből", ["shots", "missed_shots", "man_up_shots"],                   -0.4, [], 0.0),
    "MT": ("Kihagyott ziccer",         ["shots", "missed_shots", "fast_break_shots"],               -0.6, [], 0.0),
    # A kihagyott büntető NEM kap extra -0,1-et (nem számít bele a missed_shots-ba)
    "MP": ("Büntetődobás - kihagyott", ["shots", "penalty_shots", "penalty_misses"],                -0.7, [], 0.0),
    # --- Hibák, kiállítások -------------------------------------------------------------
    "EF": ("Kiállítás 20 mp mezőnyből",["exclusions", "exclusion_from_field"],                     -0.3, [], 0.0),
    "EC": ("Kiállítás 20 mp centerből",["exclusions", "exclusion_from_center"],                    -0.3, [], 0.0),
    "PF": ("Büntető hiba (5 m-est okozott)", ["exclusions", "exclusion_with_penalty"],             -0.5, [], 0.0),
    # a büntető mellé egy másik játékos kiállítása: személyi hiba, emberelőnyt ad, de az IVR pontszámításában nem szerepel
    "EP": ("Kiállítás büntetővel",     ["exclusions"],                                              0.0, [], 0.0),
    "EN": ("Kiállítás 4 percre (brutalitás)", ["exclusions", "exclusion_4min"],                    -2.5, [], 0.0),
    "SR": ("Cserés kiállítás piroslappal (durvaság)", ["exclusions", "exclusion_with_substitution", "red_cards"], -1.5, [], 0.0),
    "ES": ("Kiállítás cserével (durvaság)", ["exclusions", "exclusion_with_substitution"], -1.5, [], 0.0),
    "RC": ("Piroslap",                 [],                                                          0.0, [], 0.0),
    "TF": ("Támadóhiba",               ["offensive_fouls"],                                         -0.2, [], 0.0),
    # --- Kiharcolt / pozitív események --------------------------------------------------------
    "ER": ("Kiállítás róla (kiharcolt emberelőny)", ["exclusions_drawn"],                           0.3, [], 0.0),
    "PR": ("Büntető róla (kiharcolt 5 m-es)",       ["penalties_drawn"],                            0.7, [], 0.0),
    "AS": ("Gólpassz",                 ["assists"],                                                  0.5, [], 0.0),
    "TA": ("Labdaszerzés",             ["steals"],                                                   0.3, [], 0.0),
    # --- Rögzített, de 0 pontot érő események ---------------------------------------------
    "BR": ("Blokk",                    ["blocks"],                                                   0.0, [], 0.0),
    "CS": ("Labdaelhozás (megnyert sprint)", ["sprints_won"],                                       0.0, [], 0.0),
    "CT": ("Sarokdobás",               [],                                                           0.0, [], 0.0),
    "PS": ("Labdabirtoklás",           [],                                                           0.0, [], 0.0),
    "YC": ("Sárgalap",                 [],                                                           0.0, [], 0.0),
    "TO": ("Időkérés",                 [],                                                           0.0, [], 0.0),
    "PE": ("Negyedidő vége",           [],                                                           0.0, [], 0.0),
    "GK": ("Kapuscsere",               [],                                                           0.0, [], 0.0),
}

# Az IVR-ben létező, de a vizsgált meccseken eseményként nem látott tételek súlya
# (a szezon-összesítőkből illesztve): kiállítás cserével (brutalitás / durvaság) -1,5,
# piros lap 0, kipontozódás (3. személyi hiba) 0, sárga lap 0.

# Csapatszintű események (nincs hozzájuk játékos): kód -> csapatmező
TEAM_EVENTS = {
    "TO": "timeouts",          # időkérés
    "CT": "corners_won",       # sarokdobás (annak a csapatnak, amelyik lőtt)
    "PS": "possessions",       # labdabirtoklás-váltás (a labdát megszerző csapatnál)
    "YC": "yellow_cards",      # sárga lap (edző / kispad)
    "GK": "goalkeeper_changes",
}

# A játékos-összesítő oszlopai (sorrend = CSV oszlopsorrend)
PLAYER_FIELDS = [
    "goals", "shots", "missed_shots", "saved_shots", "shots_with_corner",
    "action_goals", "action_shots", "center_goals", "center_shots",
    "free_throw_goals", "free_throw_shots", "fast_break_goals", "fast_break_shots",
    "man_up_goals", "man_up_shots", "man_down_goals", "man_down_shots",
    "penalty_goals", "penalty_shots", "penalty_misses",
    "goals_after_timeout", "shots_after_timeout", "man_up_goals_after_timeout", "man_up_shots_after_timeout",
    "assists", "steals", "blocks", "sprints_won",
    "exclusions_drawn", "penalties_drawn",
    "exclusions", "exclusion_from_field", "exclusion_from_center", "exclusion_with_penalty", "exclusion_4min",
    "fouled_outs", "offensive_fouls",
    "saves", "goals_conceded",
    "saved_action_shots", "action_shot_saves_missed", "saved_center_shots", "center_shot_saves_missed",
    "saved_free_throws", "free_throw_saves_missed", "saved_fast_breaks", "fast_break_saves_missed",
    "saved_man_up_shots", "man_up_shot_saves_missed", "saved_man_down_shots", "man_down_shot_saves_missed",
    "saved_penalty_shots", "penalty_shot_saves_missed",
]

TEAM_FIELDS = list(TEAM_EVENTS.values())

# A saját mezőnevek megfelelője az IVR hivatalos statisztikájában (validáláshoz)
OFFICIAL_FIELD = {
    "exclusions_drawn": "exclusions_against",
    "penalties_drawn": "penalty_from",
    "goals_conceded": "saves_missed",
}

HU = {
    "goals": "Gól", "shots": "Lövés", "missed_shots": "Mellé/kihagyott", "saved_shots": "Kivédett lövése",
    "shots_with_corner": "Sarokdobást hozó lövés",
    "action_goals": "Akciógól", "action_shots": "Akciólövés", "center_goals": "Centergól", "center_shots": "Centerlövés",
    "free_throw_goals": "Szabaddobásgól", "free_throw_shots": "Szabaddobás-lövés",
    "fast_break_goals": "Ziccergól", "fast_break_shots": "Ziccerlövés",
    "man_up_goals": "Emberelőny-gól", "man_up_shots": "Emberelőny-lövés",
    "man_down_goals": "Hátrány-gól", "man_down_shots": "Hátrány-lövés",
    "penalty_goals": "Büntetőgól", "penalty_shots": "Büntető", "penalty_misses": "Kihagyott büntető",
    "goals_after_timeout": "Gól időkérés után", "shots_after_timeout": "Lövés időkérés után",
    "man_up_goals_after_timeout": "Előnygól időkérés után", "man_up_shots_after_timeout": "Előnylövés időkérés után",
    "assists": "Gólpassz", "steals": "Labdaszerzés", "blocks": "Blokk", "sprints_won": "Megnyert sprint",
    "exclusions_drawn": "Kiharcolt kiállítás", "penalties_drawn": "Kiharcolt büntető",
    "exclusions": "Kiállítás össz.", "exclusion_from_field": "Kiállítás mezőny", "exclusion_from_center": "Kiállítás center",
    "exclusion_with_penalty": "Okozott büntető", "exclusion_4min": "4 perces kiállítás",
    "fouled_outs": "Kipontozódás", "offensive_fouls": "Támadóhiba",
    "saves": "Védés", "goals_conceded": "Kapott gól",
    "saved_action_shots": "Védés akció", "action_shot_saves_missed": "Kapott akció",
    "saved_center_shots": "Védés center", "center_shot_saves_missed": "Kapott center",
    "saved_free_throws": "Védés szabaddobás", "free_throw_saves_missed": "Kapott szabaddobás",
    "saved_fast_breaks": "Védés ziccer", "fast_break_saves_missed": "Kapott ziccer",
    "saved_man_up_shots": "Védés emberhátrányban", "man_up_shot_saves_missed": "Kapott emberhátrányban",
    "saved_man_down_shots": "Védés emberelőnyben", "man_down_shot_saves_missed": "Kapott emberelőnyben",
    "saved_penalty_shots": "Védett büntető", "penalty_shot_saves_missed": "Kapott büntető",
    "timeouts": "Időkérés", "corners_won": "Kiharcolt sarokdobás", "possessions": "Labdabirtoklás",
    "yellow_cards": "Sárga lap", "goalkeeper_changes": "Kapuscsere",
    "points": "Pont",
}

# Pontösszetevők a kimutatáshoz: mely eseményekből jön a játékos pontja (kód -> csoport)
PT_BUCKET = {
    **{c: "goal" for c in ("GA", "GC", "GF", "GT", "GH", "GX", "GP")},
    "ER": "drawn", "PR": "drawn",
    "AS": "assist",
    "TA": "steal",
    **{c: "miss" for c in ("SA", "SC", "SF", "SH", "SX", "ST", "SP", "MA", "MC", "MF", "MH", "MX", "MT", "MP")},
    **{c: "foul" for c in ("EF", "EC", "PF", "EP", "EN", "SR", "ES", "TF")},
}
PT_BUCKET_GK = "save"  # kapusként szerzett pont (védések)
