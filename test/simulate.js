// Simulation : deux bots jouent en ne voyant que leur vue de joueur (view),
// exactement ce qu'un humain voit à l'écran. Usage : node test/simulate.js [parties par mode]
'use strict';
const L = require('../public/engine.js');
const { R, C, X, same, other, lineOf, inLine } = L;

const UNITS = [];
for (let k = 0; k < 9; k++) {
  UNITS.push([...Array(9).keys()].map(j => k * 9 + j));
  UNITS.push([...Array(9).keys()].map(j => j * 9 + k));
  UNITS.push(L.regionCells(k));
}
const pc = m => { let c = 0; while (m) { m &= m - 1; c++; } return c; };
const bits = m => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => m & (1 << d));

// Solveur avec éliminations : renvoie une solution (aléatoire) ou null.
function sat(K, cand, rnd) {
  const g = K.slice(), r = Array(9).fill(0), c = Array(9).fill(0), x = Array(9).fill(0);
  for (let i = 0; i < 81; i++) if (g[i]) { const m = 1 << g[i]; if ((r[R(i)] | c[C(i)] | x[X(i)]) & m) return null; r[R(i)] |= m; c[C(i)] |= m; x[X(i)] |= m; }
  let res = null, nodes = 0;
  const rec = () => {
    if (++nodes > 20000) return;
    let best = -1, bm = 0, bc = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = ~(r[R(i)] | c[C(i)] | x[X(i)]) & cand[i], k = pc(m);
      if (k < bc) { bc = k; best = i; bm = m; if (k < 2) break; }
    }
    if (best < 0) { res = g.slice(); return; }
    if (!bc) return;
    const ds = bits(bm);
    if (rnd) for (let a = ds.length - 1; a > 0; a--) { const b = Math.floor(rnd() * (a + 1)); [ds[a], ds[b]] = [ds[b], ds[a]]; }
    for (const d of ds) {
      const m = 1 << d;
      g[best] = d; r[R(best)] |= m; c[C(best)] |= m; x[X(best)] |= m;
      rec();
      g[best] = 0; r[R(best)] ^= m; c[C(best)] ^= m; x[X(best)] ^= m;
      if (res || nodes > 20000) return;
    }
  };
  rec();
  return res;
}
// Raisonnement complet : une case est forcée si aucune autre valeur n'admet de solution.
function expertScan(K, cand, own, rnd) {
  const cm = cand.map((m, i) => (K[i] ? 0x3fe : m));
  const samples = [];
  for (let k = 0; k < 16; k++) { const s = sat(K, cm, rnd); if (!s) break; samples.push(s); }
  if (!samples.length) return { contra: true };
  const freq = new Float32Array(810);
  for (const s of samples) for (let i = 0; i < 81; i++) freq[i * 10 + s[i]] += 1 / samples.length;
  for (let i = 0; i < 81; i++) {
    if (K[i] || own.has(i)) continue;
    const d = samples[0][i];
    if (samples.some(s => s[i] !== d)) continue;
    let forced = true;
    for (const e of bits(cand[i])) {
      if (e === d) continue;
      const K2 = K.slice(); K2[i] = e;
      if (sat(K2, cm, null)) { forced = false; break; }
    }
    if (forced) return { found: { cell: i, digit: d }, freq };
  }
  return { freq };
}

// mem est partagé par les deux bots : il joue le rôle des conventions qu'un vrai duo
// finit par adopter (« ce chiffre-là, c'était un pari »).
function botMove(v, mem, rnd, expert) {
  const p = v.me, q = other(p);
  const own = new Set(v.fiche.map(x => x[0]));
  const K = v.g.slice();
  for (const [i, d] of v.fiche) K[i] = d;
  mem.tent = mem.tent.filter(t => v.g[t.cell] === t.digit);

  const elim = Array(81).fill(0);
  const pCells = new Set(v.partnerCells || []);
  const full = !!v.partnerCells;
  const facts = [];
  for (const e of v.log) {
    if (e.type === 'place' && e.answer === 'probleme') {
      elim[e.cell] |= 1 << e.digit;
      if (e.to === q) {
        if (e.reason === 'case') pCells.add(e.cell);
        else if (e.reason || (full && !pCells.has(e.cell))) facts.push({ line: lineOf(q, e.cell), d: e.digit, yes: true });
      }
    } else if (e.type === 'ask' && e.to === q) facts.push({ line: e.line, d: e.digit, yes: e.answer === 'oui' });
    else if (e.type === 'place' && e.answer === 'ok' && e.to === q) facts.push({ line: lineOf(q, e.cell), d: e.digit, okAt: e.cell });
  }
  const factOf = (line, d) => {
    let r = null;
    for (const f of facts) if (f.line === line && f.d === d) { if (f.yes === true) return 'yes'; if (f.yes === false) r = 'no'; else if (!r) r = 'ok'; }
    return r;
  };
  for (const f of facts) for (let j = 0; j < 81; j++) {
    if (f.okAt !== undefined || !inLine(q, f.line, j) || K[j]) continue;
    if (!f.yes && pCells.has(j)) elim[j] |= 1 << f.d;
    if (f.yes && full && !pCells.has(j)) elim[j] |= 1 << f.d;
  }

  const cand = Array(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (K[i]) continue;
    let m = 0x3fe & ~elim[i];
    for (let j = 0; j < 81; j++) if (K[j] && same(i, j)) m &= ~(1 << K[j]);
    cand[i] = m;
  }
  // Recherche d'un singleton (case à une seule possibilité, ou chiffre à une seule place).
  let found = null, contra = false, freq = null;
  if (expert) {
    const ex = expertScan(K, cand, own, rnd);
    contra = ex.contra; found = ex.found; freq = ex.freq;
  }
  for (let i = 0; i < 81 && !found && !expert; i++) if (!K[i]) {
    if (!cand[i]) contra = true;
    else if (pc(cand[i]) === 1) found = { cell: i, digit: bits(cand[i])[0] };
  }
  for (const u of UNITS) {
    if (found || contra || expert) break;
    for (let d = 1; d <= 9; d++) {
      if (u.some(j => K[j] === d)) continue;
      const spots = u.filter(j => !K[j] && cand[j] & (1 << d));
      if (!spots.length) { contra = true; break; }
      if (spots.length === 1) { found = { cell: spots[0], digit: d }; break; }
    }
  }
  mem.toErase = (mem.toErase || []).filter(c => v.g[c]);
  if (mem.toErase.length) return { type: 'erase', cell: mem.toErase.shift() };
  if (contra && mem.tent.length) {
    let gi = -1;
    for (let k = mem.tent.length - 1; k >= 0; k--) if (mem.tent[k].guess) { gi = k; break; }
    if (gi < 0) return { type: 'erase', cell: mem.tent[mem.tent.length - 1].cell };
    const t = mem.tent[gi];
    const ctx = mem.tent.slice(0, gi).filter(x => x.guess).map(x => x.cell + ':' + x.digit).join(',');
    if (!mem.bad.has(ctx)) mem.bad.set(ctx, new Set());
    mem.bad.get(ctx).add(t.cell + ':' + t.digit);
    mem.toErase = mem.tent.slice(gi + 1).map(x => x.cell);
    return { type: 'erase', cell: t.cell };
  }
  if (found && !contra) return { type: 'place', cell: found.cell, digit: found.digit, _tent: mem.tent.length ? { guess: false } : null };

  // Question utile : sur une ligne (ou colonne) de l'autre qui contient une case secrète connue.
  if (v.qs > 0 && pCells.size) {
    let best = null;
    for (const c of pCells) {
      if (K[c] || pc(cand[c]) < 2) continue;
      const line = lineOf(q, c);
      for (const d of bits(cand[c])) {
        if (facts.some(f => f.line === line && f.d === d)) continue;
        const score = pc(cand[c]);
        if (!best || score < best.score) best = { line, digit: d, score };
      }
    }
    if (best) return { type: 'ask', line: best.line, digit: best.digit };
  }

  // Pari : d'abord une case secrète connue de l'autre (sa réponse y est exacte), sinon la case la plus contrainte.
  const ctx = mem.tent.filter(x => x.guess).map(x => x.cell + ':' + x.digit).join(',');
  const bad = mem.bad.get(ctx) || new Set();
  let pick = null;
  for (let i = 0; i < 81; i++) {
    if (K[i] || own.has(i) || !cand[i]) continue;
    const opts = bits(cand[i]).filter(d => !bad.has(i + ':' + d));
    if (!opts.length) continue;
    for (const d of opts) {
      const f = pCells.has(i) ? 'cell' : factOf(lineOf(q, i), d);
      const risk = f === 'cell' ? -10 : f === 'yes' ? 6 : f === 'no' ? -2 : f === 'ok' ? -1 : 0;
      const score = freq ? -freq[i * 10 + d] * 10 + risk + rnd() * 0.5 : opts.length + risk + rnd() * 0.5;
      if (!pick || score < pick.score) pick = { i, d, score, f };
    }
  }
  // Avant un pari risqué, une question sur la ligne (ou colonne) concernée.
  if (pick && v.qs > 0 && pick.f === null) return { type: 'ask', line: lineOf(q, pick.i), digit: pick.d };
  if (!pick) {
    if (mem.tent.length) return { type: 'erase', cell: mem.tent[mem.tent.length - 1].cell };
    return { type: 'pass' };
  }
  const d = pick.d;
  return { type: 'place', cell: pick.i, digit: d, _tent: pCells.has(pick.i) ? null : { guess: true } };
}

function play(modeId, seed, expert) {
  const st = L.newGame(modeId, seed), mem = { tent: [], bad: new Map() }, rnd = L.rng(seed ^ 0x9e3779b9);
  let asks = 0, errors = 0;
  while (st.status === 'play' && st.turn < 900) {
    const a = botMove(L.view(st, st.cur), mem, rnd, expert);
    const r = L.apply(st, st.cur, a);
    if (r.error) { errors++; if (errors > 50) break; continue; }
    if (a.type === 'ask') asks++;
    if (a.type === 'place' && r.entry.answer === 'ok' && a._tent) mem.tent.push({ cell: a.cell, digit: a.digit, guess: a._tent.guess });
  }
  return { won: st.status === 'won', turns: st.turn, lives: st.lives, max: st.max, asks, errors };
}

if (require.main === module) {
  const N = +process.argv[2] || 40;
  const only = process.argv[3];
  console.log(`${N} parties par mode et par profil de joueurs simulés\n`);
  console.log('Mode         | fiche | jetons | questions | prudents : victoires | experts : victoires | tours (experts)');
  for (const M of L.MODES) {
    if (only && M.id !== only) continue;
    const run = ex => { const res = []; for (let k = 0; k < N; k++) res.push(play(M.id, 1000 + k * 7919 + M.level, ex)); return res; };
    const a = run(false), b = run(true);
    const pct = r => String(Math.round(100 * r.filter(x => x.won).length / N)).padStart(3) + '%';
    const turns = (b.reduce((s, r) => s + r.turns, 0) / N).toFixed(0);
    console.log(`${M.name.padEnd(12)} | ${String(M.per).padStart(5)} | ${String(M.lives).padStart(6)} | ${String(M.qs).padStart(9)} | ${pct(a).padStart(20)} | ${pct(b).padStart(19)} | ${turns.padStart(6)}`);
  }
}
module.exports = { play, botMove };
