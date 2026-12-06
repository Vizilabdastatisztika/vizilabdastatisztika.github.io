// Látogatottság-számláló (Cloudflare Worker + D1).
//   POST /h          egy megnyitás a weboldalról: {c: bajnokság-azonosító vagy "index", v: nézet, r: honnan jött, m: telefon-e}
//   GET  /           statisztikaoldal, GET /adat.json: ugyanaz adatként. Mindkettőhöz jelszó kell (STAT_JELSZO titok).
// IP-címet és böngészőazonosítót nem tárol: a napi látogatót egy naponta új, véletlen sóval képzett kód különbözteti meg,
// a sót és a kódokat a napi takarítás törli. Azt, hogy melyik csapatot vagy játékost nézik, az oldal el sem küldi.
import PAGE from './stat.html';

const NEZET = new Set(['index', 'szezon', 'meccs', 'jatekos', 'osszehasonlitas']);
const ROBOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|httpclient|facebookexternalhit|^$/i;
const NAPI_KORLAT = 400;      // egy látogatótól naponta legfeljebb ennyi megnyitás számít
const FORRAS_KORLAT = 200;    // naponta legfeljebb ennyi különböző forrásoldal
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const nap = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Budapest'}).format(d);
const elotte = (n, k) => { const d = new Date(n + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };

async function napiSo(db, ma) {
  await db.prepare('INSERT OR IGNORE INTO so VALUES (?, ?)').bind(ma, hex(crypto.getRandomValues(new Uint8Array(32)))).run();
  return (await db.prepare('SELECT ertek FROM so WHERE nap = ?').bind(ma).first()).ertek;
}

async function szamol(req, env) {
  const cors = {'Access-Control-Allow-Origin': env.OLDAL, 'Vary': 'Origin'};
  const kesz = s => new Response(null, {status: s, headers: cors});
  const ua = req.headers.get('User-Agent') || '';
  if (req.headers.get('Origin') !== env.OLDAL) return kesz(403);
  if (ROBOT.test(ua)) return kesz(204);
  const txt = await req.text();
  let h; try { h = txt.length <= 400 ? JSON.parse(txt) : null; } catch { h = null; }
  if (!h || typeof h.c !== 'string' || !NEZET.has(h.v) || !(h.v === 'index' ? h.c === 'index' : /^\d{4,5}$/.test(h.c))) return kesz(400);
  const db = env.DB, ma = nap();
  const kod = (await sha([await napiSo(db, ma), req.headers.get('CF-Connecting-IP') || '', ua].join('|'))).slice(0, 24);
  const l = await db.prepare('INSERT INTO latogato VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1 RETURNING n').bind(ma, kod).first();
  if (l.n > NAPI_KORLAT) return kesz(204);
  const st = [db.prepare('INSERT INTO megnyitas VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1').bind(ma, h.c, h.v)];
  if (l.n === 1) {
    const m = h.m === true ? 1 : 0;
    st.push(db.prepare('INSERT INTO napi VALUES (?1, 1, ?2) ON CONFLICT DO UPDATE SET latogato = latogato + 1, mobil = mobil + ?2').bind(ma, m));
  }
  if (typeof h.r === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h.r) && h.r.length <= 60 && h.r !== new URL(env.OLDAL).hostname)
    st.push(db.prepare(`INSERT INTO forras SELECT ?1, ?2, 1 WHERE (SELECT COUNT(*) FROM forras WHERE nap = ?1) < ${FORRAS_KORLAT}
      OR EXISTS (SELECT 1 FROM forras WHERE nap = ?1 AND host = ?2) ON CONFLICT DO UPDATE SET n = n + 1`).bind(ma, h.r));
  await db.batch(st);
  return kesz(204);
}

// Jelszó: HTTP Basic, a felhasználónév mindegy. Beállított jelszó nélkül zárva marad.
async function belephet(req, env) {
  const a = req.headers.get('Authorization') || '';
  if (!env.STAT_JELSZO || !a.startsWith('Basic ')) return false;
  let p; try { p = new TextDecoder().decode(Uint8Array.from(atob(a.slice(6)), c => c.charCodeAt(0))); } catch { return false; }
  const [x, y] = await Promise.all([sha(p.slice(p.indexOf(':') + 1)), sha(env.STAT_JELSZO)]);
  return crypto.subtle.timingSafeEqual(enc.encode(x), enc.encode(y));
}

async function adat(db, napok) {
  const ma = nap(), tol = elotte(ma, napok - 1);
  const [a, b, c, d] = await db.batch([
    db.prepare('SELECT nap, SUM(n) n FROM megnyitas WHERE nap >= ? GROUP BY nap').bind(tol),
    db.prepare('SELECT nap, latogato, mobil FROM napi WHERE nap >= ?').bind(tol),
    db.prepare('SELECT baj, nezet, SUM(n) n FROM megnyitas WHERE nap >= ? GROUP BY baj, nezet').bind(tol),
    db.prepare('SELECT host, SUM(n) n FROM forras WHERE nap >= ? GROUP BY host ORDER BY n DESC LIMIT 15').bind(tol)]);
  const M = Object.fromEntries(a.results.map(r => [r.nap, r.n])), L = Object.fromEntries(b.results.map(r => [r.nap, r]));
  const sor = []; for (let k = napok - 1; k >= 0; k--) { const n = elotte(ma, k); sor.push({nap: n, megnyitas: M[n] || 0, latogato: L[n]?.latogato || 0, mobil: L[n]?.mobil || 0}); }
  return {ma, napok: sor, nezetek: c.results, forrasok: d.results};
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), alap = {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'};
    if (u.pathname === '/h') return req.method === 'POST' ? szamol(req, env) : new Response(null, {status: 405});
    if (req.method !== 'GET' || !['/', '/adat.json'].includes(u.pathname)) return new Response('Nincs ilyen oldal.', {status: 404, headers: alap});
    if (!await belephet(req, env)) return new Response('Jelszó szükséges.', {status: 401, headers: {...alap, 'Content-Type': 'text/plain; charset=utf-8', 'WWW-Authenticate': 'Basic realm="Latogatottsag", charset="UTF-8"'}});
    if (u.pathname === '/adat.json') return Response.json(await adat(env.DB, Math.min(400, Math.max(1, parseInt(u.searchParams.get('nap')) || 30))), {headers: alap});
    return new Response(PAGE.replaceAll('__OLDAL__', env.OLDAL), {headers: {...alap, 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' ${env.OLDAL}; base-uri 'none'; form-action 'none'`}});
  },
  async scheduled(ev, env) {
    const teg = elotte(nap(), 1);
    await env.DB.batch(['latogato', 'so'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE nap < ?`).bind(teg)));
  },
};
