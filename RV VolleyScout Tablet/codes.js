/* Codici di scouting con la legenda di DataVolley: la stessa logica di dv_codes.py del programma per PC,
   così le azioni registrate sul tablet si importano sul PC con gli stessi valori. */
(function (root) {
  'use strict';
  const SKILLS = { S: 'Battuta', R: 'Ricezione', A: 'Attacco', B: 'Muro', D: 'Difesa', E: 'Alzata', F: 'Free ball' };
  const SKILL_LETTER = Object.fromEntries(Object.entries(SKILLS).map(([k, v]) => [v, k]));
  const TYPES = { H: 'alta / flottante', M: 'mezza / salto flottante', Q: 'veloce / salto spin', T: 'tesa',
    U: 'super', N: 'spinta / veloce', O: 'altro' };
  const GRADES = { '#': 'perfetto / punto', '+': 'positivo', '!': 'ripetizione / ricezione slash', '-': 'negativo',
    '/': 'murato / pessimo', '=': 'errore' };
  const DEFAULT_TYPE = 'H';
  const DEFAULT_GRADE = '+';
  const COMBO_ZONE = { X5: '4', V5: '4', X6: '2', V6: '2', X8: '9', V8: '9', XP: '8', VP: '8',
    X1: '3', X2: '3', X7: '3', XC: '3', XM: '3', CF: '2', X3: '3', X4: '4',
    X9: '4', V3: '3', V4: '4', XD: '2', XT: '2', XB: '9' };
  const ATTACK_POSITION = { 7: '4', 8: '6', 9: '1' };

  const CODE = /^([*A])?(\d{1,2})([SRABDEF])([HMQTUNO])?([#+!\-/=])?([A-Z][A-Z0-9])?([1-9])?([1-9])?([A-D])?$/;
  const POINT = /^([*A])P$/;
  const SUBSTITUTION = /^([*A])C(\d{1,2})[:.](\d{1,2})$/;
  const TIMEOUT = /^([*A])T$/;
  const SETTER = /^([*A])Z([1-6])$/;

  const CENTRE = { 4: [1.0, 3.0], 3: [2.0, 3.0], 2: [3.0, 3.0], 7: [1.0, 2.0], 8: [2.0, 2.0],
    9: [3.0, 2.0], 5: [1.0, 1.0], 6: [2.0, 1.0], 1: [3.0, 1.0] };
  const SUBZONE = { A: [-0.25, 0.25], B: [0.25, 0.25], C: [0.25, -0.25], D: [-0.25, -0.25] };

  class CodeError extends Error {}

  // Python's round(): halves go to the even number.
  function pyRound(x) {
    const r = Math.round(x);
    if (Math.abs(x % 1) === 0.5 && r % 2 !== 0) return r - 1;
    return r;
  }

  function gridIndex(x, y) {
    let col = pyRound((x - 0.5 - 3.0 / 160) * 80 / 3.0 + 11);
    let row = pyRound((y - 0.5 - 3.0 / 81) * 81 / 6.0 + 11);
    col = Math.min(100, Math.max(1, col));
    row = Math.min(101, Math.max(1, row));
    return (row - 1) * 100 + col;
  }

  function zonePoint(zone, subzone, ownHalf, serve) {
    let [x, y] = CENTRE[zone];
    if (subzone) { x += SUBZONE[subzone][0]; y += SUBZONE[subzone][1]; }
    if (serve) y = 0.35;
    return ownHalf ? gridIndex(x, y) : gridIndex(4.0 - x, 7.0 - y);
  }

  const team = prefix => (prefix === 'A' ? 'a' : '*');
  const other = side => (side === '*' ? 'a' : '*');
  const pad2 = n => String(parseInt(n, 10)).padStart(2, '0');

  function build(side, number, skill, kind = DEFAULT_TYPE, grade = DEFAULT_GRADE, combo = '', start = '', end = '', sub = '') {
    const tail = `${combo || '~~'}${start || '~'}${end || '~'}${sub || ''}`.replace(/~+$/, '');
    return `${side}${pad2(number)}${skill}${kind}${grade}${tail}`;
  }

  function parse(text) {
    const code = String(text || '').trim().toUpperCase().replace(/ /g, '');
    if (!code) throw new CodeError('Scrivi un codice, per esempio 10AH#X54 oppure *p.');
    if (!'*A'.includes(code[0]) && /[A-Z]/.test(code[0])) {
      throw new CodeError(`«${text}»: il codice inizia con il numero di maglia, oppure con * o a per la squadra.`);
    }
    let m = POINT.exec(code);
    if (m) return { kind: 'point', team: team(m[1]), code: team(m[1]) + 'p' };
    m = SUBSTITUTION.exec(code);
    if (m) {
      const out = String(parseInt(m[2], 10)), enter = String(parseInt(m[3], 10));
      return { kind: 'substitution', team: team(m[1]), out, in: enter, code: `${team(m[1])}c${pad2(out)}:${pad2(enter)}` };
    }
    m = TIMEOUT.exec(code);
    if (m) return { kind: 'timeout', team: team(m[1]), code: `${team(m[1])}T` };
    m = SETTER.exec(code);
    if (m) return { kind: 'setter', team: team(m[1]), zone: m[2], code: `${team(m[1])}z${m[2]}` };
    m = CODE.exec(code);
    if (!m) {
      throw new CodeError(`«${text}» non è un codice valido. Ordine: squadra, numero, fondamentale (S R A B D E F), ` +
        'tipo (H M Q T U N O), esito (# + ! - / =), combinazione, zona di partenza, zona di arrivo, sottozona (A-D).');
    }
    let [, side, number, skill, kind, grade, combo, start, end, sub] = m;
    if (combo && !'AE'.includes(skill)) {
      throw new CodeError(`«${text}»: la combinazione (es. X5, K1) si usa solo per attacco e alzata.`);
    }
    if (skill === 'A' && combo && start && !end) { end = start; start = COMBO_ZONE[combo] || ''; }
    if (skill === 'A' && !start && combo in COMBO_ZONE) start = COMBO_ZONE[combo];
    if (sub && !end) throw new CodeError(`«${text}»: la sottozona ${sub} va scritta dopo la zona di arrivo.`);
    side = team(side);
    kind = kind || DEFAULT_TYPE;
    grade = grade || DEFAULT_GRADE;
    number = String(parseInt(number, 10));
    return { kind: 'action', team: side, number, skill, fund: SKILLS[skill], type: kind, grade,
      combo: combo || '', start: start || '', end: end || '', subzone: sub || '',
      code: build(side, number, skill, kind, grade, combo, start, end, sub) };
  }

  const COMPLEMENT = {
    'S#': ['R', '='], 'S+': ['R', '-'], 'S!': ['R', '!'], 'S-': ['R', '+'], 'S/': ['R', '/'],
    'R=': ['S', '#'], 'R-': ['S', '+'], 'R!': ['S', '!'], 'R+': ['S', '-'], 'R#': ['S', '-'], 'R/': ['S', '/'],
    'A/': ['B', '#'], 'B#': ['A', '/'],
  };

  function complementary(parsed) {
    if (!parsed || parsed.kind !== 'action') return null;
    const found = COMPLEMENT[parsed.skill + parsed.grade];
    if (!found) return null;
    const [skill, grade] = found;
    const side = other(parsed.team);
    return { kind: 'action', team: side, number: '', skill, fund: SKILLS[skill], type: parsed.type, grade,
      combo: '', start: '', end: '', subzone: '', code: `${side}$$${skill}${parsed.type}${grade}`, complementary: true };
  }

  function pointWinner(parsed) {
    if (!parsed || parsed.kind !== 'action') return null;
    const { skill, grade, team: side } = parsed;
    if (grade === '#' && 'SAB'.includes(skill)) return side;
    if (grade === '=' && 'SRAEBDF'.includes(skill)) return other(side);
    if (grade === '/' && skill === 'A') return other(side);
    return null;
  }

  function actionFields(parsed, lineup) {
    const { skill, start, end, subzone: sub } = parsed;
    let position;
    if (skill === 'S') position = 'P1';
    else if (skill === 'A' && start) position = 'P' + (ATTACK_POSITION[start] || start);
    else if (lineup && lineup.includes(parsed.number)) position = `P${lineup.indexOf(parsed.number) + 1}`;
    else position = '';
    const incoming = 'RD'.includes(skill);
    const startXY = start ? zonePoint(start, '', !incoming, skill === 'S' || (skill === 'R' && '156'.includes(start))) : null;
    const endXY = end ? zonePoint(end, sub, incoming, false) : null;
    return { position, start_xy: startXY, end_xy: endXY };
  }

  function describe(parsed, names) {
    if (parsed.kind === 'point') return 'Punto ' + (parsed.team === '*' ? 'alla propria squadra' : 'agli avversari');
    if (parsed.kind === 'setter') return `Palleggiatore in P${parsed.zone}`;
    if (parsed.kind === 'substitution') return `Cambio: esce il ${parsed.out}, entra il ${parsed.in}`;
    if (parsed.kind === 'timeout') return 'Time-out ' + (parsed.team === '*' ? 'dei locali' : 'degli ospiti');
    const who = parsed.number + (names && names[parsed.number] ? ` ${names[parsed.number]}` : '');
    const parts = [(parsed.team === 'a' ? 'Avversari · ' : '') + who, parsed.fund,
      `tipo ${parsed.type}`, `esito ${parsed.grade} (${GRADES[parsed.grade]})`];
    if (parsed.combo) parts.push(`combinazione ${parsed.combo}`);
    if (parsed.start) parts.push(`da zona ${parsed.start}`);
    if (parsed.end) parts.push(`a zona ${parsed.end}${parsed.subzone}`);
    return parts.join(' · ');
  }

  function zoneAt(col, row, facingUp, fx, fy) {
    const grid = [[4, 3, 2], [7, 8, 9], [5, 6, 1]];
    let zone, front, left;
    if (facingUp) { zone = grid[row][col]; front = fy < 0.5; left = fx < 0.5; }
    else { zone = grid[row][2 - col]; front = fy >= 0.5; left = fx >= 0.5; }
    const sub = front ? (left ? 'A' : 'B') : (left ? 'D' : 'C');
    return [String(zone), sub];
  }

  // Rotazione dopo il cambio palla: chi è in zona 2 va in 1, chi è in 1 va in 6, e così via.
  const TURN = [1, 6, 5, 4, 3, 2];
  function rotate(lineup, steps = 1) {
    let l = lineup.slice();
    for (let i = 0; i < ((steps % 6) + 6) % 6; i++) l = [l[1], l[2], l[3], l[4], l[5], l[0]];
    return l;
  }
  function nextSetter(zone, steps = 1) {
    if (!zone) return zone;
    return TURN[(TURN.indexOf(zone) + steps) % 6];
  }
  function setOver(setNo, home, away) {
    const target = setNo === 5 ? 15 : 25;
    return Math.max(home, away) >= target && Math.abs(home - away) >= 2;
  }

  const api = { SKILLS, SKILL_LETTER, TYPES, GRADES, DEFAULT_TYPE, DEFAULT_GRADE, COMBO_ZONE, CodeError,
    parse, build, complementary, pointWinner, actionFields, describe, zoneAt, gridIndex, zonePoint,
    rotate, nextSetter, setOver, other, TURN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DV = api;
})(typeof self !== 'undefined' ? self : this);
