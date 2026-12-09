// Lignes contre colonnes — interface : jeu à deux en ligne et sudoku solo.
{
  'use strict';
  const L = window.LCC;
  const SOLO = window.LCC_SOLO;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ONLINE = !window.LCC_STANDALONE && /^https?:$/.test(location.protocol);
  const MODES = L.MODES;
  const yesno = b => (b ? 'visibles' : 'cachées');

  let store = {};
  try { store = JSON.parse(localStorage.getItem('lcc') || '{}'); } catch (e) { store = {}; }
  const save = () => { try { localStorage.setItem('lcc', JSON.stringify(store)); } catch (e) { /* stockage indisponible */ } };

  const S = {
    screen: 'lobby', mode: store.mode || 'decouverte',
    solo: null, // { level, givens, sol, g, start, end, hints }
    net: null, // { ws, code, me, token, players, view, closed }
    sel: -1, d: 0, pencil: false, warn: -1, msg: '', notes: {}, seen: -1, livesSeen: null, review: false,
  };

  // ---------- Accueil ----------
  // Accueil : un carré 3×3 et une grille de sudoku tirés au hasard à chaque visite.
  function renderLogo() {
    const d = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = 8; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    $('logo').innerHTML = d.map(x => `<span>${x}</span>`).join('');
  }
  function renderHero() {
    const rnd = L.rng(Math.floor(Math.random() * 2 ** 31));
    const sol = L.solve(Array(81).fill(0), 1, rnd).first;
    const kinds = Array(81).fill('');
    const order = [...Array(81).keys()].sort(() => rnd() - 0.5);
    order.slice(0, 12).forEach(i => { kinds[i] = 'P'; });
    order.slice(12, 18).forEach(i => { kinds[i] = 'A'; });
    order.slice(18, 24).forEach(i => { kinds[i] = 'B'; });
    order.slice(24, 34).forEach(i => { kinds[i] = 'S'; });
    const cell = i => {
      const k = kinds[i];
      if (!k) return '<span class="cell"></span>';
      if (k === 'S') return `<span class="cell"><span class="own">${sol[i]}</span></span>`;
      return `<span class="cell by-${k}"><span class="dg">${sol[i]}</span></span>`;
    };
    $('heroBoard').innerHTML = [...Array(9).keys()].map(b => `<div class="box">${L.regionCells(b).map(cell).join('')}</div>`).join('');
  }
  renderLogo();
  renderHero();
  $('heroBoard').addEventListener('click', renderHero);

  function renderModes() {
    $('modes').innerHTML = MODES.map(m => `<button class="mode" data-mode="${m.id}" aria-pressed="${m.id === S.mode}">
      <span class="lvl" aria-label="Niveau ${m.level} sur 5">${[1, 2, 3, 4, 5].map(k => `<i class="${k <= m.level ? 'on' : ''}"></i>`).join('')}</span>
      <h3>${m.name}</h3><p>${esc(m.blurb)}</p>
      <span class="facts"><span>${m.per} secrets</span><span>${m.open} posés</span><span>${m.lives} jetons</span><span>${m.qs} questions</span></span>
    </button>`).join('');
    $('modeTable').tBodies[0].innerHTML = MODES.map(m => `<tr><td data-l="Mode"><b>${m.name}</b></td><td data-l="Cases de l'autre">${yesno(m.showPartner)}${m.detailed ? ', raison du problème' : ''}</td><td data-l="Secrets / posés" class="n">${m.per} / ${m.open}</td><td data-l="Jetons / questions" class="n">${m.lives} / ${m.qs}</td><td data-l="Région terminée">${m.regionBonus ? '+1 jeton' : 'rien'}</td></tr>`).join('');
  }
  renderModes();
  $('soloLevels').innerHTML = SOLO.LEVELS.map(lv => `<button class="slv" data-solo="${lv.id}">
      <span class="lvl" aria-label="Niveau ${lv.id} sur 10">${[...Array(10).keys()].map(k => `<i class="${k < lv.id ? 'on' : ''}"></i>`).join('')}</span>
      <h3>${lv.id}. ${lv.name}</h3><span>${lv.min}–${lv.max} chiffres · ${esc(lv.tech)}</span></button>`).join('');
  // Un seul pseudo pour le jeu à deux et le solo.
  document.querySelectorAll('.pseudo').forEach(inp => {
    inp.value = store.name || '';
    inp.addEventListener('input', () => {
      const v = inp.value.slice(0, 20);
      document.querySelectorAll('.pseudo').forEach(o => { if (o !== inp) o.value = v; });
      store.name = v.trim(); save();
      clearTimeout(S.nameTimer); S.nameTimer = setTimeout(() => { loadPlayer(); loadTop(); loadBoard(); }, 600);
    });
  });
  if (!ONLINE) {
    $('scores').innerHTML = '<p class="sc-note">Les classements et l’historique par pseudo sont sur la <a href="https://lignes-contre-colonnes.onrender.com">version en ligne</a>.</p>';
    $('soloWho').hidden = true;
  }
  if (!ONLINE) $('onlineCard').innerHTML = '<div class="intro"><h3>Jouer à deux, chacun chez soi</h3><p>Le jeu à deux se joue sur la version en ligne : chacun ouvre le site sur son appareil.</p></div><a class="btn main" href="https://lignes-contre-colonnes.onrender.com">Ouvrir le jeu en ligne</a>';

  // ---------- Classements et historique ----------
  const scLevel = () => store.scoreLevel || 10; // par défaut, le niveau le plus difficile
  const frDay = d => {
    const today = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
    if (d === today) return "Aujourd'hui";
    return new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  function rankHTML(list) {
    const me = myName().toLowerCase();
    if (!list || !list.length) return '<li class="empty">Aucun temps pour l’instant.</li>';
    return list.map(r => `<li class="${r.pseudo.toLowerCase() === me ? 'me' : ''}"><b>${esc(r.pseudo)}</b><time>${fmt(r.ms)}${r.hints ? `<small>${r.hints} ind.</small>` : ''}</time></li>`).join('');
  }
  async function loadBoard() {
    if (!ONLINE) return;
    const lv = scLevel();
    $('scLevels').innerHTML = SOLO.LEVELS.slice().reverse().map(x => `<button role="tab" data-sclv="${x.id}" aria-selected="${x.id === lv}" title="${esc(x.name)}">${x.id}</button>`).join('');
    const lvName = (SOLO.LEVELS.find(x => x.id === lv) || {}).name;
    $('scTodayTitle').textContent = `Aujourd'hui · ${lvName}`;
    $('scAllTitle').textContent = `Meilleurs temps · ${lvName}`;
    const b = await getJSON('/api/scores/level/' + lv);
    if (scLevel() !== lv) return;
    $('scToday').innerHTML = b ? rankHTML(b.today) : '<li class="empty">Classement indisponible.</li>';
    $('scAll').innerHTML = b ? rankHTML(b.all) : '';
  }
  async function loadTop() {
    if (!ONLINE) return;
    const t = await getJSON('/api/scores/top');
    const me = myName().toLowerCase();
    const name = id => (SOLO.LEVELS.find(x => x.id === id) || {}).name;
    $('scGen').innerHTML = !t ? '<li class="empty">Classement indisponible.</li>' : !t.list.length ? '<li class="empty">Aucune grille terminée pour l’instant : à toi d’ouvrir le classement.</li>'
      : t.list.map(r => `<li class="${r.pseudo.toLowerCase() === me ? 'me' : ''}"><b>${esc(r.pseudo)}</b><span class="lv">${r.level}. ${esc(name(r.level))}</span><time>${fmt(r.ms)}</time></li>`).join('');
  }
  async function loadPlayer() {
    if (!ONLINE) return;
    const me = myName();
    $('scMeTitle').textContent = me ? `Historique de ${me}` : 'Ton historique';
    if (!me) { $('scMe').innerHTML = '<p class="empty">Choisis un pseudo pour garder tes temps.</p>'; return; }
    const h = await getJSON('/api/scores/player/' + encodeURIComponent(me));
    if (myName() !== me) return;
    if (!h || !h.days || !h.days.length) { $('scMe').innerHTML = '<p class="empty">Aucune grille terminée pour l’instant.</p>'; return; }
    const lvName = id => (SOLO.LEVELS.find(x => x.id === id) || {}).name;
    $('scMe').innerHTML = `<div class="recs">${Object.entries(h.records).sort((a, b) => b[0] - a[0]).map(([k, ms]) => `<span>Niv. ${k} : ${fmt(ms)}</span>`).join('')}</div>` +
      h.days.slice(0, 30).map((d, k) => `<details class="day" ${k === 0 ? 'open' : ''}><summary><b>${esc(frDay(d.day))}</b><span>${d.count} grille${d.count > 1 ? 's' : ''} · <time>${fmt(d.total)}</time></span></summary>
        <ul>${d.games.map(g => `<li><span>${g.level}. ${esc(lvName(g.level))}${g.hints ? ` · ${g.hints} ind.` : ''}</span><time>${fmt(g.ms)}</time></li>`).join('')}</ul></details>`).join('');
  }
  function show(screen) {
    S.screen = screen;
    $('lobby').hidden = screen !== 'lobby';
    $('wait').hidden = screen !== 'wait';
    $('game').hidden = screen !== 'game';
    $('stat').hidden = screen !== 'game';
    document.querySelectorAll('[data-only=duo]').forEach(el => { el.hidden = !!S.solo; });
    document.querySelectorAll('[data-only=solo]').forEach(el => { el.hidden = !S.solo; });
    if (screen === 'game' && S.net) $('sRoomBox').hidden = false;
    $('rules').hidden = screen !== 'lobby';
    if (screen === 'lobby') { loadTop(); loadBoard(); loadPlayer(); }
  }

  // ---------- Vue courante ----------
  const view = () => S.net && S.net.view;
  const me = () => S.net && S.net.me;
  const secretsShown = () => !!(S.net && S.net.view);
  const canAct = () => { const v = view(); return !!(v && v.status === 'play' && v.cur === S.net.me); };
  const noteKey = () => (S.solo ? 'solo' : S.net ? S.net.code + me() : 'x');
  const notes = () => (S.notes[noteKey()] = S.notes[noteKey()] || Array(81).fill(0));

  // ---------- Rendu ----------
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
    if (S.d && (v.g[i] === S.d || fiche.get(i) === S.d)) cls.push('same');
    if (i === S.sel && showSec) cls.push('sel');
    if (i === S.warn) cls.push('warn');
    const last = v.log[v.log.length - 1];
    if (i === S.freshCell) cls.push('last');
    return `<button class="${cls.join(' ')}" data-i="${i}" aria-label="${L.where(i)}${v.g[i] ? ', ' + v.g[i] : ''}">${t}</button>`;
  }

  function render() {
    if (S.screen !== 'game') return;
    if (S.solo) return renderSolo();
    const v = view();
    if (!v) return;
    const M = L.modeById(v.mode), p = me(), q = L.other(p), act = canAct();
    const lastE = v.log[v.log.length - 1];
    S.freshCell = lastE && v.log.length > S.seen && lastE.type === 'place' && lastE.answer === 'ok' ? lastE.cell : -1;
    // plateau
    $('board').innerHTML = [...Array(9).keys()].map(b => `<div class="box" data-b="${b}">${L.regionCells(b).map(i => cellHTML(i, v)).join('')}</div>`).join('');
    // statut
    $('sMode').textContent = M.name;
    $('sTurn').textContent = v.turn;
    $('sQs').textContent = M.qs ? v.qs : '–';
    const lost = S.livesSeen !== null && v.lives < S.livesSeen ? v.lives : -1;
    $('sLives').innerHTML = [...Array(v.max).keys()].map(k => `<span class="${k < v.lives ? 'f' : ''} ${k === lost ? 'lost' : ''}"></span>`).join('');
    S.livesSeen = v.lives;
    $('sRoom').textContent = S.net.code;
    // bandeau en ligne
    const ban = $('banner');
    const other = S.net.players && S.net.players[q];
    ban.hidden = !(other && !other.online) && !S.net.closed;
    ban.textContent = S.net.closed ? 'Connexion perdue, reconnexion…' : `${other ? other.name : 'Ton partenaire'} s'est déconnecté. Il peut revenir avec le code ${S.net.code}.`;
    // panneau
    const names = S.net && S.net.players ? S.net.players : null;
    const nm = x => (names && names[x] ? `${esc(names[x].name)} (${x})` : x);
    $('pTok').className = 'token ' + p;
    if (v.status !== 'play') { $('pTitle').textContent = v.status === 'won' ? 'Grille complète !' : 'Partie perdue'; $('pSub').textContent = 'Voir les options sur le plateau.'; }
    else if (act) { $('pTitle').textContent = 'À toi de jouer'; $('pSub').innerHTML = `Tu es ${nm(p)}, gardien des ${L.axisName(p)}s. ${nm(q)} répond pour les ${L.axisName(q)}s.`; }
    else { $('pTitle').innerHTML = `${nm(v.cur)} réfléchit…`; $('pSub').innerHTML = `Tu es ${nm(p)}, gardien des ${L.axisName(p)}s. Tu peux préparer tes notes au crayon.`; }
    $('pHint').textContent = v.status === 'play' ? hint(v, q, M) : '';
    const counts = Array(10).fill(0);
    v.g.forEach(d => counts[d]++);
    const padOn = secretsShown() && v.status === 'play' && (act || S.pencil);
    $('pad').className = 'pad' + (S.pencil ? ' pencil' : '');
    $('pad').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button data-d="${d}" aria-pressed="${!S.pencil && S.d === d}" class="${counts[d] >= 9 ? 'done' : ''}" ${padOn ? '' : 'disabled'}>${d}</button>`).join('');
    setActs(['aPlace', 'aAsk', 'aErase', 'aPass']);
    $('logBox').hidden = false;
    $('aPlace').disabled = $('aErase').disabled = $('aPass').disabled = !act;
    $('aAsk').disabled = !act || !v.qs;
    $('aAsk').textContent = M.qs ? `Question (${v.qs})` : 'Question';
    $('aAsk').hidden = !M.qs;
    $('aPencil').setAttribute('aria-pressed', S.pencil);
    $('aPencil').disabled = !(secretsShown() && v.status === 'play');
    $('msg').textContent = S.msg;
    const sw = (cls, d, txt) => `<span><i class="sw ${cls}">${d}</i>${txt}</span>`;
    const playing = v.status === 'play' && secretsShown();
    $('legend').innerHTML = S.review ? '<span style="--c:var(--a-bg)">fiche de A</span><span style="--c:var(--b-bg)">fiche de B</span><span style="--c:var(--line)">chiffres en gris : non trouvés</span>'
      : playing ? [
        sw('own', '7', `ta fiche secrète : ${q} ne la voit pas`),
        sw('by-P', '7', 'posé d’office, visible par les deux'),
        sw('by-A', '7', 'posé par A'),
        sw('by-B', '7', 'posé par B'),
      ].join('') + (v.partnerCells ? `<span style="--c:var(--${q === 'A' ? 'a' : 'b'})">petit carré rayé : case secrète de ${q}</span>` : '') : '';
    $('log').innerHTML = v.log.length ? v.log.slice().reverse().map(e => `<li class="${e.answer === 'ok' ? 'ok' : e.answer === 'probleme' ? 'ko' : ''}"><small>Tour ${e.turn}</small>${esc(e.text)}</li>`).join('') : '<li>Rien pour l\'instant. A commence.</li>';
    renderCover(v);
    // animations : nouveau coup reçu
    if (S.seen !== -1 && v.log.length > S.seen) stamp(v.log[v.log.length - 1]);
    if (v.log.length > S.seen && S.seen !== -1) {
      const e = v.log[v.log.length - 1];
      if (e.bonus) { const bx = $('board').querySelector(`[data-b="${L.X(e.cell)}"]`); if (bx) bx.classList.add('glow'); }
    }
    S.seen = v.log.length;
  }

  function hint(v, q, M) {
    if (S.pencil) return 'Mode crayon : touche une case vide puis des chiffres pour noter tes déductions. Les notes ne sont visibles que par toi.';
    if (S.sel < 0) return 'Choisis une case, puis un chiffre.';
    const line = q === 'A' ? L.R(S.sel) + 1 : L.C(S.sel) + 1;
    return `Case ${L.where(S.sel)}${S.d ? ' · chiffre ' + S.d : ''}. ${q} vérifiera sa ${L.axisName(q)} ${line}.` + (M.qs ? ` Question possible : « un ${S.d || '…'} dans ta ${L.axisName(q)} ${line} ? »` : '');
  }

  function stamp(e) {
    const txt = { ok: 'OK', probleme: 'Problème', oui: 'Oui', non: 'Non', efface: 'Effacé', passe: 'Passe' }[e.answer];
    const cls = e.answer === 'ok' || e.answer === 'oui' ? 'ok' : e.answer === 'probleme' ? 'ko' : '';
    $('stampBox').innerHTML = `<div class="stamp ${cls}">${txt}</div>`;
  }

  function renderCover(v) {
    const c = $('cover');
    let h = '';
    c.className = 'cover';
    if (v.status !== 'play' && !S.review) {
      const win = v.status === 'won';
      h = `<div class="big ${win ? 'ok' : 'ko'}">${win ? 'Gagné !' : 'Perdu'}</div>
        <p>${win ? `Grille complète en ${v.turn} tours, avec ${v.lives} jeton${v.lives > 1 ? 's' : ''} d'erreur en réserve.` : "Plus de jetons d'erreur. La solution vous attend."}</p>
        <div class="acts2"><button class="btn" id="cReview">Voir la solution</button><button class="btn main" id="cAgain">Rejouer (${L.modeById(v.mode).name})</button><button class="btn" id="cModes">Changer de mode</button></div>`;
    } else if (S.review) {
      c.hidden = true; return;
    }
    c.hidden = !h;
    if (h) c.innerHTML = h;
  }

  // ---------- Actions ----------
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

  // ---------- Réseau ----------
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
        if (S.pendingClear !== undefined && m.view && m.view.g[S.pendingClear]) { S.notes[noteKey()] && (S.notes[noteKey()][S.pendingClear] = 0); }
        S.pendingClear = undefined;
        if (m.view && m.view.log.length) { const last = m.view.log[m.view.log.length - 1]; if (last.by === S.net.me) { S.sel = -1; S.d = 0; } }
        if (!m.view) { show('wait'); $('wCode').textContent = m.code; $('wLink').textContent = shareLink(m.code); }
        else { if (S.screen !== 'game') show('game'); render(); }
      } else if (m.t === 'error') {
        if (m.fatal) { $('lobbyErr').textContent = m.msg; closeNet(); show('lobby'); return; }
        S.msg = m.msg; S.warn = m.cell === undefined ? -1 : m.cell; render();
      } else if (m.t === 'kicked') { S.net.closed = true; S.net.dead = true; $('lobbyErr').textContent = m.msg; closeNet(); show('lobby'); }
    };
    ws.onclose = () => {
      if (!S.net || S.net.ws !== ws || S.net.dead) return;
      S.net.closed = true; render();
      setTimeout(() => { if (S.net && S.net.ws === ws && S.net.code) connect(() => ({ t: 'join', code: S.net.code, token: S.net.token })); }, 1500);
    };
  }
  const sendNet = m => { if (S.net && S.net.ws && S.net.ws.readyState === 1) S.net.ws.send(JSON.stringify(m)); else { S.msg = 'Connexion en cours, réessaie dans un instant.'; render(); } };
  function closeNet() { if (!S.net) return; const ws = S.net.ws; S.net.dead = true; S.net = null; try { ws && ws.send(JSON.stringify({ t: 'leave' })); ws && ws.close(); } catch (e) { /* déjà fermé */ } history.replaceState(null, '', location.pathname); }
  const shareLink = code => location.origin + location.pathname + '#salon-' + code;
  function online(first) { S.solo = null; stopClock(); resetUI(); S.net = { ws: null, code: null, me: null, players: null, view: null }; connect(first); }
  const myName = () => (store.name || '').trim().slice(0, 20);

  // ---------- Sudoku solo ----------
  let clock = null;
  const stopClock = () => { if (clock) clearInterval(clock); clock = null; };
  const fmt = ms => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  };
  async function startSolo(levelId) {
    closeNet();
    let p = null, token = null;
    if (ONLINE) {
      try {
        const r = await fetch('/api/solo/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ level: levelId }) });
        if (r.ok) { const j = await r.json(); p = { givens: j.givens }; token = j.token; }
      } catch (e) { /* hors ligne : partie non chronométrée par le serveur */ }
    }
    if (!p) p = SOLO.newSolo(levelId);
    S.solo = { level: levelId, givens: p.givens, sol: L.solve(p.givens, 1).first, g: p.givens.slice(), start: Date.now(), end: 0, hints: 0, token, result: null, best: null };
    store.soloLevel = levelId; save();
    resetUI();
    show('game');
    stopClock();
    clock = setInterval(() => { if (S.solo && !S.solo.end) $('sTime').textContent = fmt(Date.now() - S.solo.start); }, 1000);
    render();
    const me = myName();
    if (ONLINE && me) getJSON('/api/scores/player/' + encodeURIComponent(me)).then(h => { if (S.solo && h && h.records) { S.solo.best = h.records[levelId] || null; render(); } });
  }
  async function submitSolo() {
    const o = S.solo;
    if (!o.token) { o.result = { offline: true }; return render(); }
    o.result = { pending: true }; render();
    try {
      const r = await fetch('/api/solo/finish', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: o.token, grid: o.g, pseudo: myName(), hints: o.hints }) });
      o.result = await r.json();
      store.scoreLevel = o.level; save();
    } catch (e) { o.result = { error: "Le temps n'a pas pu être envoyé." }; }
    if (S.solo === o) render();
  }
  const getJSON = url => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
  function leaveGame() { closeNet(); S.solo = null; stopClock(); show('lobby'); }
  const conflicts = g => {
    const bad = new Set();
    for (let i = 0; i < 81; i++) if (g[i]) for (let j = i + 1; j < 81; j++) if (g[j] === g[i] && L.same(i, j)) { bad.add(i); bad.add(j); }
    return bad;
  };
  function renderSolo() {
    const o = S.solo, lv = SOLO.LEVELS.find(x => x.id === o.level), done = !!o.end;
    const bad = conflicts(o.g), n = notes();
    const cell = i => {
      const cls = ['cell'];
      let t = '';
      if (o.g[i]) { t = `<span class="dg">${o.g[i]}</span>`; cls.push(o.givens[i] ? 'by-P' : 'by-S'); if (bad.has(i) && !o.givens[i]) cls.push('bad'); }
      else if (n[i]) t = `<span class="notes">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<span>${n[i] & (1 << d) ? d : ''}</span>`).join('')}</span>`;
      if (S.sel >= 0 && !done) { if (i === S.sel) cls.push('sel'); else if (L.same(i, S.sel)) cls.push('hl'); }
      const d = S.sel >= 0 ? o.g[S.sel] : 0;
      if (d && o.g[i] === d) cls.push('same');
      return `<button class="${cls.join(' ')}" data-i="${i}" aria-label="${L.where(i)}${o.g[i] ? ', ' + o.g[i] : ''}">${t}</button>`;
    };
    $('board').innerHTML = [...Array(9).keys()].map(b => `<div class="box" data-b="${b}">${L.regionCells(b).map(cell).join('')}</div>`).join('');
    $('sMode').textContent = `Solo · ${lv.name}`;
    $('sTime').textContent = fmt((o.end || Date.now()) - o.start);
    $('sLeft').textContent = o.g.filter(x => !x).length;
    $('sBestBox').hidden = !o.best;
    if (o.best) $('sBest').textContent = fmt(o.best);
    $('banner').hidden = true;
    $('pTok').className = 'token S';
    $('pTitle').textContent = done ? 'Grille terminée !' : `Niveau ${lv.id} · ${lv.name}`;
    $('pSub').textContent = `Chaque ligne, colonne et région 3×3 contient une fois les chiffres de 1 à 9. Technique utile : ${lv.tech.toLowerCase()}.`;
    $('pHint').textContent = done ? '' : S.pencil ? 'Mode crayon : les chiffres touchés s’ajoutent en petit dans la case.' : S.sel < 0 ? 'Choisis une case, puis un chiffre.' : o.givens[S.sel] ? 'Ce chiffre fait partie de la grille de départ.' : `Case ${L.where(S.sel)}.`;
    const counts = Array(10).fill(0);
    o.g.forEach(d => counts[d]++);
    $('pad').className = 'pad' + (S.pencil ? ' pencil' : '');
    $('pad').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button data-d="${d}" class="${counts[d] >= 9 ? 'done' : ''}" ${done ? 'disabled' : ''}>${d}</button>`).join('');
    setActs(['aErase', 'aHint', 'aNew']);
    $('aErase').disabled = $('aHint').disabled = done;
    $('aHint').textContent = o.hints ? `Indice (${o.hints})` : 'Indice';
    $('aPencil').setAttribute('aria-pressed', S.pencil);
    $('aPencil').disabled = done;
    $('msg').textContent = S.msg;
    const sw = (cls, d, txt) => `<span><i class="sw ${cls}">${d}</i>${txt}</span>`;
    $('legend').innerHTML = sw('by-P', '7', 'grille de départ') + sw('by-S', '7', 'tes chiffres') + sw('bad', '7', 'doublon dans une ligne, colonne ou région');
    $('logBox').hidden = true;
    const c = $('cover');
    c.hidden = !done;
    if (done) c.innerHTML = `<div class="big ok">Bravo !</div><p>${lv.name} terminé en ${fmt(o.end - o.start)}${o.hints ? `, avec ${o.hints} indice${o.hints > 1 ? 's' : ''}` : ', sans indice'}.</p>${resultHTML(o)}
      <div class="acts2"><button class="btn main" id="sAgain">Nouvelle grille</button>${lv.id < 10 ? `<button class="btn" id="sNext">Niveau ${lv.id + 1}</button>` : ''}<button class="btn" id="sMenu">Accueil</button></div>`;
  }
  function resultHTML(o) {
    const r = o.result;
    if (!r || r.offline) return ONLINE ? '' : '<p>Les temps sont enregistrés sur la version en ligne du jeu.</p>';
    if (r.pending) return '<p>Enregistrement du temps…</p>';
    if (r.error) return `<p>${esc(r.error)}</p>`;
    const pen = r.hints ? ` (dont ${fmt(r.hints * 30000)} de pénalité pour ${r.hints} indice${r.hints > 1 ? 's' : ''})` : '';
    if (!r.saved) return `<p>Temps officiel : <b>${fmt(r.ms)}</b>${pen}. Indique un pseudo sur l'accueil pour garder tes temps.</p>`;
    const nth = n => (n === 1 ? '1er' : n + 'e');
    return `<p>Temps officiel : <b>${fmt(r.ms)}</b>${pen}, enregistré pour <b>${esc(myName())}</b>.<br>${nth(r.rank.today)} du jour, ${nth(r.rank.all)} de tous les temps${r.record ? '. Nouveau record perso !' : '.'}</p>`;
  }
  function soloWrite(d) {
    const o = S.solo;
    if (o.end || S.sel < 0 || o.givens[S.sel]) return;
    if (S.pencil) { if (!o.g[S.sel]) notes()[S.sel] ^= 1 << d; }
    else { o.g[S.sel] = o.g[S.sel] === d ? 0 : d; if (o.g[S.sel]) { notes()[S.sel] = 0; for (let j = 0; j < 81; j++) if (L.same(j, S.sel)) notes()[j] &= ~(1 << d); } }
    if (o.g.every((v, i) => v === o.sol[i])) { o.end = Date.now(); stopClock(); submitSolo(); }
    S.msg = '';
    render();
  }
  function soloClick(t) {
    const o = S.solo;
    if (t.dataset.i !== undefined) { if (!o.end) { S.sel = +t.dataset.i; S.msg = ''; render(); } return true; }
    if (t.dataset.d) { soloWrite(+t.dataset.d); return true; }
    switch (t.id) {
      case 'aErase': if (S.sel >= 0 && !o.givens[S.sel]) { o.g[S.sel] = 0; notes()[S.sel] = 0; render(); } return true;
      case 'aHint': {
        let i = S.sel >= 0 && !o.givens[S.sel] && o.g[S.sel] !== o.sol[S.sel] ? S.sel : -1;
        if (i < 0) i = [...Array(81).keys()].find(j => o.g[j] && o.g[j] !== o.sol[j]) ?? -1;
        if (i < 0) { const e = [...Array(81).keys()].filter(j => !o.g[j]); i = e[Math.floor(Math.random() * e.length)]; }
        if (i === undefined || i < 0) return true;
        o.hints++; S.sel = i; S.pencil = false; o.g[i] = 0; soloWrite(o.sol[i]); return true;
      }
      case 'aNew': if (!o.end && o.g.some((v, i) => v && !o.givens[i]) && !confirmQuit(t)) return true; startSolo(o.level); return true;
      case 'aPencil': S.pencil = !S.pencil; render(); return true;
      case 'sAgain': startSolo(o.level); return true;
      case 'sNext': startSolo(o.level + 1); return true;
      case 'sMenu': case 'aQuit': case 'home': leaveGame(); window.scrollTo(0, 0); return true;
    }
    return false;
  }
  function soloKey(e) {
    if (S.solo.end) return;
    if (/^[1-9]$/.test(e.key)) { soloWrite(+e.key); return; }
    const mv = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (mv) { e.preventDefault(); S.sel = S.sel < 0 ? 40 : Math.min(80, Math.max(0, S.sel + mv)); render(); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { if (S.sel >= 0 && !S.solo.givens[S.sel]) { S.solo.g[S.sel] = 0; render(); } }
    else if (e.key === 'n' || e.key === 'N') { S.pencil = !S.pencil; render(); }
  }
  // Affiche seulement les boutons d'action du mode en cours.
  const setActs = ids => ['aPlace', 'aAsk', 'aErase', 'aPass', 'aHint', 'aNew'].forEach(id => { $(id).hidden = !ids.includes(id); });

  // ---------- Évènements ----------
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    const v = view();
    if (t.dataset.mode) { S.mode = t.dataset.mode; store.mode = S.mode; save(); renderModes(); return; }
    if (t.dataset.solo) { startSolo(+t.dataset.solo); return; }
    if (t.dataset.sclv) { store.scoreLevel = +t.dataset.sclv; save(); loadBoard(); return; }
    if (S.solo && S.screen === 'game' && soloClick(t)) return;
    if (t.dataset.i !== undefined && S.screen === 'game') {
      if (!secretsShown() || !v || v.status !== 'play') return;
      S.sel = +t.dataset.i; S.warn = -1; S.msg = ''; render(); return;
    }
    if (t.dataset.d) {
      const d = +t.dataset.d;
      if (S.pencil) {
        if (S.sel < 0 || v.g[S.sel] || new Map(v.fiche).has(S.sel)) { S.msg = 'Choisis une case vide pour y noter des chiffres.'; return render(); }
        notes()[S.sel] ^= 1 << d;
      } else S.d = S.d === d ? 0 : d;
      S.warn = -1; S.msg = ''; render(); return;
    }
    switch (t.id) {
      case 'home': if (S.screen === 'game' && view() && view().status === 'play' && !confirmQuit(t)) return; leaveGame(); break;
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
      case 'bLeave': closeNet(); show('lobby'); break;
      case 'aPlace': doAction({ type: 'place' }); break;
      case 'aAsk': doAction({ type: 'ask' }); break;
      case 'aErase': doAction({ type: 'erase' }); break;
      case 'aPass': doAction({ type: 'pass' }); break;
      case 'aPencil': S.pencil = !S.pencil; S.msg = ''; render(); break;
      case 'aQuit': if (view() && view().status === 'play' && !confirmQuit(t)) return; leaveGame(); break;
      case 'cReview': S.review = true; render(); break;
      case 'cAgain': resetUI(); sendNet({ t: 'rematch', mode: view().mode }); break;
      case 'cModes': leaveGame(); window.scrollTo(0, 0); break;
    }
  });
  // Double clic pour quitter une partie en cours (pas de boîte de dialogue dans un cadre isolé).
  function confirmQuit(t) {
    if (t.dataset.c) { delete t.dataset.c; return true; }
    t.dataset.c = 1; const old = t.textContent; t.textContent = 'Confirmer : quitter ?';
    setTimeout(() => { if (t.dataset.c) { delete t.dataset.c; t.textContent = old; } }, 3500);
    return false;
  }
  document.addEventListener('keydown', e => {
    if (S.screen !== 'game' || /input|textarea/i.test(e.target.tagName)) return;
    if (S.solo) return soloKey(e);
    const v = view();
    if (!v || v.status !== 'play' || !secretsShown()) return;
    if (/^[1-9]$/.test(e.key)) { const b = $('pad').querySelector(`[data-d="${e.key}"]`); if (b && !b.disabled) b.click(); return; }
    const mv = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (mv) { e.preventDefault(); S.sel = S.sel < 0 ? 40 : Math.min(80, Math.max(0, S.sel + mv)); render(); }
    else if (e.key === 'Enter') doAction({ type: 'place' });
    else if (e.key === 'Backspace' || e.key === 'Delete') doAction({ type: 'erase' });
    else if (e.key === 'n' || e.key === 'N') { S.pencil = !S.pencil; render(); }
  });
  if ($('joinCode')) $('joinCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  // Lien d'invitation : #salon-ABCD
  const m = /^#salon-([A-Z0-9]{4})$/.exec(location.hash);
  if (m && ONLINE) {
    $('joinCode').value = m[1];
    const tok = store.rooms && store.rooms[m[1]] && store.rooms[m[1]].token;
    if (tok) online(() => ({ t: 'join', code: m[1], token: tok }));
    else { $('lobbyErr').textContent = `Invitation au salon ${m[1]} : indique ton prénom puis « Rejoindre ».`; $('name').focus(); }
  }
  show('lobby');
}
