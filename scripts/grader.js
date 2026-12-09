// Résolution « humaine » d'un sudoku : applique des techniques de la plus simple à la plus
// avancée, sans jamais deviner. Sert à classer les grilles du mode solo par difficulté.
// Rangs : 1 singletons, 2 candidats verrouillés, 3 paires, 4 triplets, 5 X-Wing, 6 XY-Wing / Swordfish.
'use strict';

const R = i => (i / 9) | 0, C = i => i % 9, X = i => ((i / 27) | 0) * 3 + (((i % 9) / 3) | 0);
const UNITS = [];
for (let k = 0; k < 9; k++) {
  UNITS.push([...Array(9).keys()].map(j => k * 9 + j));
  UNITS.push([...Array(9).keys()].map(j => j * 9 + k));
  UNITS.push([...Array(9).keys()].map(j => (((k / 3) | 0) * 3 + ((j / 3) | 0)) * 9 + (k % 3) * 3 + (j % 3)));
}
const ROWS = UNITS.filter((_, k) => k % 3 === 0), COLS = UNITS.filter((_, k) => k % 3 === 1), BOXES = UNITS.filter((_, k) => k % 3 === 2);
const PEERS = [...Array(81).keys()].map(i => [...Array(81).keys()].filter(j => j !== i && (R(i) === R(j) || C(i) === C(j) || X(i) === X(j))));
const pc = m => { let c = 0; while (m) { m &= m - 1; c++; } return c; };
const bit = d => 1 << d;
const digitsOf = m => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => m & bit(d));
const sees = (a, b) => a !== b && (R(a) === R(b) || C(a) === C(b) || X(a) === X(b));

function grade(givens) {
  const g = givens.slice(), cand = Array(81).fill(0);
  for (let i = 0; i < 81; i++) if (!g[i]) {
    let m = 0x3fe;
    for (const j of PEERS[i]) if (g[j]) m &= ~bit(g[j]);
    cand[i] = m;
  }
  const place = (i, d) => { g[i] = d; cand[i] = 0; for (const j of PEERS[i]) cand[j] &= ~bit(d); };
  const elim = (cells, m) => { let ch = false; for (const j of cells) if (!g[j] && cand[j] & m) { cand[j] &= ~m; ch = true; } return ch; };
  const steps = Array(7).fill(0);

  const tech = [
    // 1. singletons : une seule valeur possible dans une case, ou une seule place pour un chiffre
    () => {
      for (let i = 0; i < 81; i++) if (!g[i] && pc(cand[i]) === 1) { place(i, digitsOf(cand[i])[0]); return 1; }
      for (const u of UNITS) for (let d = 1; d <= 9; d++) {
        if (u.some(j => g[j] === d)) continue;
        const s = u.filter(j => !g[j] && cand[j] & bit(d));
        if (s.length === 1) { place(s[0], d); return 1; }
      }
      return 0;
    },
    // 2. candidats verrouillés (pointage et réclamation)
    () => {
      for (const b of BOXES) for (let d = 1; d <= 9; d++) {
        const s = b.filter(j => !g[j] && cand[j] & bit(d));
        if (s.length < 2) continue;
        if (s.every(j => R(j) === R(s[0])) && elim(ROWS[R(s[0])].filter(j => !b.includes(j)), bit(d))) return 2;
        if (s.every(j => C(j) === C(s[0])) && elim(COLS[C(s[0])].filter(j => !b.includes(j)), bit(d))) return 2;
      }
      for (const u of [...ROWS, ...COLS]) for (let d = 1; d <= 9; d++) {
        const s = u.filter(j => !g[j] && cand[j] & bit(d));
        if (s.length < 2 || !s.every(j => X(j) === X(s[0]))) continue;
        if (elim(BOXES[X(s[0])].filter(j => !u.includes(j)), bit(d))) return 2;
      }
      return 0;
    },
    // 3. paires nues et cachées ; 4. triplets nus et cachés
    ...[2, 3].map(n => () => {
      for (const u of UNITS) {
        const empty = u.filter(j => !g[j]);
        const combos = k => { const out = []; const rec = (st, acc) => { if (acc.length === k) { out.push(acc); return; } for (let a = st; a < empty.length; a++) rec(a + 1, [...acc, empty[a]]); }; rec(0, []); return out; };
        for (const set of combos(n)) {
          const m = set.reduce((a, j) => a | cand[j], 0);
          if (pc(m) === n && elim(empty.filter(j => !set.includes(j)), m)) return n + 1;
        }
        const free = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => !u.some(j => g[j] === d));
        const dc = []; const rec = (st, acc) => { if (acc.length === n) { dc.push(acc); return; } for (let a = st; a < free.length; a++) rec(a + 1, [...acc, free[a]]); }; rec(0, []);
        for (const ds of dc) {
          const cells = empty.filter(j => ds.some(d => cand[j] & bit(d)));
          if (cells.length !== n) continue;
          const keep = ds.reduce((a, d) => a | bit(d), 0);
          let ch = false;
          for (const j of cells) if (cand[j] & ~keep) { cand[j] &= keep; ch = true; }
          if (ch) return n + 1;
        }
      }
      return 0;
    }),
    // 5. X-Wing (lignes ou colonnes)
    () => fish(2) ? 5 : 0,
    // 6. Swordfish et XY-Wing
    () => {
      if (fish(3)) return 6;
      for (let p = 0; p < 81; p++) {
        if (g[p] || pc(cand[p]) !== 2) continue;
        const [x, y] = digitsOf(cand[p]);
        const wings = PEERS[p].filter(j => !g[j] && pc(cand[j]) === 2);
        for (const a of wings) for (const b of wings) {
          if (a === b) continue;
          // a = {x, z}, b = {y, z} : z disparaît des cases qui voient à la fois a et b.
          if (!(cand[a] & bit(x)) || cand[a] & bit(y) || !(cand[b] & bit(y)) || cand[b] & bit(x)) continue;
          const z = cand[a] & ~bit(x);
          if (z !== (cand[b] & ~bit(y)) || pc(z) !== 1) continue;
          const targets = [...Array(81).keys()].filter(j => j !== p && sees(j, a) && sees(j, b));
          if (elim(targets, z)) return 6;
        }
      }
      return 0;
    },
  ];

  function fish(n) {
    for (let d = 1; d <= 9; d++) for (const [base, cover, pos] of [[ROWS, COLS, C], [COLS, ROWS, R]]) {
      const lines = base.map(u => u.filter(j => !g[j] && cand[j] & bit(d)).map(pos)).map((p, k) => ({ k, p })).filter(o => o.p.length >= 2 && o.p.length <= n);
      const rec = (st, acc) => {
        if (acc.length === n) {
          const cols = [...new Set(acc.flatMap(o => o.p))];
          if (cols.length !== n) return false;
          const rows = acc.map(o => o.k);
          const targets = cols.flatMap(c => cover[c]).filter(j => !rows.includes(base === ROWS ? R(j) : C(j)));
          return elim(targets, bit(d));
        }
        for (let a = st; a < lines.length; a++) if (rec(a + 1, [...acc, lines[a]])) return true;
        return false;
      };
      if (rec(0, [])) return true;
    }
    return false;
  }

  for (let guard = 0; guard < 2000; guard++) {
    if (g.every(v => v)) break;
    let r = 0;
    for (const t of tech) { r = t(); if (r) break; }
    if (!r) return { solved: false, rank: 7, steps };
    steps[r]++;
  }
  const rank = steps.reduce((m, c, k) => (c ? k : m), 1);
  return { solved: g.every(v => v), rank, steps, grid: g };
}

module.exports = { grade };
