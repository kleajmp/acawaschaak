/* AcaWaSchaak – schermweergave voor één gedeeld scherm. */
(function () {
  'use strict';
  const E = window.AcaEngine;
  const $ = id => document.getElementById(id);
  const STORE = 'acawaschaak-state-v1';

  let state = null;
  let history = [];

  // ---------- Opslaan / laden ----------
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ state, history: history.slice(-50) })); } catch (e) { /* vol of geblokkeerd */ }
  }
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE));
      if (d && d.state) { state = d.state; history = (d.history || []).slice(-1); return true; }
    } catch (e) { /* negeren */ }
    return false;
  }
  // Alleen de laatste zet/plaatsing kan ongedaan gemaakt worden, en nooit een worp:
  // na een worp (of Joker-keuze) wordt de geschiedenis gewist, zodat niemand opnieuw kan gooien.
  function act(fn, undoable) {
    const snap = JSON.stringify(state);
    if (fn()) { history = undoable === false ? [] : [snap]; save(); render(); }
  }

  // ---------- Setup ----------
  function renderNames() {
    const n = Math.max(4, Math.min(16, parseInt($('count').value, 10) || 4));
    const box = $('names');
    const old = [...box.querySelectorAll('input')].map(i => i.value);
    box.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const l = document.createElement('label');
      l.innerHTML = `<span class="swatch" style="background:${E.COLORS[i]}"></span>`;
      const inp = document.createElement('input');
      inp.placeholder = `Speler ${i + 1}`;
      inp.value = old[i] || '';
      inp.maxLength = 20;
      l.appendChild(inp);
      box.appendChild(l);
    }
  }

  function startGame() {
    const names = [...$('names').querySelectorAll('input')].map((i, k) => i.value.trim() || `Speler ${k + 1}`);
    state = E.createGame(names);
    history = [];
    save();
    showGame();
  }

  function showGame() {
    $('setup').hidden = true;
    $('game').hidden = false;
    $('btn-new').hidden = false;
    $('btn-undo').hidden = false;
    render();
  }

  // ---------- Bord ----------
  function baseLabel(name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length > 1 && /^\d+$/.test(parts[parts.length - 1])) return (parts[0][0] + parts[parts.length - 1]).toUpperCase();
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
  }
  // Uniek label per speler: bij dubbele initialen komt het spelersnummer erachter.
  function initials(name) {
    const mine = baseLabel(name);
    const same = state.players.filter(p => baseLabel(p.name) === mine);
    if (same.length < 2) return mine;
    const idx = state.players.findIndex(p => p.name === name);
    return mine.slice(0, 1) + (idx + 1);
  }

  function targets() {
    if (state.phase === 'placement') return E.freeStartSquares(state).map(s => ({ r: s.r, c: s.c, capture: null }));
    if (state.phase === 'respawn') return state.respawn.options.map(s => ({ r: s.r, c: s.c, capture: null }));
    if (state.phase === 'play' && state.step === 'move') return E.legalMoves(state, E.currentPlayerId(state), state.piece);
    return [];
  }

  function onCell(r, c) {
    if (state.phase === 'placement') act(() => E.place(state, r, c));
    else if (state.phase === 'respawn') act(() => E.chooseRespawn(state, r, c));
    else if (state.phase === 'play' && state.step === 'move') act(() => E.move(state, r, c));
  }

  function renderBoard() {
    const board = $('board');
    board.innerHTML = '';
    const tg = targets();
    const activeId = state.phase === 'respawn' ? null : (state.phase === 'play' ? E.currentPlayerId(state) : null);
    for (let r = 1; r <= E.SIZE; r++) {
      for (let c = 1; c <= E.SIZE; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell' + ((r + c) % 2 ? ' dark' : '');
        if (E.isCorner(r, c)) { cell.classList.add('corner'); const rot = r === 1 ? (c === 1 ? 0 : 90) : (c === 1 ? 270 : 180);
          cell.insertAdjacentHTML('beforeend', `<span class="mark" style="transform:rotate(${rot}deg)">⇱</span>`); }
        if (E.isThrone(r, c)) { cell.classList.add('throne'); cell.insertAdjacentHTML('beforeend', '<span class="mark">♔</span>'); }
        const st = E.startAt(r, c);
        if (st) cell.insertAdjacentHTML('beforeend', `<span class="tri ${st.edge}"></span>`);
        const p = E.occupant(state, r, c);
        if (p) {
          const el = document.createElement('div');
          el.className = 'piece' + (p.id === activeId ? ' active' : '');
          el.style.background = p.color;
          el.title = p.name + (p.id === state.kingId ? ' (Koning)' : '');
          el.textContent = initials(p.name);
          if (p.id === state.kingId) el.insertAdjacentHTML('beforeend', '<span class="crown">👑</span>');
          cell.appendChild(el);
        }
        const t = tg.find(x => x.r === r && x.c === c);
        if (t) {
          cell.classList.add('target');
          if (t.capture !== null) cell.classList.add('capture');
          cell.addEventListener('click', () => onCell(r, c));
        }
        board.appendChild(cell);
      }
    }
  }

  // ---------- Status en knoppen ----------
  function sw(p) { return `<span class="swatch" style="background:${p.color}"></span>`; }

  function renderStatus() {
    const st = $('status'), ac = $('actions');
    ac.innerHTML = '';
    const btn = (label, fn, cls) => {
      const b = document.createElement('button');
      b.textContent = label; if (cls) b.className = cls;
      b.addEventListener('click', fn); ac.appendChild(b); return b;
    };

    if (state.phase === 'placement') {
      const p = state.players[state.order[state.placeIndex]];
      st.innerHTML = `${sw(p)} <span><b>${esc(p.name)}</b>, kies een vrije startdriehoek.</span>`;
      return;
    }
    if (state.phase === 'respawn') {
      const v = state.players[state.respawn.playerId];
      st.innerHTML = `${sw(v)} <span><b>${esc(v.name)}</b> is geslagen. Kies een vrij startvak in het tegenovergestelde kwadrant. Of gelijk waar indien je op de troon staat.</span>`;
      return;
    }
    if (state.phase === 'over') {
      const w = state.players[state.winner];
      st.innerHTML = `${sw(w)} <span class="winner">👑 ${esc(w.name)} ontsnapt en wint het spel! (${state.turn} beurten)</span>`;
      btn('Nieuw spel', newGame);
      return;
    }

    const pid = E.currentPlayerId(state);
    const p = state.players[pid];
    let role = pid === state.kingId ? 'Koning' : 'Jager';
    if (state.kingId === null) role = 'race naar de kroon';
    let txt = `${sw(p)} <span>Aan zet: <b>${esc(p.name)}</b> <small>(${role}, beurt ${state.turn + 1})</small></span>`;
    if (state.die) txt += ` <span class="die" title="${E.PIECE_LABEL[state.die]}">${E.PIECE_SYMBOL[state.die]}</span>`;
    if (state.piece && state.step !== 'choose') txt += ` <span>speelt als <b>${E.PIECE_LABEL[state.piece]}</b></span>`;
    st.innerHTML = txt;

    if (state.step === 'roll') btn('🎲 Gooi de dobbelsteen', () => act(() => E.roll(state) !== null, false));
    if (state.step === 'choose') {
      E.PIECES.forEach(pc => btn(`${E.PIECE_SYMBOL[pc]} ${E.PIECE_LABEL[pc]}`, () => act(() => E.choosePiece(state, pc), false)));
    }
    if (state.step === 'move') {
      const s = document.createElement('span');
      s.textContent = 'Klik op een groen gemarkeerd vak (rode ring = slaan).';
      ac.appendChild(s);
    }
    if (state.step === 'nomove') btn('Geen geldige zet: beurt overslaan', () => act(() => E.skip(state)));
  }

  function renderPlayers() {
    const cur = state.phase === 'play' ? E.currentPlayerId(state) : null;
    let h = '<table><tr><th>#</th><th>Speler</th><th>Geslagen</th><th>Gepakt</th><th>Kroon</th></tr>';
    state.order.forEach((id, i) => {
      const p = state.players[id];
      h += `<tr class="${id === cur ? 'current' : ''}"><td>${i + 1}</td><td>${sw(p)} ${esc(p.name)}${id === state.kingId ? ' 👑' : ''}${p.skipNext ? ' ⏸' : ''}</td>` +
        `<td>${p.stats.captures}</td><td>${p.stats.captured}</td><td>${p.stats.crowned}</td></tr>`;
    });
    $('players').innerHTML = '<h3>Spelers</h3>' + h + '</table>';
  }

  function renderLog() {
    const ol = $('log');
    ol.innerHTML = state.log.slice().reverse().map(l => `<li>${esc(l.text)}</li>`).join('');
  }

  function render() {
    renderBoard(); renderStatus(); renderPlayers(); renderLog();
    $('btn-undo').disabled = history.length === 0;
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }

  function newGame() {
    if (state && state.phase !== 'over' && !confirm('Het huidige spel stoppen en een nieuw spel beginnen?')) return;
    localStorage.removeItem(STORE);
    state = null; history = [];
    $('game').hidden = true; $('setup').hidden = false;
    $('btn-new').hidden = true; $('btn-undo').hidden = true;
  }

  function undo() {
    if (!history.length) return;
    state = JSON.parse(history.pop());
    save(); render();
  }

  // ---------- Start ----------
  $('count').addEventListener('input', renderNames);
  $('btn-start').addEventListener('click', startGame);
  $('btn-new').addEventListener('click', newGame);
  $('btn-undo').addEventListener('click', undo);
  $('btn-rules').addEventListener('click', () => $('rules').showModal());
  $('btn-rules-close').addEventListener('click', () => $('rules').close());
  $('rules').addEventListener('click', e => { if (e.target === $('rules')) $('rules').close(); });
  renderNames();
  if (load()) showGame();
})();
