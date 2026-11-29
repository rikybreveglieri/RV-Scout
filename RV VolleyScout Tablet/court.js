/* Campo orizzontale, come lo vede chi sta in panchina: una squadra a sinistra, l'altra a destra, rete al centro.
   Unità del disegno: decimetri (il campo è 180 × 90), con 3 m di zona libera dietro le linee di fondo.
   Ogni squadra ha le sue coordinate: u = distanza dal suo lato sinistro, v = distanza dalla rete, in caselle
   da 3 m; le zone e le sottozone si calcolano come sul PC (dv_codes.zone_at). */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const DV = node ? require('./codes.js') : root.DV;
  const Engine = node ? require('./engine.js') : root.Engine;
  const C = { W: 240, H: 130, x0: 30, x1: 210, y0: 20, y1: 110, net: 120, cell: 30 };

  const onLeft = (m, side) => (side === Engine.OWN) === (m.ownLeft !== false);

  function toScreen(left, u, v) {
    return left ? [C.net - C.cell * v, C.y0 + C.cell * u] : [C.net + C.cell * v, C.y1 - C.cell * u];
  }
  function fromScreen(left, x, y) {
    return left ? [(y - C.y0) / C.cell, (C.net - x) / C.cell] : [(C.y1 - y) / C.cell, (x - C.net) / C.cell];
  }

  /* Zona e sottozona di un punto toccato, dal punto di vista della squadra di quella metà campo. */
  function zoneAtPoint(m, x, y) {
    const left = x < C.net;
    const side = left === (m.ownLeft !== false) ? Engine.OWN : Engine.OPP;
    let [u, v] = fromScreen(left, x, y);
    const out = x < C.x0 || x > C.x1 || y < C.y0 || y > C.y1;
    u = Math.min(2.999, Math.max(0, u));
    v = Math.min(2.999, Math.max(0, v));
    const col = Math.floor(u), row = Math.floor(v);
    const [zone, sub] = DV.zoneAt(col, row, true, u - col, v - row);
    return { side, zone, sub, out };
  }

  /* Punto della griglia DataVolley (start_xy, end_xy) sullo schermo: la griglia è nel sistema della squadra
     che ha fatto l'azione (x dal suo lato sinistro, y dalla sua linea di fondo alla linea di fondo avversaria). */
  function gridToScreen(m, side, g) {
    const col = (g - 1) % 100 + 1, row = Math.floor((g - 1) / 100) + 1;
    const x = (col - 11) * 3 / 80 + 0.5 + 3 / 160;
    const y = (row - 11) * 6 / 81 + 0.5 + 3 / 81;
    return toScreen(onLeft(m, side), x - 0.5, 3.5 - y);
  }

  const ROT = { 4: [0.5, 0.55], 3: [1.5, 0.55], 2: [2.5, 0.55], 5: [0.5, 2.25], 6: [1.5, 2.25], 1: [2.5, 2.25] };
  const PLAY = { 4: [0.5, 0.5], 3: [1.5, 0.42], 2: [2.5, 0.5], 5: [0.5, 2.3], 6: [1.5, 2.55], 1: [2.5, 2.3] };
  const BACK_ATTACK = { 5: '7', 6: '8', 1: '9' };

  /* Ruolo in campo: quello scelto nella formazione (passa a chi entra con un cambio), altrimenti quello in rosa;
     il palleggiatore è chi alza (dopo un doppio cambio è chi è entrato ad alzare); un secondo palleggiatore in
     campo gioca da opposto; il libero è il libero. */
  function roleIn(m, side, setterNo, roles) {
    const lib = Engine.liberoOf(m, side).no;
    return n => {
      if (n === lib) return 'Libero';
      const r = (roles && roles[n]) || Engine.roleOf(m, side, n);
      if (setterNo) {
        if (n === setterNo) return 'Palleggiatore';
        if (r === 'Palleggiatore') return 'Opposto';
      }
      return r;
    };
  }

  /* Posizioni in gioco con il 5-1: in prima linea banda in 4, centrale in 3, opposto o palleggiatore in 2;
     in seconda linea libero (o centrale) in 5, banda in 6, palleggiatore o opposto in 1. Se i ruoli mancano
     o non tornano, le giocatrici restano nella zona di rotazione. */
  function inPlayZones(m, side, lineup, setterNo, roles) {
    const role = roleIn(m, side, setterNo, roles);
    const want = { front: { Schiacciatore: 4, Centrale: 3, Opposto: 2, Palleggiatore: 2 },
      back: { Libero: 5, Centrale: 5, Schiacciatore: 6, Palleggiatore: 1, Opposto: 1 } };
    const out = {};
    for (const [row, zones] of [['front', [4, 3, 2]], ['back', [5, 6, 1]]]) {
      const got = zones.map(z => want[row][role(lineup[z - 1])]);
      if (got.every(Boolean) && new Set(got).size === 3) zones.forEach((z, i) => { out[lineup[z - 1]] = got[i]; });
    }
    return out;
  }

  /* Schemi di ricezione del 5-1, come in Click&Scout: uno per rotazione (posizione del palleggiatore), con
     l'ordine classico palleggio, banda, centrale, opposto, banda, centrale. Ricevono le due bande e il libero;
     l'opposto non riceve; il palleggiatore si avvicina alla rete per penetrare. Le posizioni rispettano le
     regole di sovrapposizione (avanti/dietro e destra/sinistra rispetto alle compagne vicine).
     Coordinate [u, v]: u dal lato sinistro della squadra, v dalla rete, in caselle da 3 m. */
  const RECEPTION_3 = {
    1: { 1: [2.8, 2.7], 2: [2.4, 1.85], 3: [1.3, 0.3], 4: [0.4, 0.32], 5: [0.55, 2.0], 6: [1.5, 2.1] },
    6: { 6: [2.0, 0.95], 1: [2.45, 2.15], 2: [2.65, 0.3], 3: [1.85, 0.3], 4: [0.55, 1.9], 5: [1.45, 2.2] },
    5: { 5: [1.0, 0.85], 6: [1.55, 2.25], 1: [2.45, 2.2], 2: [2.6, 0.3], 3: [0.6, 1.85], 4: [0.35, 0.3] },
    4: { 4: [0.35, 0.3], 5: [0.55, 2.0], 6: [1.5, 2.1], 1: [2.8, 2.7], 2: [2.4, 1.85], 3: [1.3, 0.3] },
    3: { 3: [1.5, 0.3], 4: [0.55, 1.9], 5: [1.35, 2.1], 6: [1.9, 2.8], 1: [2.45, 2.05], 2: [2.65, 0.3] },
    2: { 2: [2.65, 0.3], 3: [0.7, 1.85], 4: [0.35, 0.3], 5: [0.4, 2.75], 6: [1.55, 2.2], 1: [2.45, 2.15] },
  };
  const NEXT = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 1 };          // ordine della formazione dopo una zona
  const STANDARD = ['Palleggiatore', 'Schiacciatore', 'Centrale', 'Opposto', 'Schiacciatore', 'Centrale'];

  /* Posizioni in ricezione: {numero: [u, v]} oppure null se mancano dei ruoli.
     scheme '3': ricezione a tre (opposto fuori), '4': riceve anche l'opposto quando è in seconda linea.
     Con l'ordine classico usa gli schemi per rotazione; con qualsiasi altra formazione (ordine invertito,
     doppio cambio, due palleggiatori) costruisce lo schema con le stesse regole. */
  function receptionSpots(m, side, lineup, scheme, setterNo, roles) {
    const role = roleIn(m, side, setterNo, roles);
    if (lineup.some(n => !role(n))) return null;
    const asTable = n => (role(n) === 'Libero' ? 'Centrale' : role(n));
    const setterZone = lineup.findIndex(n => role(n) === 'Palleggiatore') + 1;
    if (setterZone && scheme !== '4') {
      let z = setterZone;
      const order = [];
      for (let k = 0; k < 6; k++) { order.push(asTable(lineup[z - 1])); z = NEXT[z]; }
      if (order.join() === STANDARD.join()) {
        const out = {};
        lineup.forEach((n, i) => { out[n] = RECEPTION_3[setterZone][i + 1].slice(); });
        return out;
      }
    }
    return buildReception(lineup, role, scheme);
  }

  const COL = { 4: 0, 3: 1, 2: 2, 5: 0, 6: 1, 1: 2 };
  const FRONT_OF = { 5: 4, 6: 3, 1: 2 };

  /* Schema costruito: chi riceve in linea a metà campo; chi non riceve via dalla linea (a rete se è in prima
     linea; il palleggiatore in seconda linea vicino alla rete pronto a penetrare, dietro la compagna davanti
     se quella riceve; opposto o centrale in seconda linea in fondo). Poi si sistemano le regole di
     sovrapposizione: ogni giocatrice davanti o dietro e a destra o a sinistra delle compagne vicine. */
  function buildReception(lineup, role, scheme) {
    const P = lineup.map((n, i) => ({ n, zone: i + 1, col: COL[i + 1], front: i >= 1 && i <= 3, role: role(n) }));
    const at = z => P[z - 1];
    const recv = P.filter(p => p.role === 'Schiacciatore' || p.role === 'Libero' ||
      (scheme === '4' && p.role === 'Opposto' && !p.front));
    if (recv.length < 2 || recv.length > 4) return null;
    recv.sort((a, b) => a.col - b.col || (a.front === b.front ? 0 : a.front ? -1 : 1));
    const slots = { 2: [0.9, 2.1], 3: [0.55, 1.5, 2.45], 4: [0.45, 1.15, 1.85, 2.55] }[recv.length];
    recv.forEach((p, i) => { p.u = slots[i]; p.v = p.front ? 1.85 : 2.1; p.recv = true; });
    for (const p of P) {
      if (p.recv) continue;
      if (p.front) { p.u = p.col + 0.5; p.v = 0.3; }
      else if (p.role === 'Palleggiatore') {
        const f = at(FRONT_OF[p.zone]);
        p.u = Math.min(2.75, p.col + 0.75);
        p.v = f.recv ? 2.75 : 0.95;
      } else { p.u = p.col + 0.5; p.v = 2.8; }
    }
    for (let k = 0; k < 6; k++) {
      // davanti/dietro: chi è in prima linea sta davanti alla compagna della stessa colonna
      for (const [fz, bz] of [[4, 5], [3, 6], [2, 1]]) {
        const f = at(fz), b = at(bz);
        if (b.v < f.v + 0.45) { if (f.v + 0.45 <= 2.9) b.v = f.v + 0.45; else f.v = b.v - 0.45; }
      }
      // destra/sinistra: 4 a sinistra di 3 a sinistra di 2, e 5, 6, 1 nello stesso modo
      for (const row of [[4, 3, 2], [5, 6, 1]]) {
        for (let i = 1; i < 3; i++) { const a = at(row[i - 1]), b = at(row[i]); if (b.u < a.u + 0.35) b.u = a.u + 0.35; }
        for (let i = 1; i >= 0; i--) { const a = at(row[i]), b = at(row[i + 1]); if (b.u > 2.8) b.u = 2.8; if (a.u > b.u - 0.35) a.u = b.u - 0.35; }
      }
    }
    // giocatrici troppo vicine: chi non riceve si sposta in profondità
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
      const a = P[i], b = P[j];
      if (Math.hypot(a.u - b.u, a.v - b.v) < 0.5) { const q = a.recv ? b : a; if (!q.front) q.v = Math.min(2.95, q.v + 0.5); }
    }
    const out = {};
    for (const p of P) out[p.n] = [p.u, p.v];
    return out;
  }

  /* Perché lo schema di ricezione non si può applicare: testo da mostrare, oppure ''. */
  function receptionProblem(m, side, rally) {
    const lineup = Engine.displayLineup(m, rally, side);
    if (!lineup || (m.settings || {}).reception === 'off') return '';
    const st = Engine.teamState(rally, side);
    const role = roleIn(m, side, st.setterNo, st.roles);
    const missing = lineup.filter(n => !role(n));
    if (missing.length) return `Ricezione: manca il ruolo in campo di ${missing.join(', ')} (Formazioni)`;
    return receptionSpots(m, side, lineup, (m.settings || {}).reception || '3', st.setterNo, st.roles) ? '' : 'Ricezione: ruoli non adatti a uno schema';
  }

  /* Giocatrici di una squadra da disegnare: numero, punto sullo schermo, zona di rotazione, zona in gioco,
     zona di partenza dell'attacco (solo quando i ruoli la rendono affidabile). */
  function layoutTeam(m, rally, side, phase) {
    const lineup = Engine.displayLineup(m, rally, side);
    if (!lineup) return [];
    const left = onLeft(m, side);
    const serve = Engine.serving(m, rally) === side;
    const st0 = Engine.teamState(rally, side);
    const play = phase === 'play' ? inPlayZones(m, side, lineup, st0.setterNo, st0.roles) : {};
    const recv = phase === 'serve' && !serve && (m.settings || {}).reception !== 'off' ? receptionSpots(m, side, lineup, (m.settings || {}).reception || '3', st0.setterNo, st0.roles) : null;
    const st = Engine.teamState(rally, side);
    const lib = Engine.liberoOf(m, side).no;
    return lineup.map((number, i) => {
      const zone = i + 1;
      const pz = play[number];
      let uv;
      if (phase === 'serve' && serve && zone === 1) uv = [2.5, 3.4];
      else if (recv) uv = recv[number];
      else uv = pz ? PLAY[pz] : ROT[zone];
      const [x, y] = toScreen(left, uv[0], uv[1]);
      const front = (pz || zone) >= 2 && (pz || zone) <= 4;
      const attackZone = pz ? (front ? String(pz) : BACK_ATTACK[pz]) : '';
      return { number, x, y, zone, playZone: pz || 0, front, attackZone, server: phase === 'serve' && serve && zone === 1,
        setter: st.setterNo === number, libero: number === lib };
    });
  }

  // Numeri delle zone sul campo, dal punto di vista di ogni squadra: piccoli, nell'angolo di ogni casella,
  // così non finiscono sotto le giocatrici.
  function zoneLabels(m) {
    const out = [];
    const grid = [[4, 3, 2], [7, 8, 9], [5, 6, 1]];
    for (const left of [true, false]) {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const [x1, y1] = toScreen(left, col, row);
          const [x2, y2] = toScreen(left, col + 1, row + 1);
          out.push({ x: Math.min(x1, x2) + 3, y: Math.min(y1, y2) + 7.5, zone: grid[row][col] });
        }
      }
    }
    return out;
  }

  const api = { C, receptionSpots, receptionProblem, buildReception, onLeft, toScreen, fromScreen, zoneAtPoint, gridToScreen, layoutTeam, inPlayZones, zoneLabels };
  if (node) module.exports = api;
  else root.Court = api;
})(typeof self !== 'undefined' ? self : this);
