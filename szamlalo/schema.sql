-- Csak összesített számok maradnak meg. A latogato és a so tábla legfeljebb két napig él (a napi takarítás törli).
CREATE TABLE IF NOT EXISTS megnyitas (nap TEXT, baj TEXT, nezet TEXT, n INTEGER NOT NULL, PRIMARY KEY (nap, baj, nezet)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS napi      (nap TEXT PRIMARY KEY, latogato INTEGER NOT NULL, mobil INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS forras    (nap TEXT, host TEXT, n INTEGER NOT NULL, PRIMARY KEY (nap, host)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS latogato  (nap TEXT, kod TEXT, n INTEGER NOT NULL, PRIMARY KEY (nap, kod)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS so        (nap TEXT PRIMARY KEY, ertek TEXT NOT NULL) WITHOUT ROWID;
