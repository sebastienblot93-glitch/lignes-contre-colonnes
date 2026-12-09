// Lignes contre colonnes — interface : sudoku solo (accueil) et jeu à deux en ligne.
{
  'use strict';
  const L = window.LCC;
  const SOLO = window.LCC_SOLO;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ONLINE = !window.LCC_STANDALONE && /^https?:$/.test(location.protocol);
  const MODES = L.MODES;
  const SITE = 'https://lignes-contre-colonnes.onrender.com';
  const MAX_ERR = 3, MAX_HINTS = 3;

  let store = {};
  try { store = JSON.parse(localStorage.getItem('lcc') || '{}'); } catch (e) { store = {}; }
  const save = () => { try { localStorage.setItem('lcc', JSON.stringify(store)); } catch (e) { /* stockage indisponible */ } };

  // Les niveaux sont numérotés de 0 à 9 à l'écran (1 à 10 dans la banque et la base).
  const lvOf = id => SOLO.LEVELS.find(x => x.id === id) || SOLO.LEVELS[0];
  const lvNum = id => id - 1;
  const lvLabel = id => `${lvNum(id)} · ${lvOf(id).name}`;
  const fmt = ms => {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
  };
  const getJSON = url => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const myName = () => (store.name || '').trim().slice(0, 20);

  // ---------- Logo : un carré 3×3 tiré au hasard ----------
  {
    const d = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = 8; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    $('logo').innerHTML = d.map(x => `<span>${x}</span>`).join('');
  }

  // ---------- Navigation ----------
  const VIEWS = { solo: ['solo', 'classements', 'regles'], duo: ['duoLobby', 'regles'], wait: ['wait'], game: ['game'] };
  let view = 'solo';
  function show(v) {
    view = v;
    for (const id of ['solo', 'classements', 'regles', 'duoLobby', 'wait', 'game']) $(id).hidden = !VIEWS[v].includes(id);
    document.querySelectorAll('[data-nav]').forEach(a => {
      const on = (v === 'solo' && a.dataset.nav === 'solo') || (v !== 'solo' && a.dataset.nav === 'duo');
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (v === 'solo') { renderSolo(); loadRanks(); }
  }
  function route() {
    const h = location.hash;
    const room = /^#salon-([A-Z0-9]{4})$/.exec(h);
    if (room && ONLINE) {
      if (S.net && S.net.code === room[1]) return;
      $('joinCode').value = room[1];
      const tok = store.rooms && store.rooms[room[1]] && store.rooms[room[1]].token;
      show('duo');
      if (tok) online(() => ({ t: 'join', code: room[1], token: tok }));
      else { $('lobbyErr').textContent = `Invitation au salon ${room[1]} : choisis un pseudo puis « Rejoindre ».`; $('name').focus(); }
      return;
    }
    if (S.net && view !== 'duo') return; // une partie à deux est en cours
    if (h === '#a-deux') { show('duo'); window.scrollTo(0, 0); return; }
    if (view !== 'solo') show('solo');
    if (h === '#classements' || h === '#regles') { const el = $(h.slice(1)); if (el) el.scrollIntoView(); }
    else if (h === '#sudoku') window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  // ---------- Pseudo commun ----------
  document.querySelectorAll('.pseudo').forEach(inp => {
    inp.value = store.name || '';
    inp.addEventListener('input', () => {
      const v = inp.value.slice(0, 20);
      document.querySelectorAll('.pseudo').forEach(o => { if (o !== inp) o.value = v; });
      store.name = v.trim(); save();
      clearTimeout(S.nameTimer);
      S.nameTimer = setTimeout(() => { loadRanks(); loadBest(); }, 600);
    });
  });

  // ---------- Sudoku solo ----------
  const S = { mode: store.mode || 'decouverte', net: null, sel: -1, d: 0, pencil: false, warn: -1, msg: '', notes: {}, seen: -1, livesSeen: null, review: false };
  let G = null; // partie solo en cours
  let clock = null;
  const stopClock = () => { if (clock) clearInterval(clock); clock = null; };

  function renderLevels() {
    $('lvbar').innerHTML = SOLO.LEVELS.map(lv => `<button data-lv="${lv.id}" aria-pressed="${!!G && G.level === lv.id}" title="${lv.min} à ${lv.max} chiffres au départ"><b>${lvNum(lv.id)}</b>${esc(lv.name)}</button>`).join('');
  }

  async function newGame(level) {
    level = SOLO.LEVELS.some(x => x.id === level) ? level : 1;
    stopClock();
    let givens = null, token = null;
    if (ONLINE) {
      try {
        const r = await fetch('/api/solo/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ level }) });
        if (r.ok) { const j = await r.json(); givens = j.givens; token = j.token; }
      } catch (e) { /* hors ligne : partie non enregistrée */ }
    }
    if (!givens) givens = SOLO.newSolo(level).givens;
    G = { level, givens, sol: L.solve(givens, 1).first, g: givens.slice(), notes: Array(81).fill(0), errors: 0, hints: 0, start: Date.now(), end: 0, lost: false, token, result: null, best: null, undo: [], sel: -1, notesOn: false, pop: -1 };
    store.soloLevel = level; save();
    clock = setInterval(() => { if (G && !G.end && !G.lost) $('soClock').textContent = fmt(Date.now() - G.start); }, 1000);
    renderLevels();
    renderSolo();
    loadBest();
    if (view === 'solo') loadRanks();
  }

  async function loadBest() {
    if (!G) return;
    const me = myName();
    G.best = null;
    if (ONLINE && me) {
      const h = await getJSON('/api/scores/player/' + encodeURIComponent(me));
      if (h && h.records && G) G.best = h.records[G.level] || null;
    }
    renderSolo();
  }

  const done = () => G.end || G.lost;
  function renderSolo() {
    if (!G) return;
    const sel = G.sel, selVal = sel >= 0 ? G.g[sel] : 0;
    const cell = i => {
      const cls = ['cell'];
      let t = '';
      const v = G.g[i];
      if (v) {
        t = `<span class="dg">${v}</span>`;
        cls.push(G.givens[i] ? 'given' : v === G.sol[i] ? 'user' : 'wrong');
        if (i === G.pop) cls.push('pop');
      } else if (G.notes[i]) {
        t = `<span class="notes">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<span class="${selVal === d ? 'on' : ''}">${G.notes[i] & (1 << d) ? d : ''}</span>`).join('')}</span>`;
      }
      if (sel >= 0 && !done()) {
        if (i === sel) cls.push('sel');
        else if (selVal && v === selVal) cls.push('same');
        else if (L.same(i, sel)) cls.push('hl');
      }
      return `<button class="${cls.join(' ')}" data-c="${i}" aria-label="${L.where(i)}${v ? ', ' + v : ', vide'}">${t}</button>`;
    };
    $('soBoard').innerHTML = [...Array(9).keys()].map(b => `<div class="box">${L.regionCells(b).map(cell).join('')}</div>`).join('');
    G.pop = -1;
    $('soLvl').textContent = lvLabel(G.level);
    $('soErr').textContent = `${G.errors}/${MAX_ERR}`;
    $('soErrBox').className = G.errors ? 'bad' : '';
    $('soClock').textContent = fmt((G.end || Date.now()) - G.start);
    $('soNotes').setAttribute('aria-pressed', G.notesOn);
    $('soNotesBadge').textContent = G.notesOn ? 'ON' : 'OFF';
    $('soHintBadge').textContent = MAX_HINTS - G.hints;
    $('soHint').disabled = G.hints >= MAX_HINTS || done();
    $('soUndo').disabled = !G.undo.length || done();
    $('soErase').disabled = done();
    const left = Array(10).fill(9);
    G.g.forEach((v, i) => { if (v && v === G.sol[i]) left[v]--; });
    $('soPad').className = 'numpad' + (G.notesOn ? ' notes-on' : '');
    $('soPad').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button data-n="${d}" class="${left[d] ? '' : 'done'}" aria-label="Chiffre ${d}, reste ${left[d]}" ${done() ? 'disabled' : ''}>${d}<small>${left[d]}</small></button>`).join('');
    const me = myName();
    $('soRecord').textContent = !ONLINE ? 'Les temps sont enregistrés sur la version en ligne du site.'
      : !me ? "Sans pseudo, ton temps n'est pas enregistré."
        : G.best ? `Ton record au niveau ${lvNum(G.level)} : ${fmt(G.best)}` : `Pas encore de temps au niveau ${lvNum(G.level)}.`;
    renderSoloCover();
  }

  function renderSoloCover() {
    const c = $('soCover');
    if (G.lost) {
      c.hidden = false;
      c.innerHTML = `<h2>Partie terminée</h2><p>Trois erreurs. Cette grille ne compte pas au classement.</p><div class="row"><button class="btn main" id="soAgain">Nouvelle partie</button></div>`;
      return;
    }
    if (!G.end) { c.hidden = true; return; }
    c.hidden = false;
    const r = G.result;
    let info = '';
    if (!ONLINE) info = '<p>Joue sur la version en ligne pour enregistrer tes temps.</p>';
    else if (!r || r.pending) info = '<p>Enregistrement du temps…</p>';
    else if (r.error) info = `<p>${esc(r.error)}</p>`;
    else if (!r.saved) info = '<p>Choisis un pseudo pour garder tes temps.</p>';
    else {
      const nth = n => (n === 1 ? '1er' : n + 'e');
      info = `<p>${nth(r.rank.today)} du jour au niveau ${lvNum(G.level)}${r.record ? ' · nouveau record !' : ''}</p>`;
    }
    const time = r && r.ms ? r.ms : G.end - G.start;
    const pen = G.hints ? `<p>dont ${G.hints * 30} s de pénalité (${G.hints} indice${G.hints > 1 ? 's' : ''})</p>` : '';
    c.innerHTML = `<h2 class="ok">Bravo !</h2><div class="big">${fmt(time)}</div>${pen}${info}
      <div class="row"><button class="btn main" id="soAgain">Nouvelle partie</button>${G.level < 10 ? `<button class="btn" id="soNext">Niveau ${lvNum(G.level) + 1}</button>` : ''}</div>`;
  }

  function snapshot() { G.undo.push({ g: G.g.slice(), notes: G.notes.slice() }); if (G.undo.length > 200) G.undo.shift(); }
  function input(d) {
    if (!G || done() || G.sel < 0 || G.givens[G.sel]) return;
    const i = G.sel;
    if (G.notesOn) {
      if (G.g[i]) return;
      snapshot(); G.notes[i] ^= 1 << d;
      return renderSolo();
    }
    if (G.g[i] === d) return;
    snapshot();
    G.g[i] = d; G.notes[i] = 0; G.pop = i;
    if (d !== G.sol[i]) {
      G.errors++;
      if (G.errors >= MAX_ERR) { G.lost = true; stopClock(); }
    } else {
      for (let j = 0; j < 81; j++) if (L.same(i, j)) G.notes[j] &= ~(1 << d);
      checkWin();
    }
    renderSolo();
  }
  function checkWin() {
    if (G.g.every((v, i) => v === G.sol[i])) { G.end = Date.now(); stopClock(); submit(); }
  }
  async function submit() {
    if (!ONLINE || !G.token) return;
    const game = G;
    game.result = { pending: true };
    try {
      const r = await fetch('/api/solo/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: game.token, grid: game.g, pseudo: myName(), hints: game.hints }) });
      game.result = await r.json();
    } catch (e) { game.result = { error: "Le temps n'a pas pu être envoyé." }; }
    if (G === game) { renderSolo(); loadRanks(); if (game.result && game.result.saved) { G.best = Math.min(G.best || Infinity, game.result.ms); renderSolo(); } }
  }
  function erase() {
    if (!G || done() || G.sel < 0 || G.givens[G.sel]) return;
    if (!G.g[G.sel] && !G.notes[G.sel]) return;
    snapshot(); G.g[G.sel] = 0; G.notes[G.sel] = 0; renderSolo();
  }
  function undo() {
    if (!G || done() || !G.undo.length) return;
    const u = G.undo.pop(); G.g = u.g; G.notes = u.notes; renderSolo();
  }
  function hint() {
    if (!G || done() || G.hints >= MAX_HINTS) return;
    let i = G.sel >= 0 && !G.givens[G.sel] && G.g[G.sel] !== G.sol[G.sel] ? G.sel : -1;
    if (i < 0) i = G.g.findIndex((v, k) => v && v !== G.sol[k]);
    if (i < 0) { const e = [...Array(81).keys()].filter(k => !G.g[k]); i = e[Math.floor(Math.random() * e.length)]; }
    if (i === undefined || i < 0) return;
    snapshot();
    G.hints++; G.sel = i; G.g[i] = G.sol[i]; G.notes[i] = 0; G.pop = i;
    for (let j = 0; j < 81; j++) if (L.same(i, j)) G.notes[j] &= ~(1 << G.sol[i]);
    checkWin();
    renderSolo();
  }

  // ---------- Classements et scores ----------
  function rankHTML(list, withLevel) {
    const me = myName().toLowerCase();
    if (!list) return '<li class="empty">Classement indisponible.</li>';
    if (!list.length) return '<li class="empty">Personne pour l’instant.</li>';
    return list.map(r => `<li class="${r.pseudo.toLowerCase() === me ? 'me' : ''}"><b>${esc(r.pseudo)}</b>${withLevel ? `<span class="lvtag">niv. ${lvNum(r.level)}</span>` : r.hints ? `<small>${r.hints} ind.</small>` : '<span></span>'}<time>${fmt(r.ms)}</time></li>`).join('');
  }
  async function loadRanks() {
    if (!ONLINE) return;
    const lv = G ? G.level : store.soloLevel || 1;
    $('rkLvlTitle').textContent = `Aujourd'hui · niveau ${lvLabel(lv)}`;
    $('rkAllTitle').textContent = `Meilleurs temps · niveau ${lvLabel(lv)}`;
    const [b, t] = await Promise.all([getJSON('/api/scores/level/' + lv), getJSON('/api/scores/top')]);
    $('rkToday').innerHTML = rankHTML(b && b.today, false);
    $('rkAll').innerHTML = rankHTML(b && b.all, false);
    $('rkGen').innerHTML = rankHTML(t && t.list, true);
    loadMine();
  }
  // Tes scores : une ligne par jour, une colonne par niveau (meilleur temps et nombre de grilles).
  async function loadMine() {
    const me = myName();
    $('rkMeTitle').textContent = me ? `Scores de ${me}` : 'Tes scores';
    if (!me) { $('rkMe').innerHTML = '<p class="sub">Choisis un pseudo à côté de la grille pour suivre tes scores jour après jour.</p>'; return; }
    const h = await getJSON('/api/scores/player/' + encodeURIComponent(me));
    if (myName() !== me) return;
    if (!h || !h.days || !h.days.length) { $('rkMe').innerHTML = '<p class="sub">Aucune grille terminée pour l’instant.</p>'; return; }
    const today = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
    const day = d => (d === today ? "Aujourd'hui" : new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }));
    const head = SOLO.LEVELS.map(lv => `<th title="${esc(lv.name)}">Niv. ${lvNum(lv.id)}</th>`).join('');
    const rows = h.days.slice(0, 60).map(d => {
      const per = {};
      for (const g of d.games) { const p = per[g.level] || (per[g.level] = { n: 0, ms: Infinity }); p.n++; p.ms = Math.min(p.ms, g.ms); }
      return `<tr><td>${esc(day(d.day))}</td>${SOLO.LEVELS.map(lv => {
        const p = per[lv.id];
        if (!p) return '<td class="none">·</td>';
        return `<td class="${h.records[lv.id] === p.ms ? 'best' : ''}">${fmt(p.ms)}<small>${p.n} grille${p.n > 1 ? 's' : ''}</small></td>`;
      }).join('')}</tr>`;
    }).join('');
    $('rkMe').innerHTML = `<table class="hist"><thead><tr><th>Jour</th>${head}</tr></thead><tbody>${rows}</tbody><tfoot><tr><td><b>Record</b></td>${SOLO.LEVELS.map(lv => `<td>${h.records[lv.id] ? `<b>${fmt(h.records[lv.id])}</b>` : '<span class="none">·</span>'}</td>`).join('')}</tr></tfoot></table>`;
  }

  // ---------- Jeu à deux ----------
  function renderModes() {
    $('modes').innerHTML = MODES.map(m => `<button class="mode" data-mode="${m.id}" aria-pressed="${m.id === S.mode}">
      <span class="dots" aria-label="Difficulté ${m.level} sur 5">${[1, 2, 3, 4, 5].map(k => `<i class="${k <= m.level ? 'on' : ''}"></i>`).join('')}</span>
      <h3>${m.name}</h3><p>${esc(m.blurb)}</p>
      <span class="facts"><span>${m.per} secrets</span><span>${m.open} posés</span><span>${m.lives} jetons</span><span>${m.qs} questions</span></span>
    </button>`).join('');
  }

  const dview = () => S.net && S.net.view;
  const me = () => S.net && S.net.me;
  const secretsShown = () => !!dview();
  const canAct = () => { const v = dview(); return !!(v && v.status === 'play' && v.cur === S.net.me); };
  const notes = () => { const k = S.net ? S.net.code + me() : 'x'; return (S.notes[k] = S.notes[k] || Array(81).fill(0)); };

  function cellHTML(i, v) {
    const cls = ['cell'];
    let t = '';
    const showSec = secretsShown() && v.status === 'play';
    const fiche = showSec ? new Map(v.fiche) : new Map();
    const pc = showSec && v.partnerCells ? new Set(v.partnerCells) : new Set();
    if (S.review && v.reveal) {
      t = `<span class="dg">${v.reveal.sol[i]}</span>`;
      if (v.reveal.fiche.A.includes(i)) cls.push('fA');
      if (v.reveal.fiche.B.includes(i)) cls.push('fB');
      cls.push(v.g[i] ? 'by-' + v.w[i] : 'miss');
      return `<button class="${cls.join(' ')}" data-i="${i}" aria-label="${L.where(i)}">${t}</button>`;
    }
    if (v.g[i]) { t = `<span class="dg">${v.g[i]}</span>`; cls.push('by-' + v.w[i]); }
    else if (fiche.has(i)) t = `<span class="own" title="Ta fiche secrète : l’autre joueur ne la voit pas">${fiche.get(i)}</span>`;
    else {
      const n = showSec ? notes()[i] : 0;
      if (n) t = `<span class="notes">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<span>${n & (1 << d) ? d : ''}</span>`).join('')}</span>`;
      if (pc.has(i)) cls.push('partner', 'p' + L.other(me()));
    }
    if (showSec && S.sel >= 0) {
      const s = S.sel, q = L.other(me());
      if (q === 'A' && L.R(i) === L.R(s)) cls.push('hA');
      else if (q === 'B' && L.C(i) === L.C(s)) cls.push('hB');
      else if (L.same(i, s)) cls.push('hl');
    }
    if (i === S.sel && showSec) cls.push('sel');
    if (i === S.warn) cls.push('warn');
    if (i === S.freshCell) cls.push('last');
    return `<button class="${cls.join(' ')}" data-i="${i}" aria-label="${L.where(i)}${v.g[i] ? ', ' + v.g[i] : ''}">${t}</button>`;
  }

  function render() {
    if (view !== 'game') return;
    const v = dview();
    if (!v) return;
    const M = L.modeById(v.mode), p = me(), q = L.other(p), act = canAct();
    const lastE = v.log[v.log.length - 1];
    S.freshCell = lastE && v.log.length > S.seen && lastE.type === 'place' && lastE.answer === 'ok' ? lastE.cell : -1;
    $('board').innerHTML = [...Array(9).keys()].map(b => `<div class="box" data-b="${b}">${L.regionCells(b).map(i => cellHTML(i, v)).join('')}</div>`).join('');
    $('sMode').textContent = M.name;
    $('sTurn').textContent = v.turn;
    $('sQs').textContent = M.qs ? v.qs : '–';
    const lost = S.livesSeen !== null && v.lives < S.livesSeen ? v.lives : -1;
    $('sLives').innerHTML = [...Array(v.max).keys()].map(k => `<span class="${k < v.lives ? 'f' : ''} ${k === lost ? 'lost' : ''}"></span>`).join('');
    S.livesSeen = v.lives;
    $('sRoom').textContent = S.net.code;
    const other = S.net.players && S.net.players[q];
    $('banner').hidden = !(other && !other.online) && !S.net.closed;
    $('banner').textContent = S.net.closed ? 'Connexion perdue, reconnexion…' : `${other ? other.name : 'Ton partenaire'} s'est déconnecté. Il peut revenir avec le code ${S.net.code}.`;
    const names = S.net.players || {};
    const nm = x => (names[x] ? `${esc(names[x].name)} (${x})` : x);
    $('pTok').className = 'token ' + p;
    if (v.status !== 'play') { $('pTitle').textContent = v.status === 'won' ? 'Grille complète !' : 'Partie perdue'; $('pSub').textContent = ''; }
    else if (act) { $('pTitle').textContent = 'À toi de jouer'; $('pSub').innerHTML = `Tu es ${nm(p)} et tu vérifies les ${L.axisName(p)}s. ${nm(q)} vérifie les ${L.axisName(q)}s.`; }
    else { $('pTitle').innerHTML = `${nm(v.cur)} réfléchit…`; $('pSub').innerHTML = `Tu es ${nm(p)}. Tu peux prendre des notes en attendant.`; }
    $('pHint').textContent = v.status === 'play' ? hintText(q, M) : '';
    const counts = Array(10).fill(0);
    v.g.forEach(d => counts[d]++);
    const padOn = v.status === 'play' && (act || S.pencil);
    $('pad').className = 'pad' + (S.pencil ? ' pencil' : '');
    $('pad').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button data-d="${d}" aria-pressed="${!S.pencil && S.d === d}" class="${counts[d] >= 9 ? 'done' : ''}" ${padOn ? '' : 'disabled'}>${d}</button>`).join('');
    $('aPlace').disabled = $('aErase').disabled = $('aPass').disabled = !act;
    $('aAsk').disabled = !act || !v.qs;
    $('aAsk').textContent = M.qs ? `Question (${v.qs})` : 'Question';
    $('aAsk').hidden = !M.qs;
    $('aPencil').setAttribute('aria-pressed', S.pencil);
    $('aPencil').disabled = v.status !== 'play';
    $('msg').textContent = S.msg;
    const sw = (cls, d, txt) => `<span><i class="sw ${cls}">${d}</i>${txt}</span>`;
    $('legend').innerHTML = S.review ? '<span style="--c:var(--a-bg)">fiche de A</span><span style="--c:var(--b-bg)">fiche de B</span><span style="--c:var(--line)">en gris : non trouvés</span>'
      : v.status === 'play' ? [sw('own', '7', `ta fiche secrète : ${q} ne la voit pas`), sw('by-P', '7', 'posé d’office'), sw('by-A', '7', 'posé par A'), sw('by-B', '7', 'posé par B')].join('')
        + (v.partnerCells ? `<span style="--c:var(--${q === 'A' ? 'a' : 'b'})">petit carré rayé : case secrète de ${q}</span>` : '') : '';
    $('log').innerHTML = v.log.length ? v.log.slice().reverse().map(e => `<li class="${e.answer === 'ok' ? 'ok' : e.answer === 'probleme' ? 'ko' : ''}"><small>Tour ${e.turn}</small>${esc(e.text)}</li>`).join('') : '<li>Rien pour l’instant. A commence.</li>';
    renderCover(v);
    if (S.seen !== -1 && v.log.length > S.seen) {
      stamp(lastE);
      if (lastE.bonus) { const bx = $('board').querySelector(`[data-b="${L.X(lastE.cell)}"]`); if (bx) bx.classList.add('glow'); }
    }
    S.seen = v.log.length;
  }
  function hintText(q, M) {
    if (S.pencil) return 'Notes : touche une case vide puis des chiffres. Toi seul les vois.';
    if (S.sel < 0) return 'Choisis une case, puis un chiffre.';
    const line = q === 'A' ? L.R(S.sel) + 1 : L.C(S.sel) + 1;
    return `Case ${L.where(S.sel)}${S.d ? ', chiffre ' + S.d : ''}. ${q} vérifiera sa ${L.axisName(q)} ${line}.` + (M.qs ? ` Question possible : « un ${S.d || '…'} dans ta ${L.axisName(q)} ${line} ? »` : '');
  }
  function stamp(e) {
    const txt = { ok: 'OK', probleme: 'Problème', oui: 'Oui', non: 'Non', efface: 'Effacé', passe: 'Passe' }[e.answer];
    const cls = e.answer === 'ok' || e.answer === 'oui' ? 'ok' : e.answer === 'probleme' ? 'ko' : '';
    $('stampBox').innerHTML = `<div class="stamp ${cls}">${txt}</div>`;
  }
  function renderCover(v) {
    const c = $('cover');
    if (v.status === 'play' || S.review) { c.hidden = true; return; }
    const win = v.status === 'won';
    c.hidden = false;
    c.innerHTML = `<h2 class="${win ? 'ok' : 'ko'}">${win ? 'Gagné !' : 'Perdu'}</h2>
      <p>${win ? `Grille complète en ${v.turn} tours, avec ${v.lives} jeton${v.lives > 1 ? 's' : ''} d'erreur en réserve.` : "Plus de jetons d'erreur."}</p>
      <div class="row"><button class="btn" id="cReview">Voir la solution</button><button class="btn main" id="cAgain">Rejouer (${L.modeById(v.mode).name})</button><button class="btn" id="cModes">Changer de mode</button></div>`;
  }
  function doAction(a) {
    if (!canAct()) return;
    if (a.type === 'ask') {
      if (S.sel < 0 || !S.d) { S.msg = `Choisis une case et un chiffre : la question porte sur la ${L.axisName(L.other(me()))} de cette case.`; return render(); }
      a = { type: 'ask', line: L.other(me()) === 'A' ? L.R(S.sel) : L.C(S.sel), digit: S.d };
    } else if (a.type === 'place') a = { type: 'place', cell: S.sel, digit: S.d };
    else if (a.type === 'erase') a = { type: 'erase', cell: S.sel };
    S.msg = ''; S.warn = -1;
    if (a.type === 'place') S.pendingClear = a.cell;
    sendNet({ t: 'action', action: a });
  }
  function resetUI() { S.sel = -1; S.d = 0; S.pencil = false; S.warn = -1; S.msg = ''; S.notes = {}; S.seen = -1; S.livesSeen = null; S.review = false; $('stampBox').innerHTML = ''; }

  function connect(first) {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    S.net.ws = ws;
    ws.onopen = () => { S.net.closed = false; ws.send(JSON.stringify(first())); };
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.t === 'joined') {
        S.net.code = m.code; S.net.me = m.me; S.net.token = m.token;
        store.rooms = store.rooms || {}; store.rooms[m.code] = { token: m.token, at: Date.now() }; save();
        history.replaceState(null, '', '#salon-' + m.code);
      } else if (m.t === 'state') {
        S.net.players = m.players;
        const fresh = m.view && (!S.net.view || m.view.log.length < S.net.view.log.length);
        if (fresh) { const keep = S.notes; resetUI(); S.notes = m.view.log.length ? keep : {}; }
        S.net.view = m.view;
        if (S.pendingClear !== undefined && m.view && m.view.g[S.pendingClear]) notes()[S.pendingClear] = 0;
        S.pendingClear = undefined;
        if (m.view && m.view.log.length && m.view.log[m.view.log.length - 1].by === S.net.me) { S.sel = -1; S.d = 0; }
        if (!m.view) { show('wait'); $('wCode').textContent = m.code; $('wLink').textContent = location.origin + location.pathname + '#salon-' + m.code; }
        else { if (view !== 'game') show('game'); render(); }
      } else if (m.t === 'error') {
        if (m.fatal) { $('lobbyErr').textContent = m.msg; closeNet(); show('duo'); return; }
        S.msg = m.msg; S.warn = m.cell === undefined ? -1 : m.cell; render();
      } else if (m.t === 'kicked') { S.net.dead = true; $('lobbyErr').textContent = m.msg; closeNet(); show('duo'); }
    };
    ws.onclose = () => {
      if (!S.net || S.net.ws !== ws || S.net.dead) return;
      S.net.closed = true; render();
      setTimeout(() => { if (S.net && S.net.ws === ws && S.net.code) connect(() => ({ t: 'join', code: S.net.code, token: S.net.token })); }, 1500);
    };
  }
  const sendNet = m => { if (S.net && S.net.ws && S.net.ws.readyState === 1) S.net.ws.send(JSON.stringify(m)); else { S.msg = 'Connexion en cours, réessaie dans un instant.'; render(); } };
  function closeNet() {
    if (!S.net) return;
    const ws = S.net.ws; S.net.dead = true; S.net = null;
    try { if (ws) { ws.send(JSON.stringify({ t: 'leave' })); ws.close(); } } catch (e) { /* déjà fermé */ }
    history.replaceState(null, '', '#a-deux');
  }
  function online(first) { closeNet(); resetUI(); S.net = { ws: null, code: null, me: null, players: null, view: null }; connect(first); }
  function confirmQuit(t) {
    if (t.dataset.c) { delete t.dataset.c; return true; }
    t.dataset.c = 1; const old = t.textContent; t.textContent = 'Confirmer : quitter ?';
    setTimeout(() => { if (t.dataset.c) { delete t.dataset.c; t.textContent = old; } }, 3500);
    return false;
  }

  // ---------- Évènements ----------
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.lv) { newGame(+t.dataset.lv); return; }
    if (t.dataset.c !== undefined && G && t.closest('#soBoard')) { if (!done()) { G.sel = +t.dataset.c; renderSolo(); } return; }
    if (t.dataset.n) { input(+t.dataset.n); return; }
    if (t.dataset.mode) { S.mode = t.dataset.mode; store.mode = S.mode; save(); renderModes(); return; }
    if (t.dataset.i !== undefined && view === 'game') {
      const v = dview();
      if (!v || v.status !== 'play') return;
      S.sel = +t.dataset.i; S.warn = -1; S.msg = ''; render(); return;
    }
    if (t.dataset.d) {
      const v = dview(), d = +t.dataset.d;
      if (S.pencil) {
        if (S.sel < 0 || v.g[S.sel] || new Map(v.fiche).has(S.sel)) { S.msg = 'Choisis une case vide pour y noter des chiffres.'; return render(); }
        notes()[S.sel] ^= 1 << d;
      } else S.d = S.d === d ? 0 : d;
      S.warn = -1; S.msg = ''; render(); return;
    }
    switch (t.id) {
      case 'soUndo': undo(); break;
      case 'soErase': erase(); break;
      case 'soNotes': if (G && !done()) { G.notesOn = !G.notesOn; renderSolo(); } break;
      case 'soHint': hint(); break;
      case 'soNew': if (G && !done() && G.g.some((v, i) => v && !G.givens[i]) && !confirmQuit(t)) return; newGame(G ? G.level : 1); break;
      case 'soAgain': newGame(G.level); break;
      case 'soNext': newGame(G.level + 1); break;
      case 'bCreate': $('lobbyErr').textContent = ''; online(() => ({ t: 'create', mode: S.mode, name: myName() })); break;
      case 'bJoin': {
        const code = $('joinCode').value.trim().toUpperCase();
        if (code.length !== 4) { $('lobbyErr').textContent = 'Le code fait 4 caractères.'; return; }
        $('lobbyErr').textContent = '';
        const tok = store.rooms && store.rooms[code] && store.rooms[code].token;
        online(() => ({ t: 'join', code, name: myName(), token: tok }));
        break;
      }
      case 'bCopy': try { navigator.clipboard.writeText($('wLink').textContent).then(() => { t.textContent = 'Lien copié'; }, () => { t.textContent = 'Copie impossible : sélectionne le lien'; }); } catch (err) { t.textContent = 'Copie impossible : sélectionne le lien'; } break;
      case 'bLeave': closeNet(); show('duo'); break;
      case 'aPlace': doAction({ type: 'place' }); break;
      case 'aAsk': doAction({ type: 'ask' }); break;
      case 'aErase': doAction({ type: 'erase' }); break;
      case 'aPass': doAction({ type: 'pass' }); break;
      case 'aPencil': S.pencil = !S.pencil; S.msg = ''; render(); break;
      case 'aQuit': if (dview() && dview().status === 'play' && !confirmQuit(t)) return; closeNet(); show('duo'); break;
      case 'cReview': S.review = true; render(); break;
      case 'cAgain': resetUI(); sendNet({ t: 'rematch', mode: dview().mode }); break;
      case 'cModes': closeNet(); show('duo'); window.scrollTo(0, 0); break;
    }
  });
  document.addEventListener('keydown', e => {
    if (/input|textarea/i.test(e.target.tagName)) return;
    const mv = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (view === 'solo' && G && !done()) {
      if (/^[1-9]$/.test(e.key)) { input(+e.key); return; }
      if (mv) { e.preventDefault(); G.sel = G.sel < 0 ? 40 : Math.min(80, Math.max(0, G.sel + mv)); renderSolo(); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') { erase(); return; }
      if (e.key === 'n' || e.key === 'N') { G.notesOn = !G.notesOn; renderSolo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      return;
    }
    if (view !== 'game') return;
    const v = dview();
    if (!v || v.status !== 'play') return;
    if (/^[1-9]$/.test(e.key)) { const b = $('pad').querySelector(`[data-d="${e.key}"]`); if (b && !b.disabled) b.click(); return; }
    if (mv) { e.preventDefault(); S.sel = S.sel < 0 ? 40 : Math.min(80, Math.max(0, S.sel + mv)); render(); }
    else if (e.key === 'Enter') doAction({ type: 'place' });
    else if (e.key === 'Backspace' || e.key === 'Delete') doAction({ type: 'erase' });
    else if (e.key === 'n' || e.key === 'N') { S.pencil = !S.pencil; render(); }
  });
  $('joinCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  // ---------- Démarrage ----------
  renderModes();
  renderLevels();
  if (!ONLINE) {
    $('onlineCard').innerHTML = `<div class="intro"><h3>Jouer à deux</h3><p>Le jeu à deux se joue sur la version en ligne : chacun ouvre le site sur son appareil.</p></div><a class="btn main" href="${SITE}/#a-deux">Ouvrir le jeu en ligne</a>`;
    $('classements').innerHTML = `<div class="wrap"><h2>Classements</h2><p class="sub">Les classements et tes scores par jour sont sur la <a href="${SITE}">version en ligne</a>.</p></div>`;
    $('soWho').hidden = true;
  }
  newGame(store.soloLevel || 1);
  show('solo');
  route();
}
