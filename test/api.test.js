// Tests de l'API des temps solo : lance le serveur sur un port libre et joue des parties.
// Utilise Postgres si DATABASE_URL est défini, sinon le stockage en mémoire.
'use strict';
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const L = require('../public/engine.js');

const PORT = 3700 + Math.floor(Math.random() * 200);
const base = `http://localhost:${PORT}`;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
const get = p => fetch(base + p).then(async r => ({ status: r.status, body: await r.json() }));
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, SCORE_SECRET: 'test' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  srv.stdout.on('data', d => { out += d; });
  try {
    for (let k = 0; k < 50 && !out.includes('Temps solo'); k++) await wait(100);
    console.log(out.trim().split('\n').join(' | '));
    const pseudo = 'Test ' + Date.now().toString(36);

    const s = await post('/api/solo/start', { level: 3 });
    assert.strictEqual(s.status, 200);
    assert.strictEqual(s.body.givens.length, 81);
    const sol = L.solve(s.body.givens, 1).first;

    const bad = sol.slice(); [bad[0], bad[1]] = [bad[1], bad[0]];
    assert.strictEqual((await post('/api/solo/finish', { token: s.body.token, grid: bad, pseudo })).status, 400, 'grille fausse refusée');
    assert.strictEqual((await post('/api/solo/finish', { token: s.body.token + 'x', grid: sol, pseudo })).status, 400, 'jeton modifié refusé');

    const f = await post('/api/solo/finish', { token: s.body.token, grid: sol, pseudo, hints: 2 });
    assert.strictEqual(f.status, 200, JSON.stringify(f.body));
    assert.ok(f.body.saved);
    assert.ok(f.body.ms >= 60000 && f.body.ms < 70000, 'pénalité de 2 × 30 s appliquée');
    assert.strictEqual(f.body.record, true);
    assert.strictEqual((await post('/api/solo/finish', { token: s.body.token, grid: sol, pseudo })).status, 400, 'même partie refusée deux fois');

    // Même pseudo écrit autrement : même historique.
    const s2 = await post('/api/solo/start', { level: 3 });
    const f2 = await post('/api/solo/finish', { token: s2.body.token, grid: L.solve(s2.body.givens, 1).first, pseudo: '  ' + pseudo.toUpperCase() + ' ' });
    assert.ok(f2.body.saved);
    assert.strictEqual(f2.body.record, true, 'sans indice, le second temps est meilleur');

    const h = await get('/api/scores/player/' + encodeURIComponent(pseudo.toLowerCase()));
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.body.days.length, 1);
    assert.strictEqual(h.body.days[0].count, 2);
    assert.ok(h.body.records[3] < 60000);

    const b = await get('/api/scores/level/3');
    assert.ok(b.body.all.some(r => r.pseudo.toLowerCase() === pseudo.toLowerCase()));
    assert.strictEqual(b.body.today.filter(r => r.pseudo.toLowerCase() === pseudo.toLowerCase()).length, 1, 'un pseudo apparaît une fois, avec son meilleur temps');

    const top = await get('/api/scores/top');
    assert.strictEqual(top.status, 200);
    const mine = top.body.list.find(r => r.pseudo.toLowerCase() === pseudo.toLowerCase());
    assert.ok(mine && mine.level === 3, 'classement général : niveau le plus difficile réussi');
    for (let k = 1; k < top.body.list.length; k++) assert.ok(top.body.list[k - 1].level >= top.body.list[k].level, 'trié du plus difficile au plus facile');

    const anon = await post('/api/solo/start', { level: 1 });
    const fa = await post('/api/solo/finish', { token: anon.body.token, grid: L.solve(anon.body.givens, 1).first, pseudo: '' });
    assert.strictEqual(fa.body.saved, false);
    assert.strictEqual((await post('/api/solo/start', { level: 11 })).status, 400);
    console.log('ok - API des temps solo');
  } finally {
    srv.kill();
  }
})().catch(e => { console.error(e); process.exit(1); });
