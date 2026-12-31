/* Regole dello scouting, come nel programma per PC (scout_panel.py), più lo scambio guidato:
   l'app sa quale tocco aspettarsi (battuta, ricezione, attacco, muro o difesa) e da quale squadra.
   Nessun accesso all'interfaccia: tutto lavora su un oggetto partita, così si può verificare da solo. */
(function (root) {
  'use strict';
  const DV = typeof module !== 'undefined' && module.exports ? require('./codes.js') : root.DV;
  const OWN = '*', OPP = 'a';
  const SK = DV.SKILL_LETTER;          // nome del fondamentale → lettera DataVolley

  class EngineError extends Error {}

  function clockNow(date) {
    const d = date || new Date();
    const s = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    return { clock_s: s, live_ms: s * 1000 + d.getMilliseconds() };
  }

  /* Stagione sportiva del giorno, da agosto a luglio («2026-2027»), come sporting_season del PC. */
  function sportingSeason(day) {
    const d = day ? new Date(String(day).slice(0, 10) + 'T12:00:00') : new Date();
    const y = isNaN(d) ? new Date().getFullYear() : d.getFullYear();
    const start = (isNaN(d) ? new Date() : d).getMonth() >= 7 ? y : y - 1;
    return `${start}-${start + 1}`;
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function cleanPlayers(players) {
    const seen = new Set();
    const out = [];
    for (const p of players || []) {
      const number = String(p.number || '').trim().replace(/^0+(?=\d)/, '');
      if (!/^\d{1,2}$/.test(number) || seen.has(number)) continue;
      seen.add(number);
      out.push({ number, surname: String(p.surname || '').trim(), first_name: String(p.first_name || '').trim(),
        role: String(p.role || '').trim() });
    }
    return out.sort((a, b) => Number(a.number) - Number(b.number));
  }

  const prefix = side => (side === OPP ? 'a' : '');
  const sideOf = a => (a.team === OPP ? OPP : OWN);
  const scouted = (m, side) => side === OWN || !!m.scoutOpp;

  function newMatch(o) {
    const m = {
      id: uid(), name: (o.name || '').trim() || 'Partita', date: o.date || new Date().toISOString().slice(0, 10),
      kind: o.kind === 'allenamento' ? 'allenamento' : 'partita', created: new Date().toISOString(),
      season: String(o.season || '').trim() || sportingSeason(o.date), competition: String(o.competition || '').trim(),
      phase: String(o.phase || '').trim(),
      teams: {
        [OWN]: { name: (o.own && o.own.name) || 'Squadra', players: cleanPlayers(o.own && o.own.players) },
        [OPP]: { name: (o.opp && o.opp.name) || 'Avversari', players: cleanPlayers(o.opp && o.opp.players) },
      },
      scoutOpp: !!o.scoutOpp, ownLeft: true,
      libero: { [OWN]: { no: '', for: [] }, [OPP]: { no: '', for: [] } },
      rallies: [], actions: [], set_results: {}, firstServe: { 1: o.firstServe === OPP ? OPP : OWN },
      seq: { rally: 0, action: 0 },
      settings: { auto_point: true, complementary: true, auto_start: true, directions: true, reception: '3', sub_limit: 8 },
    };
    for (const side of [OWN, OPP]) {
      const lib = m.teams[side].players.find(p => p.role === 'Libero');
      if (lib) m.libero[side].no = lib.number;
    }
    addRally(m, { set_no: 1, home: 0, away: 0, serving: m.firstServe[1], lineup: null, setter: '', setterNo: '',
      oppLineup: null, oppSetter: '', oppSetterNo: '' });
    return m;
  }

  // Le partite della versione 1.0 non hanno questi campi.
  function upgrade(m) {
    if (m.scoutOpp === undefined) m.scoutOpp = false;
    // 1.7: stagione, competizione e fase come sul PC.
    if (!m.season) m.season = sportingSeason(m.date);
    if (m.competition === undefined) m.competition = '';
    if (m.phase === undefined) m.phase = '';
    if (m.ownLeft === undefined) m.ownLeft = true;
    if (!m.libero) m.libero = { [OWN]: { no: '', for: [] }, [OPP]: { no: '', for: [] } };
    m.settings = Object.assign({ auto_point: true, complementary: true, auto_start: true, directions: true, reception: '3', sub_limit: 8 }, m.settings || {});
    return m;
  }

  function addRally(m, r) {
    m.seq.rally += 1;
    const rally = Object.assign({ id: m.seq.rally, live_start: null, live_end: null }, r);
    m.rallies.push(rally);
    return rally;
  }

  const current = m => m.rallies[m.rallies.length - 1];
  const rallyActions = (m, rid) => m.actions.filter(a => a.rally_id === rid);

  // Stato di una squadra nello scambio: formazione (zone 1-6), posizione del palleggiatore, palleggiatore.
  // roles: ruolo in campo di ognuna delle sei ({numero: ruolo}); può essere diverso da quello in rosa
  // (una banda schierata da opposto) e passa a chi entra al suo posto con un cambio.
  const KEYS = { [OWN]: ['lineup', 'setter', 'setterNo', 'roles'], [OPP]: ['oppLineup', 'oppSetter', 'oppSetterNo', 'oppRoles'] };
  function teamState(r, side) {
    const [l, s, n, ro] = KEYS[side];
    return { lineup: r[l] ? r[l].slice() : null, setter: r[s] || '', setterNo: r[n] || '', roles: Object.assign({}, r[ro] || {}) };
  }
  function putTeam(r, side, st) {
    const [l, s, n, ro] = KEYS[side];
    if ('lineup' in st) r[l] = st.lineup ? st.lineup.slice() : null;
    if ('setter' in st) r[s] = st.setter || '';
    if ('setterNo' in st) r[n] = st.setterNo || '';
    if ('roles' in st) {
      const out = {};
      for (const k of (r[l] || [])) if (st.roles && st.roles[k]) out[k] = st.roles[k];
      r[ro] = out;
    }
  }

  function names(m, side) {
    const out = {};
    for (const p of m.teams[side].players) out[p.number] = p.surname;
    return out;
  }
  function roleOf(m, side, number) {
    const p = m.teams[side].players.find(x => x.number === number);
    return p ? p.role : '';
  }
  /* Ruolo con cui gioca in campo nello scambio: quello della formazione, altrimenti quello in rosa. */
  function courtRole(m, side, rally, number) {
    if (number && number === liberoOf(m, side).no) return 'Libero';
    const st = teamState(rally || current(m), side);
    return st.roles[number] || roleOf(m, side, number);
  }
  /* Ruoli in campo coerenti: chi alza è il palleggiatore, un altro palleggiatore in campo gioca da opposto. */
  function fixRoles(m, side, st) {
    if (!st.lineup) { st.roles = {}; return st; }
    const out = {};
    for (const n of st.lineup) {
      let r = (st.roles || {})[n] || roleOf(m, side, n);
      if (r === 'Libero') r = '';
      if (st.setterNo && n !== st.setterNo && r === 'Palleggiatore') r = 'Opposto';
      if (r) out[n] = r;
    }
    if (st.setterNo && st.lineup.includes(st.setterNo)) out[st.setterNo] = 'Palleggiatore';
    st.roles = out;
    return st;
  }
  function liberoOf(m, side) {
    const l = (m.libero || {})[side] || {};
    return { no: l.no || '', for: (l.for || []).slice() };
  }

  function setsWon(m) {
    let own = 0, opp = 0;
    for (const r of Object.values(m.set_results)) {
      if (r.home > r.away) own += 1; else if (r.away > r.home) opp += 1;
    }
    return { own, opp };
  }

  // Chi batte nello scambio: dalla battuta registrata, altrimenti dal valore dello scambio.
  function serving(m, rally) {
    rally = rally || current(m);
    const serve = rallyActions(m, rally.id).find(a => a.fund === 'Battuta');
    if (serve) return sideOf(serve);
    return rally.serving || OWN;
  }

  /* Formazione come appare in campo: il libero sostituisce in seconda linea la giocatrice con cui si alterna
     (di solito la centrale), tranne quando è lei a battere. La formazione ufficiale resta nello scambio. */
  function displayLineup(m, rally, side) {
    const st = teamState(rally, side);
    if (!st.lineup) return null;
    const lib = liberoOf(m, side);
    const out = st.lineup.slice();
    if (!lib.no || out.includes(lib.no)) return out;
    for (const z of [5, 6, 1]) {
      const n = out[z - 1];
      if (!lib.for.includes(n)) continue;
      if (z === 1 && serving(m, rally) === side) continue;
      out[z - 1] = lib.no;
      break;
    }
    return out;
  }

  const serverOf = (m, rally, side) => {
    const st = teamState(rally, side);
    return st.lineup ? st.lineup[0] : '';
  };

  function stamp(m, action, rally) {
    const t = clockNow();
    action.clock_s = t.clock_s;
    action.live_ms = t.live_ms;
    if (rally.live_start == null) rally.live_start = t.live_ms;
    rally.live_end = t.live_ms;
  }

  function addAction(m, rally, values) {
    m.seq.action += 1;
    const a = Object.assign({ id: m.seq.action, rally_id: rally.id, number: '', name: '', fund: '', grade: '',
      original: values.grade || '', position: '', setter: '', team: '', code: '', start_xy: null, end_xy: null,
      clock_s: null, live_ms: null, note: '', typed: '', base: '', zStart: '', zEnd: '', zSub: '' }, values);
    m.actions.push(a);
    return a;
  }

  function lineupFor(m, rally, side) {
    return scouted(m, side) ? displayLineup(m, rally, side) : null;
  }

  function valuesOf(m, parsed, rally) {
    const own = parsed.team === OWN;
    rally = rally || current(m);
    const nm = names(m, parsed.team);
    if (own && !(parsed.number in nm)) {
      throw new EngineError(`Il numero ${parsed.number} non è nella rosa della squadra scoutizzata. Aggiungila con Menu → Aggiungi giocatrice.`);
    }
    const st = teamState(rally, parsed.team);
    return Object.assign({ number: parsed.number, name: nm[parsed.number] || '', fund: parsed.fund, grade: parsed.grade,
      setter: st.setter || '', team: own ? '' : OPP, code: parsed.code, zStart: parsed.start, zEnd: parsed.end,
      zSub: parsed.subzone }, DV.actionFields(parsed, lineupFor(m, rally, parsed.team)));
  }

  /* Un codice di azione: restituisce {action, filled}. typed è il testo da cui nasce, base lo stesso senza
     zone (per le azioni dai tasti), così le zone toccate sul campo si possono rifare. */
  function applyAction(m, parsed, typed, base) {
    const rally = current(m);
    const values = valuesOf(m, parsed, rally);
    values.typed = typed;
    values.base = base || '';
    // Un complementare creato in automatico e ancora senza giocatrice diventa questo codice.
    const pending = rallyActions(m, rally.id).find(a => a.team === values.team && a.fund === values.fund && a.number === '');
    if (pending) {
      Object.assign(pending, values, { original: pending.original });
      stamp(m, pending, rally);
      return { action: pending, filled: true };
    }
    const action = addAction(m, rally, values);
    stamp(m, action, rally);
    if (m.settings.complementary) {
      const extra = DV.complementary(parsed);
      if (extra && extra.team !== OWN &&
          !rallyActions(m, rally.id).some(a => a.team === OPP && a.fund === extra.fund)) {
        addAction(m, rally, { number: '', name: '', fund: extra.fund, grade: extra.grade, team: OPP, code: extra.code });
      }
    }
    return { action, filled: false };
  }

  function generic(m, parsed) {
    const rally = current(m);
    const side = parsed.team;
    let values;
    if (parsed.kind === 'substitution') {
      if (side === OWN) {
        const nm = names(m, OWN);
        if (!(parsed.in in nm)) throw new EngineError(`Il numero ${parsed.in} non è nella rosa della squadra scoutizzata.`);
      }
      const st = teamState(rally, side);
      if (st.lineup && st.lineup.includes(parsed.out)) {
        if (st.lineup.includes(parsed.in)) throw new EngineError(`Il numero ${parsed.in} è già in campo.`);
        // Chi entra gioca nel ruolo di chi esce (una banda che entra per l'opposto fa l'opposto).
        const inherited = st.roles[parsed.out] || roleOf(m, side, parsed.out);
        delete st.roles[parsed.out];
        if (inherited && inherited !== 'Libero') st.roles[parsed.in] = inherited;
        st.lineup[st.lineup.indexOf(parsed.out)] = parsed.in;
        // Chi alza dopo il cambio: se entra un palleggiatore alza lui (doppio cambio); se esce il palleggiatore,
        // alza l'altro palleggiatore in campo oppure chi entra al suo posto.
        if (roleOf(m, side, parsed.in) === 'Palleggiatore') st.setterNo = parsed.in;
        else if (st.setterNo === parsed.out) {
          const other = st.lineup.find(n => n !== parsed.in && roleOf(m, side, n) === 'Palleggiatore');
          st.setterNo = other || parsed.in;
        }
        if (st.setterNo) st.setter = `P${st.lineup.indexOf(st.setterNo) + 1}`;
        fixRoles(m, side, st);
        putTeam(rally, side, st);
      }
      const lib = (m.libero || {})[side];
      if (lib && lib.for) lib.for = lib.for.map(n => (n === parsed.out ? parsed.in : n));
      values = { number: parsed.in, name: names(m, side)[parsed.in] || '', fund: 'Cambio', grade: '', team: prefix(side),
        code: parsed.code };
    } else {
      values = { number: '', name: '', fund: 'Time out', grade: '', team: prefix(side), code: parsed.code };
    }
    const action = addAction(m, rally, values);
    stamp(m, action, rally);
    return action;
  }

  /* Uno o più codici separati da spazi, come nella riga dei codici del PC. opts.bases: per ogni codice il testo
     senza zone (azioni dai tasti). Restituisce {action: ultima azione, actions, ended}. */
  function submit(m, text, opts) {
    opts = opts || {};
    const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return null;
    const parts = tokens.map(t => DV.parse(t));
    let winner = null, last = null;
    const created = [];
    let ended = null;
    parts.forEach((parsed, i) => {
      const typed = tokens[i];
      const base = opts.bases ? opts.bases[i] : '';
      if (parsed.kind === 'point') { ended = point(m, parsed.team) || ended; winner = false; return; }
      if (parsed.kind === 'setter') {
        const r = current(m);
        const st = teamState(r, parsed.team);
        st.setter = `P${parsed.zone}`;
        if (st.lineup && st.setterNo && st.lineup.indexOf(st.setterNo) + 1 !== Number(parsed.zone)) st.setterNo = '';
        putTeam(r, parsed.team, st);
        return;
      }
      if (parsed.kind === 'substitution' || parsed.kind === 'timeout') { created.push(generic(m, parsed)); return; }
      const res = applyAction(m, parsed, typed, base);
      last = res.action;
      created.push(res.action);
      if (res.filled) return;
      if (winner !== false && m.settings.auto_point) winner = DV.pointWinner(parsed) || winner;
    });
    if (winner) ended = point(m, winner);
    return { action: last, actions: created, ended };
  }

  /* Azione dai tasti: giocatrice, fondamentale, tipo, esito e zone facoltative. */
  function commit(m, o) {
    const base = prefix(o.team) + o.number + o.skill + (o.type || 'H') + o.grade;
    return submit(m, base + zoneText(o.start, o.end, o.sub), { bases: [base] });
  }

  function zoneText(start, end, sub) {
    if (!start) return '';
    return start + (end ? end + (sub || '') : '');
  }

  /* Battuta e ricezione insieme, come in Volleyball Scout: il voto della battuta si ricava da quello della
     ricezione (ricezione = → battuta #, ricezione − → battuta +, ...). */
  function serveAndReception(m, srv, rec) {
    const rBase = prefix(rec.team) + rec.number + 'R' + (rec.type || 'H') + rec.grade;
    const derived = DV.complementary(DV.parse(rBase)).grade;
    const sBase = prefix(srv.team) + srv.number + 'S' + (srv.type || 'H') + derived;
    const sText = sBase + zoneText(srv.start, srv.end, srv.sub);
    return submit(m, `${sText} ${rBase}`, { bases: [sBase, rBase] });
  }

  /* Battuta sbagliata di una squadra non rilevata (o di cui non si conosce chi batte): punto agli avversari. */
  function serveError(m, side) {
    const rally = current(m);
    const a = addAction(m, rally, { number: '', name: '', fund: 'Battuta', grade: '=', team: prefix(side), code: `${side}$$SH=` });
    stamp(m, a, rally);
    return { action: a, actions: [a], ended: point(m, DV.other(side)) };
  }

  function startSet(m, setNo) {
    const prev = m.rallies.find(r => r.set_no === setNo);
    const serve = DV.other(m.firstServe[setNo] || OWN);
    m.firstServe[setNo + 1] = serve;
    m.ownLeft = !m.ownLeft;                    // a ogni set le squadre cambiano campo
    const r = { set_no: setNo + 1, home: 0, away: 0, serving: serve };
    for (const side of [OWN, OPP]) {
      const st = prev ? teamState(prev, side) : { lineup: null, setter: '', setterNo: '' };
      putTeam(r, side, st);
    }
    return addRally(m, r);
  }

  /* Punto a una squadra: nuovo scambio con il punteggio aggiornato; cambio palla e rotazione; fine set. */
  function point(m, side) {
    const rally = current(m);
    const setNo = rally.set_no;
    const home = rally.home + (side === OWN ? 1 : 0);
    const away = rally.away + (side === OPP ? 1 : 0);
    if (!rallyActions(m, rally.id).length) {
      const t = clockNow();
      if (rally.live_start == null) rally.live_start = t.live_ms;
      rally.live_end = t.live_ms;
    }
    if (DV.setOver(setNo, home, away)) {
      m.set_results[setNo] = { home, away };
      startSet(m, setNo);
      return { setEnded: setNo, home, away };
    }
    const next = { set_no: setNo, home, away, serving: side };
    const served = serving(m, rally);
    for (const t of [OWN, OPP]) {
      const st = teamState(rally, t);
      if (t === side && served !== side) {     // cambio palla: chi conquista il servizio ruota
        if (st.lineup) st.lineup = DV.rotate(st.lineup);
        if (st.lineup && st.setterNo && st.lineup.includes(st.setterNo)) st.setter = `P${st.lineup.indexOf(st.setterNo) + 1}`;
        else if (st.setter) st.setter = `P${DV.nextSetter(Number(st.setter.slice(1)))}`;
      }
      putTeam(next, t, st);
    }
    addRally(m, next);
    // Al tie-break si cambia campo quando una squadra arriva a 8.
    if (setNo === 5 && Math.max(home, away) === 8 && Math.max(rally.home, rally.away) === 7) m.ownLeft = !m.ownLeft;
    return null;
  }

  /* Chiusura del set a mano (partite amichevoli, regole diverse): il punteggio attuale diventa il risultato. */
  function endSet(m) {
    const r = current(m);
    if (r.home === r.away) throw new EngineError('Il set non può finire in parità.');
    m.set_results[r.set_no] = { home: r.home, away: r.away };
    startSet(m, r.set_no);
    return { setEnded: r.set_no, home: r.home, away: r.away };
  }

  /* Formazioni dello scambio corrente: per ogni squadra numeri nelle zone 1-6, palleggiatore, libero e con chi
     si alterna; chi batte (se lo scambio non è iniziato); lato del campo. */
  function configure(m, cfg) {
    const rally = current(m);
    for (const side of [OWN, OPP]) {
      const t = cfg.teams && cfg.teams[side];
      if (!t) continue;
      const clean = t.lineup && t.lineup.every(Boolean) ? t.lineup.map(String) : null;
      if (t.lineup && t.lineup.some(Boolean) && !clean) throw new EngineError('Completa tutte e sei le posizioni, oppure lasciale tutte vuote.');
      if (clean && new Set(clean).size !== 6) throw new EngineError('Ogni giocatrice può stare in una sola posizione.');
      const libero = t.libero ? String(t.libero) : '';
      if (clean && libero && clean.includes(libero)) throw new EngineError('Il libero non può essere tra le sei in campo.');
      const roles = {};
      if (clean && t.roles) for (const n of clean) if (t.roles[n]) roles[n] = String(t.roles[n]);
      let setterNo = clean && clean.includes(String(t.setterNo || '')) ? String(t.setterNo) : '';
      if (!setterNo && clean) setterNo = clean.find(n => roles[n] === 'Palleggiatore') || '';
      const st = teamState(rally, side);
      st.lineup = clean;
      st.setterNo = setterNo;
      st.roles = t.roles ? roles : (st.roles || {});
      fixRoles(m, side, st);
      if (setterNo) st.setter = `P${clean.indexOf(setterNo) + 1}`;
      else if (t.setter) st.setter = t.setter;
      putTeam(rally, side, st);
      m.libero[side] = { no: libero, for: (t.liberoFor || []).map(String).filter(n => clean && clean.includes(n)) };
    }
    if (cfg.serve && !rallyActions(m, rally.id).length) {
      rally.serving = cfg.serve;
      if (rally.home === 0 && rally.away === 0) m.firstServe[rally.set_no] = cfg.serve;
    }
    if (cfg.ownLeft !== undefined) m.ownLeft = !!cfg.ownLeft;
  }

  // Compatibilità con la 1.0: formazione della propria squadra.
  function setFormation(m, lineup, setterNo, serve) {
    configure(m, { serve, teams: { [OWN]: { lineup, setterNo, libero: liberoOf(m, OWN).no, liberoFor: liberoOf(m, OWN).for } } });
  }

  function rotateTeam(m, side, steps) {
    const rally = current(m);
    const st = teamState(rally, side);
    const k = ((steps % 6) + 6) % 6;
    if (st.lineup) st.lineup = DV.rotate(st.lineup, k);
    if (st.lineup && st.setterNo && st.lineup.includes(st.setterNo)) st.setter = `P${st.lineup.indexOf(st.setterNo) + 1}`;
    else if (st.setter) st.setter = `P${DV.nextSetter(Number(st.setter.slice(1)), k)}`;
    putTeam(rally, side, st);
  }
  const rotateOwn = (m, steps) => rotateTeam(m, OWN, steps);

  /* ------------------------------------------------------------- scambio guidato */
  /* Che cosa ci si aspetta adesso: step (serve, reception, attack, defense), squadra, fondamentali possibili. */
  function expect(m) {
    const r = current(m);
    const serve = serving(m, r);
    const acts = rallyActions(m, r.id).filter(a => SK[a.fund]);
    const last = acts[acts.length - 1];
    if (!last) {
      if (scouted(m, serve)) return { step: 'serve', team: serve, skills: ['S'], server: serverOf(m, r, serve) };
      return { step: 'reception', team: DV.other(serve), skills: ['R'], serveError: serve };
    }
    const s = SK[last.fund], t = sideOf(last), o = DV.other(t);
    if (s === 'S') {
      if (scouted(m, o)) return { step: 'reception', team: o, skills: ['R'] };
      return { step: 'defense', team: t, skills: ['B', 'D'] };
    }
    if (s === 'R' || s === 'D' || s === 'F' || s === 'E') {
      if (scouted(m, t)) return { step: 'attack', team: t, skills: s === 'E' ? ['A'] : ['A', 'E'] };
      return { step: 'defense', team: o, skills: ['B', 'D'] };
    }
    if (s === 'A') {
      if (scouted(m, o)) return { step: 'defense', team: o, skills: ['B', 'D'] };
      return { step: 'defense', team: t, skills: ['B', 'D'] };
    }
    return { step: 'defense', team: t, skills: ['D', 'A'] };          // dopo un tocco a muro
  }

  /* Fondamentale proposto quando si tocca una giocatrice: dipende dal momento dello scambio e dalla zona. */
  function autoSkill(m, exp, side, number) {
    const r = current(m);
    const lineup = displayLineup(m, r, side) || [];
    const zone = lineup.indexOf(number) + 1;
    const front = zone >= 2 && zone <= 4;
    if (exp.step === 'serve') return side === exp.team ? 'S' : 'R';
    if (exp.step === 'reception') return side === exp.team ? 'R' : 'S';
    if (exp.step === 'attack') {
      if (side === exp.team) return courtRole(m, side, r, number) === 'Palleggiatore' && exp.skills.includes('E') ? 'E' : 'A';
      return front ? 'B' : 'D';
    }
    if (side === exp.team) return front && exp.skills.includes('B') ? 'B' : 'D';
    return 'A';
  }

  /* Zone toccate sul campo dopo un'azione. Con le azioni dai tasti le zone si possono rifare; per quelle
     scritte a codice si aggiungono in coda come sul PC (prima la partenza, poi l'arrivo con la sottozona). */
  function setZones(m, aid, start, end, sub) {
    const a = m.actions.find(x => x.id === aid);
    if (!a) throw new EngineError('Azione non trovata.');
    let typed;
    if (a.base) typed = a.base + zoneText(start, end, sub);
    else if (!a.zStart && !a.zEnd) typed = a.typed + zoneText(start, end, sub);
    else throw new EngineError('Le zone di questo codice si correggono scrivendo il codice.');
    const parsed = DV.parse(typed);
    const rally = m.rallies.find(r => r.id === a.rally_id);
    Object.assign(a, { code: parsed.code, typed, zStart: parsed.start, zEnd: parsed.end, zSub: parsed.subzone },
      DV.actionFields(parsed, lineupFor(m, rally, parsed.team)));
    return a;
  }

  function tapZone(m, aid, zone, sub) {
    const a = m.actions.find(x => x.id === aid);
    if (!a || !(a.typed || a.base)) throw new EngineError('Questa azione non accetta zone.');
    if (a.zStart && a.zEnd) throw new EngineError('Zone già inserite per questa azione.');
    if (!a.zStart) {
      const parsed = DV.parse(a.typed);
      // Attacco con combinazione: la combinazione dice da dove parte, il tocco è l'arrivo.
      if (parsed.skill === 'A' && parsed.combo && parsed.start) return setZonesRaw(m, a, a.typed + zone + sub);
      return a.base ? setZones(m, aid, zone, '', '') : setZonesRaw(m, a, a.typed + zone);
    }
    return a.base ? setZones(m, aid, a.zStart, zone, sub) : setZonesRaw(m, a, a.typed + zone + sub);
  }

  function setZonesRaw(m, a, typed) {
    const parsed = DV.parse(typed);
    const rally = m.rallies.find(r => r.id === a.rally_id);
    Object.assign(a, { code: parsed.code, typed, zStart: parsed.start, zEnd: parsed.end, zSub: parsed.subzone },
      DV.actionFields(parsed, lineupFor(m, rally, parsed.team)));
    return a;
  }

  // Compatibilità con la 1.0.
  function addZone(m, aid, zone, sub) { return tapZone(m, aid, zone, sub); }

  /* Correzione di un codice già registrato: come Correggi sul PC, senza toccare il punteggio. */
  function updateAction(m, aid, text, note) {
    const a = m.actions.find(x => x.id === aid);
    if (!a) throw new EngineError('Azione non trovata.');
    if (note !== undefined) a.note = String(note || '');
    if (text === undefined || text.trim() === '' || ['Cambio', 'Time out'].includes(a.fund)) return a;
    const parsed = DV.parse(text.trim());
    if (parsed.kind !== 'action') throw new EngineError('Qui si può scrivere solo il codice di un’azione.');
    const rally = m.rallies.find(r => r.id === a.rally_id);
    const values = valuesOf(m, parsed, rally);
    Object.assign(a, values, { typed: text.trim(), base: '' });
    return a;
  }

  function addPlayer(m, side, p) {
    const list = cleanPlayers([p]);
    if (!list.length) throw new EngineError('Numero di maglia non valido: da 0 a 99.');
    if (m.teams[side].players.some(x => x.number === list[0].number)) throw new EngineError(`Il numero ${list[0].number} è già nella rosa.`);
    m.teams[side].players = cleanPlayers(m.teams[side].players.concat(list));
    return list[0];
  }

  function deleteAction(m, aid) {
    m.actions = m.actions.filter(a => a.id !== aid);
  }

  function correctScore(m, setNo, home, away) {
    const rally = current(m);
    if (!(setNo >= 1 && home >= 0 && away >= 0)) throw new EngineError('Controlla il set e il punteggio.');
    rally.set_no = setNo; rally.home = home; rally.away = away;
    for (const k of Object.keys(m.set_results)) if (Number(k) >= setNo) delete m.set_results[k];
  }

  function adjustScore(m, side, delta) {
    const r = current(m);
    const key = side === OWN ? 'home' : 'away';
    r[key] = Math.max(0, r[key] + delta);
  }

  function timeouts(m, setNo, side) {
    const ids = new Set(m.rallies.filter(r => r.set_no === setNo).map(r => r.id));
    return m.actions.filter(a => a.fund === 'Time out' && ids.has(a.rally_id) && sideOf(a) === side).length;
  }

  function summary(m) {
    const r = current(m);
    const s = setsWon(m);
    const partials = Object.keys(m.set_results).map(Number).sort((a, b) => a - b)
      .map(n => `${m.set_results[n].home}-${m.set_results[n].away}`).join(' ');
    return { set: r.set_no, home: r.home, away: r.away, sets_own: s.own, sets_opp: s.opp,
      actions: m.actions.filter(a => a.number && a.team === '').length, partials,
      over: s.own >= 3 || s.opp >= 3, started: m.actions.length > 0 || m.rallies.length > 1,
      season: m.season || '', competition: m.competition || '', phase: m.phase || '',
      problems: scoreProblems(m).length, v: 2 };
  }

  /* ------------------------------------------------------------- controlli (come la 6.1 per PC) */
  const SUB_LIMIT = 8;     // regola FIVB: 8 cambi per set (si cambia nelle Impostazioni dello scouting)

  function parseCode(code) {
    try { return DV.parse(code); } catch (e) { return null; }
  }

  /* Cambi di una squadra nel set dello scambio in corso, in ordine, e formazione di inizio set. */
  function setSubstitutions(m, side) {
    const rally = current(m);
    const setRallies = m.rallies.filter(r => r.set_no === rally.set_no);
    const ids = new Set(setRallies.map(r => r.id));
    const first = setRallies[0];
    const history = [], inFirst = [];
    for (const a of m.actions) {
      if (a.fund !== 'Cambio' || !ids.has(a.rally_id) || sideOf(a) !== side) continue;
      const p = parseCode(a.code);
      if (!p || p.kind !== 'substitution') continue;
      history.push([p.out, p.in]);
      if (first && a.rally_id === first.id) inFirst.push([p.out, p.in]);
    }
    let starters = first ? teamState(first, side).lineup : null;
    if (starters && starters.every(Boolean)) {
      starters = starters.slice();
      // La formazione del primo scambio contiene già i cambi fatti lì: si torna a quella di partenza.
      for (const [o, i] of inFirst.slice().reverse()) if (starters.includes(i)) starters[starters.indexOf(i)] = o;
    } else starters = null;
    return { history, starters };
  }

  /* Controlli di un cambio secondo il regolamento, come substitution_problems del PC. */
  function substitutionProblems(m, side, out, enter) {
    out = String(Number(out)); enter = String(Number(enter));
    const limit = Math.max(1, Number((m.settings || {}).sub_limit) || SUB_LIMIT);
    const { history, starters } = setSubstitutions(m, side);
    const lineup = teamState(current(m), side).lineup;
    const lib = liberoOf(m, side).no;
    const liberos = new Set(m.teams[side].players.filter(p => p.role === 'Libero').map(p => p.number).concat(lib ? [lib] : []));
    const problems = [];
    if (history.length >= limit) problems.push(`sarebbe il ${history.length + 1}° cambio del set: il limite è ${limit}`);
    if (liberos.has(enter) || liberos.has(out)) problems.push('il libero non entra né esce con un cambio regolare');
    if (lineup && !lineup.includes(out)) problems.push(`la n. ${out} non è in campo`);
    if (starters) {
      const st = new Set(starters);
      const cameFor = {}, back = new Set();
      for (const [o, i] of history) { if (st.has(i)) back.add(i); else cameFor[i] = o; }
      if (out in cameFor && enter !== cameFor[out]) problems.push(`la n. ${out} può uscire solo per far rientrare la n. ${cameFor[out]}`);
      if (st.has(enter)) {
        const sub = Object.keys(cameFor).find(i => cameFor[i] === enter);
        if (back.has(enter)) problems.push(`la n. ${enter} è già rientrata in questo set`);
        else if (sub === undefined) problems.push(`la n. ${enter} è titolare e non è mai uscita`);
        else if (sub !== out) problems.push(`la n. ${enter} può rientrare solo al posto della n. ${sub}`);
      } else {
        if (enter in cameFor) problems.push(`la n. ${enter} è già entrata in questo set e non può rientrare`);
        if (back.has(out)) problems.push(`la n. ${out} è già uscita e rientrata: non può più essere sostituita`);
      }
    }
    return { problems, done: history.length, limit };
  }

  /* Scambi in cui il punteggio non torna, come check_score del PC: salti di punteggio o punto dato alla
     squadra sbagliata rispetto al codice che chiude lo scambio. [{rally_id, text}] */
  function scoreProblems(m) {
    const out = [];
    // Partite arrivate dal PC (scout Excel o DataVolley): come sul PC si controllano solo gli scambi scritti a mano.
    if (m.from_pc) return out;
    const rs = m.rallies;
    for (let i = 0; i + 1 < rs.length; i++) {
      const r = rs[i], n = rs[i + 1];
      if (r.set_no !== n.set_no) continue;
      const dh = n.home - r.home, da = n.away - r.away;
      const label = `set ${r.set_no}, ${r.home}–${r.away}`;
      if (!((dh === 1 && da === 0) || (dh === 0 && da === 1))) { out.push({ rally_id: r.id, text: `${label}: il punteggio passa a ${n.home}–${n.away}` }); continue; }
      const got = dh ? OWN : OPP;
      let want = null;
      for (const a of rallyActions(m, r.id)) { const w = DV.pointWinner(parseCode(a.code)); if (w) want = w; }
      if (want && want !== got) out.push({ rally_id: r.id, text: `${label}: il codice dà il punto a ${want === OWN ? 'noi' : 'loro'}, il punteggio a ${got === OWN ? 'noi' : 'loro'}` });
    }
    return out;
  }

  /* Attaccante suggerita (come i codici suggeriti della 6.1): tra chi è in campo, quella che ha attaccato più
     spesso nella stessa rotazione, per primo attacco dopo ricezione o in contrattacco. */
  function suggestAttacker(m, side) {
    const r = current(m);
    const court = displayLineup(m, r, side);
    if (!court) return '';
    const rot = teamState(r, side).setter;
    const afterReception = serving(m, r) !== side && !rallyActions(m, r.id).some(a => sideOf(a) === side && a.fund === 'Attacco');
    const counts = {};
    for (const x of m.rallies) {
      if (x.id === r.id || teamState(x, side).setter !== rot) continue;
      const acts = rallyActions(m, x.id).filter(a => sideOf(a) === side && a.fund === 'Attacco' && a.number);
      const pick = afterReception ? (serving(m, x) !== side ? acts.slice(0, 1) : []) : acts.slice(serving(m, x) !== side ? 1 : 0);
      for (const a of pick) if (court.includes(a.number)) counts[a.number] = (counts[a.number] || 0) + 1;
    }
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    return best && counts[best] >= 2 ? best : '';
  }

  /* ------------------------------------------------------------- tabellino, andamento, fasi (come il PC) */
  /* Fase di ogni attacco, come attack_phases del PC: R+ / R- dopo una ricezione buona (# +) o scarsa,
     D dopo una difesa, un muro o una free ball e ogni contrattacco. */
  function attackPhases(m, side) {
    const out = new Map();
    for (const r of m.rallies) {
      let phase = null;
      for (const a of rallyActions(m, r.id)) {
        if (sideOf(a) !== side) continue;
        if (a.fund === 'Ricezione') phase = a.grade === '#' || a.grade === '+' ? 'R+' : 'R-';
        else if (a.fund === 'Difesa' || a.fund === 'Muro' || a.fund === 'Free ball') phase = 'D';
        else if (a.fund === 'Attacco') { out.set(a.id, phase || 'D'); phase = 'D'; }
      }
    }
    return out;
  }

  const pc100 = (n, d) => (d ? Math.round(100 * n / d) : null);
  const effSR = (c) => (c.tot ? Math.round(100 * (c['#'] + c['+'] - c['=']) / c.tot) : null);
  const effA = (c) => (c.tot ? Math.round(100 * (c['#'] - c['='] - c['/']) / c.tot) : null);

  /* Tabellino del PC (box_values): punti, battuta, ricezione, attacco, difesa e muro per giocatrice. */
  function boxScore(m, side, setNo) {
    const st = playerStats(m, side, setNo);
    const line = p => {
      const pt = p.S['#'] + p.A['#'] + p.B['#'];
      const err = p.S['='] + p.R['='] + p.A['='] + p.A['/'] + p.B['='] + p.D['='] + p.E['='] + p.F['='];
      return { number: p.number, name: p.name, pt, err, pe: pt - err,
        S: [p.S.tot, p.S['='], p.S['#'], effSR(p.S)],
        R: [p.R.tot, p.R['='], pc100(p.R['#'], p.R.tot), pc100(p.R['#'] + p.R['+'], p.R.tot), effSR(p.R)],
        A: [p.A.tot, p.A['='], p.A['/'], p.A['#'], pc100(p.A['#'], p.A.tot), effA(p.A)],
        D: [p.D.tot, p.D['='], pc100(p.D['#'] + p.D['+'], p.D.tot)],
        B: [p.B['='], p.B['#']] };
    };
    return { rows: st.rows.map(line), team: line(st.team) };
  }

  /* Attacchi per fase, come il riquadro «Attacchi» del Tabellino: [{key, label, tot, err, blocked, pt, kill, eff}] */
  function phaseTable(m, side, setNo) {
    const phases = attackPhases(m, side);
    const sets = new Map(m.rallies.map(r => [r.id, r.set_no]));
    const by = { R: [], 'R+': [], 'R-': [], D: [] };
    for (const a of m.actions) {
      if (!phases.has(a.id) || !a.number) continue;
      if (setNo && sets.get(a.rally_id) !== setNo) continue;
      const p = phases.get(a.id);
      by[p].push(a);
      if (p !== 'D') by.R.push(a);
    }
    return [['R', 'Dopo ricezione'], ['R+', 'Dopo ricezione (# +)'], ['R-', 'Dopo ricezione (= / - !)'], ['D', 'Dopo difesa']].map(([key, label]) => {
      const items = by[key];
      const c = counter();
      for (const a of items) { c.tot += 1; if (a.grade in c) c[a.grade] += 1; }
      return { key, label, tot: c.tot, err: c['='], blocked: c['/'], pt: c['#'], kill: pc100(c['#'], c.tot), eff: effA(c) };
    });
  }

  /* Andamento del punteggio set per set: per ogni set i vantaggi (noi − loro) scambio dopo scambio. */
  function scoreTrend(m) {
    const sets = {};
    for (const r of m.rallies) (sets[r.set_no] = sets[r.set_no] || [[0, 0]]);
    for (const r of m.rallies) {
      const s = sets[r.set_no];
      const last = s[s.length - 1];
      if (r.home !== last[0] || r.away !== last[1]) s.push([r.home, r.away]);
    }
    for (const [n, res] of Object.entries(m.set_results)) {
      const s = sets[n] || (sets[n] = [[0, 0]]);
      const last = s[s.length - 1];
      if (res.home !== last[0] || res.away !== last[1]) s.push([res.home, res.away]);
    }
    return Object.keys(sets).map(Number).sort((a, b) => a - b).map(n => ({ set: n, points: sets[n], result: m.set_results[n] || null }))
      .filter(x => x.points.length > 1);
  }

  /* ------------------------------------------------------------- statistiche durante la partita */
  // Squadra che ha vinto ogni scambio (dal punteggio dello scambio dopo, o dal risultato del set).
  function rallyWinners(m) {
    const res = new Map();
    const rs = m.rallies;
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i], n = rs[i + 1];
      let h, a;
      if (n && n.set_no === r.set_no) { h = n.home; a = n.away; }
      else if (m.set_results[r.set_no]) { h = m.set_results[r.set_no].home; a = m.set_results[r.set_no].away; }
      else continue;
      if (h > r.home) res.set(r.id, OWN); else if (a > r.away) res.set(r.id, OPP);
    }
    return res;
  }

  function setInfo(m, setNo) {
    const rs = m.rallies.filter(r => r.set_no === setNo);
    const res = m.set_results[setNo];
    const ids = new Set(rs.map(r => r.id));
    const acts = m.actions.filter(a => ids.has(a.rally_id) && a.number);
    const starts = rs.map(r => r.live_start).filter(v => v != null);
    const ends = rs.map(r => r.live_end).filter(v => v != null);
    let minutes = null;
    if (starts.length && ends.length) minutes = Math.round(((Math.max(...ends) - Math.min(...starts) + 864e5) % 864e5) / 60000);
    return { set: setNo, home: res ? res.home : null, away: res ? res.away : null, actions: acts.length, minutes };
  }

  function counter() { return { tot: 0, '#': 0, '+': 0, '!': 0, '-': 0, '/': 0, '=': 0 }; }

  function playerStats(m, side, setNo) {
    const rallies = new Map(m.rallies.map(r => [r.id, r]));
    const by = new Map();
    const team = { number: '', name: 'Squadra', S: counter(), R: counter(), A: counter(), B: counter(), D: counter(), E: counter(), F: counter() };
    for (const a of m.actions) {
      const k = SK[a.fund];
      if (!k || !a.number || sideOf(a) !== side) continue;
      if (setNo && rallies.get(a.rally_id).set_no !== setNo) continue;
      if (!by.has(a.number)) by.set(a.number, { number: a.number, name: names(m, side)[a.number] || a.name || '', S: counter(), R: counter(), A: counter(), B: counter(), D: counter(), E: counter(), F: counter() });
      for (const row of [by.get(a.number), team]) { row[k].tot += 1; if (a.grade in row[k]) row[k][a.grade] += 1; }
    }
    const rows = [...by.values()].sort((x, y) => Number(x.number) - Number(y.number));
    const pct = (n, d) => (d ? Math.round(100 * n / d) : null);
    const finish = p => Object.assign(p, {
      points: p.S['#'] + p.A['#'] + p.B['#'],
      recPos: pct(p.R['#'] + p.R['+'], p.R.tot), recPerf: pct(p.R['#'], p.R.tot),
      attEff: p.A.tot ? Math.round(100 * (p.A['#'] - p.A['='] - p.A['/']) / p.A.tot) : null,
      attKill: pct(p.A['#'], p.A.tot),
    });
    return { rows: rows.map(finish), team: finish(team) };
  }

  /* Cambio palla (side-out) e break point per rotazione: posizione del palleggiatore all'inizio dello scambio. */
  function rotationStats(m, side, setNo) {
    const win = rallyWinners(m);
    const rows = {};
    for (const r of m.rallies) {
      if (setNo && r.set_no !== setNo) continue;
      const w = win.get(r.id);
      if (!w) continue;
      const p = teamState(r, side).setter || '–';
      const row = rows[p] || (rows[p] = { p, so: 0, soWon: 0, bp: 0, bpWon: 0 });
      if (serving(m, r) === side) { row.bp += 1; if (w === side) row.bpWon += 1; }
      else { row.so += 1; if (w === side) row.soWon += 1; }
    }
    return ['P1', 'P6', 'P5', 'P4', 'P3', 'P2', '–'].filter(p => rows[p]).map(p => rows[p]);
  }

  /* Direzioni per l'analisi prima della battuta (come in Click&Scout): battute precedenti di chi batte e attacchi
     dopo la ricezione della squadra in ricezione nella stessa rotazione. */
  function serveHistory(m, side, number) {
    return m.actions.filter(a => a.fund === 'Battuta' && sideOf(a) === side && a.number === number && a.start_xy && a.end_xy);
  }

  function receptionAttacks(m, side, setter) {
    const out = [];
    for (const r of m.rallies) {
      if (serving(m, r) === side || teamState(r, side).setter !== setter) continue;
      const first = rallyActions(m, r.id).find(a => a.fund === 'Attacco' && sideOf(a) === side);
      if (first && first.end_xy) out.push(first);
    }
    return out;
  }

  /* File .rvpartita (formato di match_share.export_match del PC): Backup → Importa partita dall'altro computer. */
  function exportMatch(m) {
    const mid = 1;
    const video = { id: 1, match_id: mid, position: 0, path: `${safeName(m.name)}.mp4` };
    const ownPlayers = m.teams[OWN].players;
    const teams = [OWN, OPP].map(side => ({ match_id: mid, side, name: m.teams[side].name }));
    const teamPlayers = [];
    for (const side of [OWN, OPP]) {
      for (const p of m.teams[side].players) {
        teamPlayers.push({ match_id: mid, side, number: p.number, surname: p.surname, first_name: p.first_name, role: p.role });
      }
    }
    const rallies = m.rallies.map((r, i) => ({ id: r.id, match_id: mid, set_no: r.set_no, home: r.home, away: r.away,
      start_video: null, start_ms: null, end_video: null, end_ms: null, sort_order: i + 1, manual_no: i + 1,
      live_start: r.live_start, live_end: r.live_end, lineup: r.lineup ? r.lineup.join(',') : null }));
    const order = new Map(m.rallies.map((r, i) => [r.id, i]));
    const actions = m.actions.slice().sort((a, b) => order.get(a.rally_id) - order.get(b.rally_id) || a.id - b.id)
      .map(a => ({ id: a.id, rally_id: a.rally_id, source_id: '', number: a.number, name: a.name, fund: a.fund,
        grade: a.grade, original: a.original, position: a.position, setter: a.setter, video_id: null, time_ms: null,
        clock_s: a.clock_s, start_xy: a.start_xy, mid_xy: null, end_xy: a.end_xy, team: a.team, code: a.code,
        note: a.note || '', live_ms: a.live_ms }));
    const setResults = Object.entries(m.set_results).map(([n, r]) => ({ match_id: mid, set_no: Number(n), home: r.home,
      away: r.away, seconds: null }));
    return {
      format: 'RV VolleyScout partita', version: 1, saved: new Date().toISOString().slice(0, 19),
      source: 'RV VolleyScout Tablet',
      match: { id: mid, name: m.name, manual_seq: m.rallies.length, kind: m.kind, uid: 'tablet-' + m.id,
        played_on: m.date || '', competition: m.competition || '', phase: m.phase || '', season: m.season || '' },
      tables: {
        videos: [video], players: ownPlayers.map(p => ({ match_id: mid, number: p.number, name: p.surname })),
        imports: [], teams, team_players: teamPlayers, set_results: setResults, rallies, actions,
      },
    };
  }

  function safeName(name) {
    return String(name || 'Partita').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Partita';
  }

  const api = { OWN, OPP, SK, EngineError, newMatch, upgrade, current, rallyActions, names, roleOf, courtRole, liberoOf, setsWon,
    serving, teamState, displayLineup, scouted, submit, commit, serveAndReception, serveError, point, endSet,
    configure, setFormation, rotateTeam, rotateOwn, expect, autoSkill, setZones, tapZone, addZone, updateAction,
    addPlayer, deleteAction, correctScore, adjustScore, timeouts, summary, rallyWinners, setInfo, playerStats,
    rotationStats, serveHistory, receptionAttacks, exportMatch, safeName, cleanPlayers, uid, clockNow,
    sportingSeason, SUB_LIMIT, setSubstitutions, substitutionProblems, scoreProblems, suggestAttacker,
    attackPhases, boxScore, phaseTable, scoreTrend };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
