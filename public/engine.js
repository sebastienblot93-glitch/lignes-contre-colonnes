// Lignes contre colonnes — moteur de jeu partagé (navigateur et Node).
// Le serveur garde l'état complet ; chaque joueur ne reçoit que view(state, joueur).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCC = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const R = i => (i / 9) | 0;
  const C = i => i % 9;
  const X = i => ((i / 27) | 0) * 3 + (((i % 9) / 3) | 0);
  const same = (i, j) => R(i) === R(j) || C(i) === C(j) || X(i) === X(j);
  const other = p => (p === 'A' ? 'B' : 'A');
  // Le joueur A répond pour les lignes, B pour les colonnes.
  const axisName = p => (p === 'A' ? 'ligne' : 'colonne');
  const lineOf = (p, i) => (p === 'A' ? R(i) : C(i));
  const inLine = (p, line, j) => (p === 'A' ? R(j) === line : C(j) === line);
  const where = i => `ligne ${R(i) + 1}, colonne ${C(i) + 1}`;
  const unit = (i, j) => (R(i) === R(j) ? 'la même ligne' : C(i) === C(j) ? 'la même colonne' : 'la même région');
  const regionCells = b => {
    const out = [];
    for (let k = 0; k < 9; k++) out.push(((((b / 3) | 0) * 3 + ((k / 3) | 0)) * 9) + (b % 3) * 3 + (k % 3));
    return out;
  };

  // Calibrés avec test/simulate.js (voir test/RESULTATS.md).
  // per : chiffres secrets par fiche ; open : chiffres déjà posés au départ, visibles par tous.
  const MODES = [
    {
      id: 'decouverte', level: 1, name: 'Découverte', per: 18, open: 8, lives: 10, qs: 10,
      showPartner: true, detailed: true, regionBonus: true,
      blurb: "Tu vois où sont les chiffres secrets de l'autre (pas leur valeur), et chaque « problème » dit s'il vient de la case ou de la ligne.",
    },
    {
      id: 'facile', level: 2, name: 'Facile', per: 17, open: 4, lives: 8, qs: 8,
      showPartner: true, detailed: false, regionBonus: true,
      blurb: "Les cases secrètes de l'autre restent visibles, mais la réponse redevient un simple « OK » ou « problème ».",
    },
    {
      id: 'classique', level: 3, name: 'Classique', per: 15, open: 8, lives: 8, qs: 6,
      showPartner: false, detailed: false, regionBonus: true,
      blurb: "Le jeu de base : tu ne sais plus où se cachent les chiffres de l'autre. Quelques chiffres sont posés d'office pour démarrer.",
    },
    {
      id: 'expert', level: 4, name: 'Expert', per: 15, open: 6, lives: 7, qs: 4,
      showPartner: false, detailed: false, regionBonus: true,
      blurb: 'Moins de chiffres de départ, de jetons et de questions. Chaque pari se discute.',
    },
    {
      id: 'silence', level: 5, name: 'Silence', per: 15, open: 4, lives: 7, qs: 0,
      showPartner: false, detailed: false, regionBonus: false,
      blurb: "Aucune question, aucun jeton regagné : seuls les « OK » et « problème » vous guident.",
    },
  ];
  const modeById = id => MODES.find(m => m.id === id) || MODES[2];

  // Générateur pseudo-aléatoire reproductible (même graine = même grille).
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const shuffle = (a, rnd) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const pc = m => { let c = 0; while (m) { m &= m - 1; c++; } return c; };

  // Compte les solutions (jusqu'à limit) ; avec rnd, remplit au hasard.
  function solve(g0, limit, rnd) {
    const g = g0.slice(), r = Array(9).fill(0), c = Array(9).fill(0), x = Array(9).fill(0);
    for (let i = 0; i < 81; i++) if (g[i]) {
      const m = 1 << g[i];
      if ((r[R(i)] | c[C(i)] | x[X(i)]) & m) return { n: 0 };
      r[R(i)] |= m; c[C(i)] |= m; x[X(i)] |= m;
    }
    let n = 0, first = null;
    const rec = () => {
      let best = -1, bm = 0, bc = 10;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const m = ~(r[R(i)] | c[C(i)] | x[X(i)]) & 0x3fe, k = pc(m);
        if (k < bc) { bc = k; best = i; bm = m; if (k < 2) break; }
      }
      if (best < 0) { n++; if (!first) first = g.slice(); return; }
      if (!bc) return;
      const ds = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => bm & (1 << d));
      if (rnd) shuffle(ds, rnd);
      for (const d of ds) {
        const m = 1 << d;
        g[best] = d; r[R(best)] |= m; c[C(best)] |= m; x[X(best)] |= m;
        rec();
        g[best] = 0; r[R(best)] ^= m; c[C(best)] ^= m; x[X(best)] ^= m;
        if (n >= limit) return;
      }
    };
    rec();
    return { n, first };
  }

  function makePuzzle(per, rnd, open) {
    open = open || 0;
    const sol = solve(Array(81).fill(0), 1, rnd).first, g = sol.slice();
    let cnt = 81;
    for (const i of shuffle([...Array(81).keys()], rnd)) {
      if (cnt <= per * 2 + open) break;
      const v = g[i]; g[i] = 0;
      if (solve(g, 2).n !== 1) g[i] = v; else cnt--;
    }
    // Répartition alternée : chaque fiche reçoit un chiffre sur deux, dans un ordre aléatoire.
    const giv = shuffle([...Array(81).keys()].filter(i => g[i]), rnd);
    const pub = giv.splice(0, open), A = [], B = [];
    giv.forEach((i, k) => (k % 2 ? B : A).push(i));
    return { sol, pub, A: A.sort((a, b) => a - b), B: B.sort((a, b) => a - b) };
  }

  function newGame(modeId, seed) {
    const M = modeById(modeId);
    if (seed === undefined) seed = Math.floor(Math.random() * 2 ** 31);
    const p = makePuzzle(M.per, rng(seed), M.open);
    const g = Array(81).fill(0), w = Array(81).fill('');
    for (const i of p.pub) { g[i] = p.sol[i]; w[i] = 'P'; }
    return {
      mode: M.id, seed, sol: p.sol, fiche: { A: p.A, B: p.B },
      g, w,
      cur: 'A', lives: M.lives, max: M.lives, qs: M.qs, turn: 1,
      log: [], done: [], status: 'play',
    };
  }

  function describe(e) {
    if (e.type === 'place') {
      let t = `${e.by} pose un ${e.digit} en ${where(e.cell)}. ${e.to} répond « ${e.answer === 'ok' ? 'OK' : 'problème'} »`;
      if (e.reason) t += e.reason === 'case' ? ' (la case elle-même)' : ` (dans sa ${e.reason})`;
      t += e.answer === 'ok' ? ' : le chiffre reste.' : " : chiffre retiré, un jeton d'erreur perdu.";
      if (e.bonus === 'jeton') t += ' Région complétée : un jeton regagné !';
      else if (e.bonus === 'region') t += ' Région complétée.';
      return t;
    }
    if (e.type === 'ask') return `${e.by} demande : « y a-t-il un ${e.digit} dans la ${e.axis} ${e.line + 1} sur ta fiche ? » ${e.to} répond « ${e.answer} ».`;
    if (e.type === 'pass') return `${e.by} passe son tour.`;
    return `${e.by} efface le ${e.digit} en ${where(e.cell)}.`;
  }

  const okCell = i => Number.isInteger(i) && i >= 0 && i < 81;
  const okDigit = d => Number.isInteger(d) && d >= 1 && d <= 9;

  // Joue une action pour le joueur p. Renvoie { error, cell } ou { entry }.
  function apply(st, p, a) {
    if (st.status !== 'play') return { error: 'La partie est terminée.' };
    if (p !== st.cur) return { error: "Ce n'est pas ton tour." };
    const q = other(p), M = modeById(st.mode);
    const e = { turn: st.turn, by: p, to: q, type: a && a.type };
    if (e.type === 'place') {
      const i = a.cell, d = a.digit;
      if (!okCell(i)) return { error: "Choisis d'abord une case." };
      if (!okDigit(d)) return { error: 'Choisis un chiffre.' };
      if (st.g[i]) return { error: 'Cette case est déjà remplie.' };
      if (st.fiche[p].includes(i)) return { error: `Cette case est sur ta fiche : c'est à ${q} de la trouver.`, cell: i };
      for (let j = 0; j < 81; j++) if (j !== i && st.g[j] === d && same(i, j))
        return { error: `Il y a déjà un ${d} posé en ${where(j)}, dans ${unit(i, j)}.`, cell: j };
      for (const j of st.fiche[p]) if (st.sol[j] === d && same(i, j))
        return { error: `Refusé par ta propre fiche : tu as toi-même un ${d} secret en ${where(j)}, dans ${unit(i, j)}. Ce n'est pas une info de ${q}.`, cell: j };
      const cellBad = st.fiche[q].includes(i) && st.sol[i] !== d;
      const lineBad = st.fiche[q].some(j => j !== i && st.sol[j] === d && inLine(q, lineOf(q, i), j));
      e.cell = i; e.digit = d;
      if (cellBad || lineBad) {
        st.lives--; e.answer = 'probleme';
        if (M.detailed) e.reason = cellBad ? 'case' : axisName(q);
      } else {
        e.answer = 'ok'; st.g[i] = d; st.w[i] = p;
        const b = X(i);
        if (M.regionBonus && !st.done.includes(b) && regionCells(b).every(j => st.g[j])) {
          st.done.push(b);
          if (st.lives < st.max) { st.lives++; e.bonus = 'jeton'; } else e.bonus = 'region';
        }
      }
    } else if (e.type === 'ask') {
      if (st.qs <= 0) return { error: 'Plus aucune question disponible.' };
      const line = a.line, d = a.digit;
      if (!(Number.isInteger(line) && line >= 0 && line < 9)) return { error: 'Choisis une case : la question porte sur sa ' + axisName(q) + '.' };
      if (!okDigit(d)) return { error: 'Choisis un chiffre.' };
      st.qs--;
      e.line = line; e.axis = axisName(q); e.digit = d;
      e.answer = st.fiche[q].some(j => st.sol[j] === d && inLine(q, line, j)) ? 'oui' : 'non';
    } else if (e.type === 'erase') {
      const i = a.cell;
      if (!okCell(i) || !st.g[i]) return { error: 'Choisis une case remplie à effacer.' };
      if (st.w[i] === 'P') return { error: 'Ce chiffre était posé dès le départ : on ne peut pas l\'effacer.' };
      e.cell = i; e.digit = st.g[i]; e.answer = 'efface';
      st.g[i] = 0; st.w[i] = '';
    } else if (e.type === 'pass') {
      e.answer = 'passe';
    } else return { error: 'Action inconnue.' };
    e.text = describe(e);
    st.log.push(e);
    if (st.lives <= 0) st.status = 'lost';
    else if (st.g.every(v => v)) st.status = 'won';
    else { st.cur = q; st.turn++; }
    return { entry: e };
  }

  // Ce qu'un joueur a le droit de voir.
  function view(st, p) {
    const M = modeById(st.mode), q = other(p), over = st.status !== 'play';
    return {
      mode: M.id, me: p, cur: st.cur, turn: st.turn, lives: st.lives, max: st.max, qs: st.qs,
      status: st.status, g: st.g.slice(), w: st.w.slice(), log: st.log.slice(), done: st.done.slice(),
      fiche: st.fiche[p].map(i => [i, st.sol[i]]),
      partnerCells: M.showPartner || over ? st.fiche[q].slice() : null,
      reveal: over ? { sol: st.sol.slice(), fiche: { A: st.fiche.A.slice(), B: st.fiche.B.slice() } } : null,
    };
  }

  return { MODES, modeById, newGame, apply, view, other, axisName, lineOf, inLine, where, R, C, X, same, regionCells, rng, solve };
});
