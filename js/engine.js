/* AcaWaSchaak – spelregels (engine). Geen DOM-code: ook bruikbaar voor de simulatie. */
(function (global) {
  'use strict';

  const SIZE = 11;
  const THRONE = { r: 6, c: 6 };
  const CORNERS = [[1, 1], [1, 11], [11, 1], [11, 11]];
  const POS = [3, 5, 7, 9];

  // 16 startdriehoeken met de rand waarop ze liggen.
  const START_SQUARES = [];
  POS.forEach(c => START_SQUARES.push({ r: 1, c, edge: 'top' }));
  POS.forEach(r => START_SQUARES.push({ r, c: SIZE, edge: 'right' }));
  POS.slice().reverse().forEach(c => START_SQUARES.push({ r: SIZE, c, edge: 'bottom' }));
  POS.slice().reverse().forEach(r => START_SQUARES.push({ r, c: 1, edge: 'left' }));

  const PIECES = ['pion', 'paard', 'loper', 'toren', 'koningin'];
  const DIE_FACES = ['pion', 'paard', 'loper', 'toren', 'koningin', 'joker'];
  const PIECE_LABEL = { pion: 'Pion', paard: 'Paard', loper: 'Loper', toren: 'Toren', koningin: 'Koningin', joker: 'Joker', koning: 'Koning' };
  const PIECE_SYMBOL = { pion: '♟', paard: '♞', loper: '♝', toren: '♜', koningin: '♛', joker: '★', koning: '♚' };

  const COLORS = ['#e6194b', '#3cb44b', '#ffe119', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6',
    '#bfef45', '#fabed4', '#469990', '#dcbeff', '#9a6324', '#800000', '#aaffc3', '#000075'];

  const FORWARD = { top: [1, 0], bottom: [-1, 0], left: [0, 1], right: [0, -1] };

  function inside(r, c) { return r >= 1 && r <= SIZE && c >= 1 && c <= SIZE; }
  function isCorner(r, c) { return CORNERS.some(([a, b]) => a === r && b === c); }
  function isThrone(r, c) { return r === THRONE.r && c === THRONE.c; }
  function startAt(r, c) { return START_SQUARES.find(s => s.r === r && s.c === c) || null; }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function createGame(names, rng) {
    rng = rng || Math.random;
    if (names.length < 4 || names.length > 16) throw new Error('4 tot 16 spelers');
    const players = names.map((name, i) => ({
      id: i, name, color: COLORS[i], r: null, c: null, edge: null, skipNext: false,
      stats: { captures: 0, captured: 0, crowned: 0, noMove: 0 }
    }));
    return {
      players,
      order: shuffle(players.map(p => p.id), rng),
      phase: 'placement',      // placement | play | respawn | over
      placeIndex: 0,
      current: 0,              // index in order
      kingId: null,
      turn: 0,                 // aantal gespeelde beurten
      step: 'roll',            // roll | choose | move | nomove
      die: null,
      piece: null,
      respawn: null,           // { playerId, options: [{r,c}], after: 'advance' }
      winner: null,
      crownChanges: 0,
      firstCrownTurn: null,
      log: []
    };
  }

  function currentPlayerId(s) { return s.order[s.current]; }
  function occupant(s, r, c) { return s.players.find(p => p.r === r && p.c === c) || null; }
  function addLog(s, text) { s.log.push({ turn: s.turn, text }); }

  // ---------- Plaatsing ----------
  function freeStartSquares(s) { return START_SQUARES.filter(sq => !occupant(s, sq.r, sq.c)); }

  function place(s, r, c) {
    if (s.phase !== 'placement') return false;
    const sq = startAt(r, c);
    if (!sq || occupant(s, r, c)) return false;
    const p = s.players[s.order[s.placeIndex]];
    p.r = r; p.c = c; p.edge = sq.edge;
    addLog(s, `${p.name} kiest startvak (${r},${c}).`);
    s.placeIndex++;
    if (s.placeIndex >= s.order.length) {
      s.phase = 'play';
      s.current = 0;
      startTurn(s);
    }
    return true;
  }

  // ---------- Zetten ----------
  function slide(s, p, dirs, out) {
    for (const [dr, dc] of dirs) {
      let r = p.r + dr, c = p.c + dc;
      while (inside(r, c)) {
        const o = occupant(s, r, c);
        out.push({ r, c, capture: o ? o.id : null });
        if (o) break;
        r += dr; c += dc;
      }
    }
  }

  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

  function legalMoves(s, pid, piece) {
    const p = s.players[pid];
    const out = [];
    const step = (dr, dc) => {
      const r = p.r + dr, c = p.c + dc;
      if (!inside(r, c)) return;
      const o = occupant(s, r, c);
      out.push({ r, c, capture: o ? o.id : null });
    };
    switch (piece) {
      case 'pion': {
        // Zoals in het echte schaken: recht vooruit stappen (niet slaan),
        // schuin vooruit enkel om te slaan. Vanaf een startdriehoek mag de
        // eerste stap 2 vakjes zijn (beide vakjes leeg).
        const [fr, fc] = FORWARD[p.edge];
        const empty = (r, c) => inside(r, c) && !occupant(s, r, c);
        if (empty(p.r + fr, p.c + fc)) {
          out.push({ r: p.r + fr, c: p.c + fc, capture: null });
          const onStart = !!startAt(p.r, p.c);
          if (onStart && empty(p.r + 2 * fr, p.c + 2 * fc)) out.push({ r: p.r + 2 * fr, c: p.c + 2 * fc, capture: null });
        }
        const diags = fr !== 0 ? [[fr, 1], [fr, -1]] : [[1, fc], [-1, fc]];
        diags.forEach(([a, b]) => {
          const r = p.r + a, c = p.c + b;
          const o = inside(r, c) ? occupant(s, r, c) : null;
          if (o) out.push({ r, c, capture: o.id });
        });
        break;
      }
      case 'paard': KNIGHT.forEach(([a, b]) => step(a, b)); break;
      case 'loper': slide(s, p, DIAG, out); break;
      case 'toren': slide(s, p, ORTHO, out); break;
      case 'koningin': slide(s, p, DIAG.concat(ORTHO), out); break;
      case 'koning': DIAG.concat(ORTHO).forEach(([a, b]) => step(a, b)); break;
    }
    return out;
  }

  function startTurn(s) {
    // Wie geslagen werd en een nieuw startvak koos, slaat zijn eerstvolgende beurt over.
    let guard = 0;
    while (s.players[currentPlayerId(s)].skipNext && guard++ < s.order.length) {
      const q = s.players[currentPlayerId(s)];
      q.skipNext = false;
      addLog(s, `${q.name} slaat deze beurt over (net herstart).`);
      s.turn++;
      s.current = (s.current + 1) % s.order.length;
    }
    const pid = currentPlayerId(s);
    const p = s.players[pid];
    s.die = null; s.piece = null;
    if (pid === s.kingId) { s.piece = 'koning'; s.step = 'move'; }
    else { s.step = 'roll'; }
    if (s.step === 'move' && legalMoves(s, pid, s.piece).length === 0) s.step = 'nomove';
  }

  function roll(s, rng) {
    rng = rng || Math.random;
    if (s.phase !== 'play' || s.step !== 'roll') return null;
    const face = DIE_FACES[Math.floor(rng() * 6)];
    s.die = face;
    const p = s.players[currentPlayerId(s)];
    addLog(s, `${p.name} gooit ${PIECE_LABEL[face]}.`);
    if (face === 'joker') { s.step = 'choose'; }
    else { setPiece(s, face); }
    return face;
  }

  function choosePiece(s, piece) {
    if (s.step !== 'choose' || !PIECES.includes(piece)) return false;
    addLog(s, `${s.players[currentPlayerId(s)].name} kiest ${PIECE_LABEL[piece]}.`);
    setPiece(s, piece);
    return true;
  }

  function setPiece(s, piece) {
    s.piece = piece;
    s.step = legalMoves(s, currentPlayerId(s), piece).length ? 'move' : 'nomove';
  }

  function quadrantHalves(v) { return v < 6 ? ['laag'] : v > 6 ? ['hoog'] : ['laag', 'hoog']; }
  function opposite(h) { return h === 'laag' ? 'hoog' : 'laag'; }

  // Vrije startvakken in het tegenovergestelde kwadrant van (r,c).
  function respawnOptions(s, r, c) {
    const free = freeStartSquares(s);
    if (isThrone(r, c)) return free;
    const rows = quadrantHalves(r).map(opposite);
    const cols = quadrantHalves(c).map(opposite);
    const opts = free.filter(sq => rows.some(h => quadrantHalves(sq.r).includes(h)) &&
      cols.some(h => quadrantHalves(sq.c).includes(h)));
    return opts.length ? opts : free;
  }

  function move(s, r, c) {
    if (s.phase !== 'play' || s.step !== 'move') return false;
    const pid = currentPlayerId(s);
    const p = s.players[pid];
    const m = legalMoves(s, pid, s.piece).find(x => x.r === r && x.c === c);
    if (!m) return false;
    p.r = r; p.c = c;
    let msg = `${p.name} zet als ${PIECE_LABEL[s.piece]} naar (${r},${c})`;

    if (m.capture !== null) {
      const victim = s.players[m.capture];
      p.stats.captures++; victim.stats.captured++;
      victim.r = null; victim.c = null;
      if (victim.id === s.kingId) {
        s.kingId = pid; s.crownChanges++; p.stats.crowned++;
        addLog(s, `${msg} en slaat Koning ${victim.name}! ${p.name} is de nieuwe Koning.`);
      } else {
        addLog(s, `${msg} en slaat ${victim.name}.`);
      }
      const options = respawnOptions(s, r, c);
      if (options.length === 0) {
        // Uitzonderlijk: geen enkel startvak vrij. Elk vrij randvak mag dan.
        for (let i = 1; i <= SIZE; i++) for (let j = 1; j <= SIZE; j++)
          if ((i === 1 || j === 1 || i === SIZE || j === SIZE) && !isCorner(i, j) && !occupant(s, i, j))
            options.push({ r: i, c: j, edge: i === 1 ? 'top' : i === SIZE ? 'bottom' : j === 1 ? 'left' : 'right' });
      }
      s.respawn = { playerId: victim.id, options };
      s.phase = 'respawn';
    } else {
      addLog(s, msg + '.');
    }

    if (s.kingId === null && isThrone(r, c)) {
      s.kingId = pid; p.stats.crowned++; s.crownChanges++; s.firstCrownTurn = s.turn + 1;
      addLog(s, `👑 ${p.name} landt op de troon en wordt Koning!`);
    }
    if (pid === s.kingId && isCorner(r, c)) {
      s.phase = 'over'; s.winner = pid; s.turn++;
      addLog(s, `🏆 Koning ${p.name} ontsnapt via een vluchthoek en wint het spel!`);
      return true;
    }
    if (s.phase === 'play') endTurn(s);
    return true;
  }

  function chooseRespawn(s, r, c) {
    if (s.phase !== 'respawn') return false;
    const opt = s.respawn.options.find(o => o.r === r && o.c === c);
    if (!opt || occupant(s, r, c)) return false;
    const v = s.players[s.respawn.playerId];
    v.r = r; v.c = c; v.edge = opt.edge;
    v.skipNext = true;
    addLog(s, `${v.name} herstart op startvak (${r},${c}).`);
    s.respawn = null;
    s.phase = 'play';
    endTurn(s);
    return true;
  }

  function skip(s) {
    if (s.phase !== 'play' || s.step !== 'nomove') return false;
    const p = s.players[currentPlayerId(s)];
    p.stats.noMove++;
    addLog(s, `${p.name} heeft geen geldige zet en slaat de beurt over.`);
    endTurn(s);
    return true;
  }

  function endTurn(s) {
    s.turn++;
    s.current = (s.current + 1) % s.order.length;
    startTurn(s);
  }

  global.AcaEngine = {
    SIZE, THRONE, CORNERS, START_SQUARES, PIECES, DIE_FACES, PIECE_LABEL, PIECE_SYMBOL, COLORS,
    isCorner, isThrone, startAt, createGame, currentPlayerId, occupant, freeStartSquares, place,
    legalMoves, roll, choosePiece, move, chooseRespawn, skip, respawnOptions
  };
})(typeof window !== 'undefined' ? window : globalThis);
