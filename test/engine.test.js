// Tests du moteur : grilles valides, secret des fiches, règles de réponse, parties complètes.
'use strict';
const assert = require('assert');
const L = require('../public/engine.js');
const { play } = require('./simulate.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };

t('chaque mode produit une grille à solution unique, fiches disjointes et bien dimensionnées', () => {
  for (const M of L.MODES) for (let k = 0; k < 8; k++) {
    const st = L.newGame(M.id, 100 + k);
    const g = st.g.slice();
    for (const i of [...st.fiche.A, ...st.fiche.B]) g[i] = st.sol[i];
    assert.strictEqual(L.solve(g, 2).n, 1);
    assert.strictEqual(st.fiche.A.length, M.per);
    assert.strictEqual(st.fiche.B.length, M.per);
    assert.strictEqual(st.g.filter(x => x).length, M.open);
    assert.ok(!st.fiche.A.some(i => st.fiche.B.includes(i) || st.g[i]));
    for (const F of [st.fiche.A, st.fiche.B]) { const h = st.g.slice(); for (const i of F) h[i] = st.sol[i]; assert.ok(L.solve(h, 2).n > 1, 'une fiche seule ne doit pas suffire'); }
  }
});

t('la vue d\'un joueur ne contient jamais les valeurs secrètes de l\'autre', () => {
  const st = L.newGame('classique', 7);
  const v = L.view(st, 'A');
  assert.strictEqual(v.partnerCells, null);
  assert.strictEqual(v.reveal, null);
  assert.ok(!JSON.stringify(v).includes('"sol"'));
  assert.deepStrictEqual(v.fiche.map(x => x[0]), st.fiche.A);
  const v2 = L.view(L.newGame('decouverte', 7), 'B');
  assert.ok(Array.isArray(v2.partnerCells) && v2.partnerCells.length === 18);
});

t('réponses OK / problème et coût en jetons', () => {
  const st = L.newGame('decouverte', 11);
  let r = null;
  outer: for (const j of st.fiche.B) for (let d = 1; d <= 9; d++) {
    if (d === st.sol[j]) continue;
    r = L.apply(st, 'A', { type: 'place', cell: j, digit: d });
    if (!r.error) break outer;
  }
  assert.ok(r && !r.error);
  assert.strictEqual(r.entry.answer, 'probleme');
  assert.ok(['case', 'colonne'].includes(r.entry.reason));
  assert.strictEqual(st.lives, st.max - 1);
  assert.strictEqual(L.apply(st, 'A', { type: 'pass' }).error, "Ce n'est pas ton tour.");
  const k = st.fiche.A[0];
  r = L.apply(st, 'B', { type: 'place', cell: k, digit: st.sol[k] });
  assert.ok(!r.error); assert.strictEqual(r.entry.answer, 'ok');
  assert.ok(L.apply(st, 'A', { type: 'place', cell: st.fiche.A[1], digit: 1 }).error.includes('ta fiche'));
});

t('les bots terminent des parties gagnées dont la grille est la solution', () => {
  let wins = 0;
  for (let k = 0; k < 10; k++) { const r = play('decouverte', 500 + k, true); if (r.won) wins++; }
  assert.ok(wins >= 9);
});

t('solo : 10 niveaux, chaque grille unique et résoluble sans deviner, même après mélange', () => {
  const SOLO = require('../public/solo.js');
  const { grade } = require('../scripts/grader.js');
  assert.strictEqual(SOLO.LEVELS.length, 10);
  for (const lv of SOLO.LEVELS) {
    assert.ok(lv.bank.length >= 20, lv.name);
    for (const str of lv.bank) {
      const g = [...str].map(Number), cnt = g.filter(x => x).length;
      assert.ok(cnt >= lv.min && cnt <= lv.max, `${lv.name} : ${cnt} chiffres`);
      assert.strictEqual(L.solve(g, 2).n, 1);
      assert.ok(grade(g).solved, `${lv.name} : résoluble par logique`);
    }
    const rnd = L.rng(lv.id);
    for (let k = 0; k < 5; k++) {
      const p = SOLO.newSolo(lv.id, rnd);
      assert.strictEqual(L.solve(p.givens, 2).n, 1);
      const r = grade(p.givens);
      assert.ok(r.solved);
    }
  }
});

console.log(`\n${n} tests réussis`);
