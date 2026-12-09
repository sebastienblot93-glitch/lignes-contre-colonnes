// Génère public/solo.js : une banque de grilles classées en 10 niveaux.
// Chaque grille a une solution unique et se résout par logique, sans deviner (voir grader.js).
// Usage : node scripts/build-solo-bank.js [grilles par niveau]
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('../public/engine.js');
const { grade } = require('./grader.js');

const PER = +process.argv[2] || 30;
const hard = r => r.steps[5] + r.steps[6];
const LEVELS = [
  { id: 1, name: 'Débutant', tech: 'Singletons', min: 46, max: 50, ok: r => r.rank === 1 },
  { id: 2, name: 'Très facile', tech: 'Singletons', min: 40, max: 45, ok: r => r.rank === 1 },
  { id: 3, name: 'Facile', tech: 'Singletons', min: 35, max: 39, ok: r => r.rank === 1 },
  { id: 4, name: 'Moyen', tech: 'Singletons', min: 30, max: 34, ok: r => r.rank === 1 },
  { id: 5, name: 'Intermédiaire', tech: 'Candidats verrouillés', min: 27, max: 33, ok: r => r.rank === 2 },
  { id: 6, name: 'Difficile', tech: 'Paires', min: 25, max: 31, ok: r => r.rank === 3 },
  { id: 7, name: 'Très difficile', tech: 'Triplets', min: 23, max: 30, ok: r => r.rank === 4 },
  { id: 8, name: 'Expert', tech: 'X-Wing', min: 22, max: 29, ok: r => r.rank === 5 },
  { id: 9, name: 'Maître', tech: 'XY-Wing, Swordfish', min: 21, max: 28, ok: r => r.rank === 6 && hard(r) <= 2 },
  { id: 10, name: 'Extrême', tech: 'Plusieurs XY-Wing, Swordfish', min: 20, max: 27, ok: r => r.rank === 6 && hard(r) >= 3 },
];
const bank = LEVELS.map(() => []);
const t0 = Date.now();
let tries = 0;
const rnd = L.rng(20261209);
while (bank.some(b => b.length < PER) && Date.now() - t0 < 600000) {
  tries++;
  const sol = L.solve(Array(81).fill(0), 1, rnd).first, g = sol.slice();
  const easy = rnd() < 0.35;
  const target = easy ? 30 + Math.floor(rnd() * 21) : 20;
  const order = [...Array(81).keys()];
  for (let i = 80; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  let cnt = 81;
  for (const i of order) {
    if (cnt <= target) break;
    const v = g[i]; g[i] = 0;
    if (L.solve(g, 2).n !== 1) g[i] = v; else cnt--;
  }
  const r = grade(g);
  if (!r.solved) continue;
  if (r.grid.join('') !== sol.join('')) throw new Error('Le classement a trouvé une autre solution');
  const k = LEVELS.findIndex(lv => cnt >= lv.min && cnt <= lv.max && lv.ok(r));
  if (k >= 0 && bank[k].length < PER) bank[k].push(g.join(''));
}
LEVELS.forEach((lv, k) => console.log(`${String(lv.id).padStart(2)} ${lv.name.padEnd(15)} ${bank[k].length} grilles`));
console.log(`${tries} essais en ${Math.round((Date.now() - t0) / 1000)} s`);

const out = `// Généré par scripts/build-solo-bank.js : ne pas modifier à la main.
// Sudoku solo : 10 niveaux. Chaque grille a une solution unique et se résout par logique, sans deviner.
// À chaque partie, une grille de la banque est mélangée (chiffres, lignes, colonnes, bandes, symétrie).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCC_SOLO = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LEVELS = ${JSON.stringify(LEVELS.map((lv, k) => ({ id: lv.id, name: lv.name, tech: lv.tech, min: lv.min, max: lv.max, bank: bank[k] })), null, 1)};

  const perm3 = rnd => { const a = [0, 1, 2]; for (let i = 2; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const order9 = rnd => { const bands = perm3(rnd); return bands.flatMap(b => perm3(rnd).map(r => b * 3 + r)); };

  // Mélange qui conserve la validité, l'unicité et la difficulté de la grille.
  function transform(str, rnd) {
    const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = 8; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [digits[i], digits[j]] = [digits[j], digits[i]]; }
    const rows = order9(rnd), cols = order9(rnd), tr = rnd() < 0.5;
    const out = Array(81).fill(0);
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const sr = tr ? cols[c] : rows[r], sc = tr ? rows[r] : cols[c];
      const v = +str[sr * 9 + sc];
      out[r * 9 + c] = v ? digits[v - 1] : 0;
    }
    return out;
  }

  function newSolo(levelId, rnd) {
    rnd = rnd || Math.random;
    const lv = LEVELS.find(x => x.id === levelId) || LEVELS[3];
    return { level: lv.id, givens: transform(lv.bank[Math.floor(rnd() * lv.bank.length)], rnd) };
  }

  return { LEVELS, newSolo, transform };
});
`;
fs.writeFileSync(path.join(__dirname, '..', 'public', 'solo.js'), out);
console.log('public/solo.js :', Math.round(out.length / 1024), 'Ko');
