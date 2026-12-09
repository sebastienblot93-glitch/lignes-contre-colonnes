// Temps du sudoku solo : chronométrés par le serveur, enregistrés par pseudo et par jour.
// Avec DATABASE_URL (Postgres, par exemple Neon), les temps sont durables ; sans, ils restent
// en mémoire et disparaissent au redémarrage du serveur.
'use strict';
const crypto = require('crypto');
const L = require('./public/engine.js');
const SOLO = require('./public/solo.js');

const HINT_PENALTY = 30000; // chaque indice ajoute 30 s au temps officiel
const SECRET = process.env.SCORE_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SCORE_SECRET) console.warn('SCORE_SECRET absent : les parties en cours ne survivront pas à un redémarrage.');

const dayOf = date => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(date); // AAAA-MM-JJ
const keyOf = pseudo => pseudo.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const cleanPseudo = p => (typeof p === 'string' ? p.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, 20) : '');

// ---------- Jeton de partie signé : le serveur n'a rien à retenir pendant la partie ----------
const b64 = s => Buffer.from(s).toString('base64url');
const sign = data => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
function startGame(level) {
  const lv = SOLO.LEVELS.find(x => x.id === level);
  if (!lv) return null;
  const { givens } = SOLO.newSolo(level, () => crypto.randomInt(1 << 30) / (1 << 30));
  const body = b64(JSON.stringify({ l: level, g: givens.join(''), t: Date.now(), n: crypto.randomBytes(9).toString('base64url') }));
  return { token: body + '.' + sign(body), givens };
}
function readToken(token) {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const want = sign(body);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
}
// Grille complète, conforme aux chiffres de départ et sans doublon : c'est la solution (unique).
function validGrid(givens, grid) {
  if (!Array.isArray(grid) || grid.length !== 81) return false;
  for (let i = 0; i < 81; i++) {
    const v = grid[i];
    if (!Number.isInteger(v) || v < 1 || v > 9) return false;
    if (givens[i] && givens[i] !== v) return false;
    for (let j = i + 1; j < 81; j++) if (grid[j] === v && L.same(i, j)) return false;
  }
  return true;
}

// ---------- Stockage ----------
function memoryStore() {
  const rows = [];
  const best = (filter, level) => {
    const by = new Map();
    for (const r of rows) if (r.level === level && filter(r)) { const b = by.get(r.pseudo_key); if (!b || r.ms < b.ms) by.set(r.pseudo_key, r); }
    return [...by.values()].sort((a, b) => a.ms - b.ms);
  };
  return {
    kind: 'mémoire',
    async init() {},
    async add(r) { if (rows.some(x => x.nonce === r.nonce)) return false; rows.push({ ...r, created_at: new Date() }); return true; },
    async board(level, day) { return { today: best(r => r.day === day, level).slice(0, 10), all: best(() => true, level).slice(0, 10) }; },
    async rank(level, day, ms, key) {
      const n = list => list.filter(r => r.pseudo_key !== key && r.ms < ms).length + 1;
      return { today: n(best(r => r.day === day, level)), all: n(best(() => true, level)) };
    },
    async player(key) { return rows.filter(r => r.pseudo_key === key).sort((a, b) => b.created_at - a.created_at).slice(0, 300); },
    async top() {
      const by = new Map();
      for (const r of rows) {
        const b = by.get(r.pseudo_key);
        if (!b || r.level > b.level || (r.level === b.level && r.ms < b.ms)) by.set(r.pseudo_key, { ...r, pseudo: b && b.created_at > r.created_at ? b.pseudo : r.pseudo });
      }
      return [...by.values()].sort((a, b) => b.level - a.level || a.ms - b.ms).slice(0, 10).map(r => ({ pseudo: r.pseudo, level: r.level, ms: r.ms }));
    },
  };
}

function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false }, max: 4 });
  const bestSql = where => `SELECT pseudo, ms, hints, day FROM (
      SELECT DISTINCT ON (pseudo_key) pseudo, pseudo_key, ms, hints, to_char(day, 'YYYY-MM-DD') AS day
      FROM solo_scores WHERE level = $1 ${where} ORDER BY pseudo_key, ms ASC) b ORDER BY ms ASC LIMIT 10`;
  const rankSql = where => `SELECT count(*)::int + 1 AS r FROM (
      SELECT pseudo_key, min(ms) AS ms FROM solo_scores WHERE level = $1 AND pseudo_key <> $3 ${where} GROUP BY pseudo_key) b WHERE ms < $2`;
  return {
    kind: 'Postgres',
    async init() {
      await pool.query(`CREATE TABLE IF NOT EXISTS solo_scores (
        id bigserial PRIMARY KEY, pseudo text NOT NULL, pseudo_key text NOT NULL,
        level smallint NOT NULL, ms integer NOT NULL, raw_ms integer NOT NULL, hints smallint NOT NULL,
        day date NOT NULL, nonce text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query('CREATE INDEX IF NOT EXISTS solo_scores_level ON solo_scores (level, ms)');
      await pool.query('CREATE INDEX IF NOT EXISTS solo_scores_player ON solo_scores (pseudo_key, created_at DESC)');
    },
    async add(r) {
      const q = await pool.query(`INSERT INTO solo_scores (pseudo, pseudo_key, level, ms, raw_ms, hints, day, nonce)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (nonce) DO NOTHING`, [r.pseudo, r.pseudo_key, r.level, r.ms, r.raw_ms, r.hints, r.day, r.nonce]);
      return q.rowCount === 1;
    },
    async board(level, day) {
      const [t, a] = await Promise.all([pool.query(bestSql('AND day = $2'), [level, day]), pool.query(bestSql(''), [level])]);
      return { today: t.rows, all: a.rows };
    },
    async rank(level, day, ms, key) {
      const [t, a] = await Promise.all([pool.query(rankSql('AND day = $4'), [level, ms, key, day]), pool.query(rankSql(''), [level, ms, key])]);
      return { today: t.rows[0].r, all: a.rows[0].r };
    },
    async top() {
      const q = await pool.query(`WITH best AS (
          SELECT DISTINCT ON (pseudo_key) pseudo_key, level, ms FROM solo_scores ORDER BY pseudo_key, level DESC, ms ASC),
        names AS (SELECT DISTINCT ON (pseudo_key) pseudo_key, pseudo FROM solo_scores ORDER BY pseudo_key, created_at DESC)
        SELECT n.pseudo, b.level, b.ms FROM best b JOIN names n USING (pseudo_key) ORDER BY b.level DESC, b.ms ASC LIMIT 10`);
      return q.rows;
    },
    async player(key) {
      const q = await pool.query(`SELECT pseudo, level, ms, raw_ms, hints, to_char(day, 'YYYY-MM-DD') AS day, created_at
        FROM solo_scores WHERE pseudo_key = $1 ORDER BY created_at DESC LIMIT 300`, [key]);
      return q.rows;
    },
  };
}

const store = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : memoryStore();
const ready = store.init().then(() => console.log(`Temps solo : stockage ${store.kind}`), e => { console.error('Base de données injoignable :', e.message); throw e; });
ready.catch(() => {}); // l'erreur est renvoyée à chaque appel de l'API

// Regroupe l'historique d'un pseudo par jour, avec son record par niveau.
function summarize(rows) {
  const days = new Map(), records = {};
  for (const r of rows) {
    if (!days.has(r.day)) days.set(r.day, []);
    days.get(r.day).push({ level: r.level, ms: r.ms, hints: r.hints });
    if (!records[r.level] || r.ms < records[r.level]) records[r.level] = r.ms;
  }
  return {
    pseudo: rows[0] ? rows[0].pseudo : null,
    records,
    days: [...days].map(([day, list]) => ({ day, count: list.length, total: list.reduce((s, x) => s + x.ms, 0), games: list })),
  };
}

async function finish({ token, grid, pseudo, hints }) {
  const t = readToken(token);
  if (!t) return { error: 'Partie inconnue ou expirée.' };
  const raw = Date.now() - t.t;
  if (raw < 0 || raw > 7 * 24 * 3600 * 1000) return { error: 'Partie expirée.' };
  if (!validGrid([...t.g].map(Number), grid)) return { error: "La grille n'est pas résolue." };
  const name = cleanPseudo(pseudo);
  const h = Number.isInteger(hints) && hints >= 0 && hints <= 81 ? hints : 0;
  const ms = raw + h * HINT_PENALTY;
  if (!name) return { ok: true, ms, raw, hints: h, saved: false };
  await ready;
  const day = dayOf(new Date());
  const added = await store.add({ pseudo: name, pseudo_key: keyOf(name), level: t.l, ms, raw_ms: raw, hints: h, day, nonce: t.n });
  if (!added) return { error: 'Ce temps a déjà été enregistré.' };
  const rank = await store.rank(t.l, day, ms, keyOf(name)); // place de ce temps face aux records des autres pseudos
  const hist = summarize(await store.player(keyOf(name)));
  return { ok: true, saved: true, level: t.l, ms, raw, hints: h, day, rank, record: hist.records[t.l] === ms };
}
async function board(level) { await ready; return { level, day: dayOf(new Date()), ...(await store.board(level, dayOf(new Date()))) }; }
// Classement général : le niveau le plus difficile réussi, puis le meilleur temps à ce niveau.
async function top() { await ready; return { list: await store.top() }; }
async function player(pseudo) {
  const name = cleanPseudo(pseudo);
  if (!name) return { error: 'Pseudo manquant.' };
  await ready;
  return summarize(await store.player(keyOf(name)));
}

module.exports = { startGame, finish, board, player, top, HINT_PENALTY, dayOf, keyOf, readToken, validGrid, storeKind: () => store.kind };
