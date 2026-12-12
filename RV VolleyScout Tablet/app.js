/* RV VolleyScout Tablet 1.1: partite, squadre e scouting guidato sul campo.
   Lo scambio guidato e la preparazione del set prendono spunto da Volleyball Scout (Smart Scout); il campo
   orizzontale con le giocatrici nelle posizioni di gioco, le direzioni e l'analisi prima della battuta da
   Click&Scout. Codici e file per il PC restano quelli di RV VolleyScout (DataVolley). */
(function () {
  'use strict';
  const { OWN, OPP } = Engine;
  const VERSION = '1.6';
  const A = {
    view: 'home', teams: [], index: [], match: null, meta: { lastBackup: null },
    sel: null, zoneAid: null, serveDir: null, undo: [], editTeam: null, newMatch: null, setup: null,
    flash: null, statsSide: OWN, statsSet: 0, subPick: null, apTeam: OWN, codeLog: [], drag: null,
  };
  const $app = document.getElementById('app');
  const $sheet = document.getElementById('sheet');
  const $toast = document.getElementById('toast');

  // ------------------------------------------------------------------ utilità
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtDate = d => { try { const [y, m, g] = d.split('-'); return `${g}/${m}/${y}`; } catch (e) { return d; } };
  let toastTimer = null;
  function toast(text, err) {
    $toast.textContent = text;
    $toast.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $toast.className = 'toast' + (err ? ' err' : ''); }, err ? 4200 : 2400);
  }
  const LOGO = 'icon-192.png';
  const abbr = s => (String(s).split(/\s+/)[0] || s).slice(0, 8);

  const SKILL_ORDER = ['S', 'R', 'A', 'B', 'D', 'E', 'F'];
  const GRADE_ORDER = ['#', '+', '!', '-', '/', '='];
  const GRADE_CLASS = { '#': 'g1', '+': 'g2', '!': 'g3', '-': 'g4', '/': 'g5', '=': 'g6' };
  const GRADE_WORDS = {
    S: { '#': 'Ace', '+': 'Positiva', '!': 'Slash', '-': 'Negativa', '/': 'Ottima', '=': 'Errore' },
    R: { '#': 'Perfetta', '+': 'Positiva', '!': 'Slash', '-': 'Negativa', '/': 'Pessima', '=': 'Errore' },
    A: { '#': 'Punto', '+': 'Positivo', '!': 'Ripetuto', '-': 'Negativo', '/': 'Murato', '=': 'Errore' },
    B: { '#': 'Punto', '+': 'Positivo', '!': 'Ripetuto', '-': 'Negativo', '/': 'Invasione', '=': 'Errore' },
    D: { '#': 'Perfetta', '+': 'Positiva', '!': 'Ripetuta', '-': 'Negativa', '/': 'Pessima', '=': 'Errore' },
    E: { '#': 'Perfetta', '+': 'Positiva', '!': 'Ripetuta', '-': 'Negativa', '/': 'Pessima', '=': 'Errore' },
    F: { '#': 'Perfetta', '+': 'Positiva', '!': 'Ripetuta', '-': 'Negativa', '/': 'Pessima', '=': 'Errore' },
  };
  const GRADE_COLOR = { '#': '#1E9E4A', '+': '#2F6BFF', '!': '#5B6878', '-': '#2F6BFF', '/': '#8A5A44', '=': '#D93025' };
  const TEAM_COLOR = { [OWN]: '#C8102E', [OPP]: '#0B2142' };
  const ROLES = ['', 'Palleggiatore', 'Schiacciatore', 'Opposto', 'Centrale', 'Libero'];

  // ------------------------------------------------------------------ archivio
  async function load() {
    A.teams = await Store.get('teams', []);
    A.index = await Store.get('index', []);
    A.meta = await Store.get('meta', { lastBackup: null });
  }
  const saveTeams = () => Store.set('teams', A.teams);
  const saveIndex = () => Store.set('index', A.index);
  let matchTimer = null;
  function saveMatch(now) {
    const m = A.match;
    if (!m) return;
    const entry = { id: m.id, name: m.name, date: m.date, kind: m.kind, own: m.teams[OWN].name, opp: m.teams[OPP].name,
      ...Engine.summary(m), updated: new Date().toISOString() };
    const i = A.index.findIndex(x => x.id === m.id);
    if (i >= 0) A.index[i] = entry; else A.index.unshift(entry);
    clearTimeout(matchTimer);
    const write = () => Promise.all([Store.set('match:' + m.id, m), saveIndex()]).catch(() => toast('Salvataggio non riuscito: memoria del tablet piena?', true));
    if (now) return write();
    matchTimer = setTimeout(write, 120);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveMatch(true); });

  // Ogni modifica alla partita passa da qui: copia per Annulla e salvataggio. Chi chiama ridisegna.
  function mutate(fn) {
    const before = JSON.stringify(A.match);
    try {
      const result = fn(A.match);
      A.undo.push(before);
      if (A.undo.length > 80) A.undo.shift();
      saveMatch();
      return result === undefined || result === null ? true : result;
    } catch (e) {
      A.match = JSON.parse(before);
      toast(e.message || String(e), true);
      render();
      return null;
    }
  }

  // ------------------------------------------------------------------ pagine
  function render() {
    if (A.view === 'scout' && A.match) renderScout();
    else if (A.view === 'setup' && A.match) renderSetup();
    else if (A.view === 'teams') renderTeams();
    else renderHome();
  }

  function topBar(title, sub, right, left) {
    return `<header class="top">${left || `<img class="logo" src="${LOGO}" alt="">`}<div><h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
      <div class="grow"></div>${right || ''}</header>`;
  }

  function renderHome() {
    const nm = A.newMatch || (A.newMatch = { own: (A.teams[0] || {}).id || '', opp: '', oppName: '', name: '', date: today(), kind: false, serve: OWN, scoutOpp: false });
    const teamOpts = (sel, blank) => (blank ? `<option value="">${esc(blank)}</option>` : '') +
      A.teams.map(t => `<option value="${esc(t.id)}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    const days = A.meta.lastBackup ? Math.floor((Date.now() - new Date(A.meta.lastBackup)) / 864e5) : null;
    const warn = A.index.length && (days === null || days > 7)
      ? `<div class="warn">I dati stanno solo su questo tablet. ${days === null ? 'Non hai ancora fatto un backup' : `L’ultimo backup è di ${days} giorni fa`}: usa <b>Backup → Salva backup</b> e tienilo anche sul PC.</div>` : '';
    const rows = A.index.length ? A.index.map(x => `
      <div class="item">
        <div><b>${esc(x.name)}${x.kind === 'allenamento' ? '<span class="tag">Allenamento</span>' : ''}</b>
          <div class="meta">${esc(fmtDate(x.date))} · ${esc(x.own)} – ${esc(x.opp)} · set <span class="sets">${x.sets_own ?? 0}–${x.sets_opp ?? 0}</span> (${x.home ?? 0}–${x.away ?? 0})</div></div>
        <div class="row"><button class="btn small" data-act="export" data-id="${esc(x.id)}">Esporta per il PC</button>
          <button class="btn small primary" data-act="open" data-id="${esc(x.id)}">Apri</button>
          <button class="iconbtn" aria-label="Elimina" data-act="delmatch" data-id="${esc(x.id)}">×</button></div>
      </div>`).join('') : `<div class="empty">Nessuna partita. Creane una qui accanto${A.teams.length ? '' : ', dopo aver inserito la tua squadra in Squadre'}.</div>`;
    $app.innerHTML = topBar('RV VolleyScout', 'Scouting a bordo campo',
      `<button class="tb" data-act="chat">Chat panchina</button><button class="tb" data-act="teams">Squadre</button><button class="tb" data-act="backup">Backup</button>`) + `
      <main class="page"><div class="cols">
        <section class="panel"><h2>Partite</h2>${warn}<div class="list">${rows}</div></section>
        <section class="panel"><h2>Nuova partita</h2>
          ${A.teams.length ? `
          <label class="f" for="nm-own">La tua squadra</label><select class="in" id="nm-own" data-field="own">${teamOpts(nm.own)}</select>
          <label class="f" for="nm-opp">Avversari</label><select class="in" id="nm-opp" data-field="opp">${teamOpts(nm.opp, 'Squadra non salvata: scrivi il nome')}</select>
          ${nm.opp ? '' : `<input class="in" style="margin-top:8px" id="nm-oppname" data-field="oppName" placeholder="Nome degli avversari" value="${esc(nm.oppName)}">`}
          <label class="f" for="nm-name">Nome della partita</label><input class="in" id="nm-name" data-field="name" placeholder="Si compila da solo con le squadre" value="${esc(nm.name)}">
          <label class="f" for="nm-date">Data</label><input class="in" type="date" id="nm-date" data-field="date" value="${esc(nm.date)}">
          <label class="check"><input type="checkbox" data-field="scoutOpp" ${nm.scoutOpp ? 'checked' : ''}> Rileva anche gli avversari (servono numeri e formazione)</label>
          <label class="check"><input type="checkbox" data-field="kind" ${nm.kind ? 'checked' : ''}> Allenamento (resta fuori dalle statistiche di stagione)</label>
          <div class="foot" style="display:flex;justify-content:flex-end;margin-top:18px"><button class="btn primary" data-act="create">Prepara il primo set</button></div>`
        : `<p class="hint" style="margin-top:0">Per iniziare inserisci la tua squadra con numeri e ruoli: servono per le rotazioni e per mettere le giocatrici al loro posto in campo.</p>
           <div class="row" style="margin-top:14px"><button class="btn primary" data-act="teams">Inserisci la squadra</button></div>`}
          <p class="hint" style="margin-top:18px">A fine partita tocca <b>Esporta per il PC</b> e apri il file in RV VolleyScout con Backup → Importa partita dall’altro computer.</p>
        </section>
      </div></main>`;
  }

  function renderTeams() {
    const t = A.editTeam;
    const list = A.teams.length ? A.teams.map(x => `<div class="item"><div><b>${esc(x.name)}</b><div class="meta">${x.players.length} giocatrici</div></div>
      <button class="btn small" data-act="editteam" data-id="${esc(x.id)}">Modifica</button></div>`).join('') : '<div class="empty">Nessuna squadra salvata.</div>';
    const editor = t ? `
      <section class="panel"><h2>${t.isNew ? 'Nuova squadra' : 'Modifica squadra'}</h2>
        <label class="f" for="tm-name">Nome</label><input class="in" id="tm-name" data-tfield="name" value="${esc(t.name)}" placeholder="Es. Volley U14">
        <label class="f">Giocatrici</label>
        <table class="roster"><thead><tr><th>N.</th><th>Cognome</th><th>Nome</th><th>Ruolo</th><th></th></tr></thead><tbody>
        ${t.players.map((p, i) => `<tr><td class="n"><input inputmode="numeric" maxlength="2" data-p="${i}" data-k="number" value="${esc(p.number)}" aria-label="Numero"></td>
          <td><input data-p="${i}" data-k="surname" value="${esc(p.surname)}" aria-label="Cognome"></td>
          <td><input data-p="${i}" data-k="first_name" value="${esc(p.first_name)}" aria-label="Nome"></td>
          <td><select data-p="${i}" data-k="role" aria-label="Ruolo">${ROLES.map(r => `<option ${r === p.role ? 'selected' : ''} value="${esc(r)}">${esc(r || '—')}</option>`).join('')}</select></td>
          <td class="x"><button class="iconbtn" aria-label="Togli" data-act="delplayer" data-i="${i}">×</button></td></tr>`).join('')}
        </tbody></table>
        <p class="hint">I ruoli servono a mettere in campo ogni giocatrice nella posizione in cui gioca (banda in 4, centrale in 3, opposto in 2) e a far entrare il libero al posto della centrale.</p>
        <div class="row" style="margin-top:10px"><button class="btn small" data-act="addplayer">Aggiungi giocatrice</button><button class="btn small" data-act="pasteplayers">Incolla elenco</button></div>
        <div class="foot" style="display:flex;gap:10px;justify-content:space-between;margin-top:20px;flex-wrap:wrap">
          ${t.isNew ? '<span></span>' : '<button class="btn danger" data-act="delteam">Elimina squadra</button>'}
          <div class="row"><button class="btn" data-act="cancelteam">Annulla</button><button class="btn primary" data-act="saveteam">Salva squadra</button></div></div>
      </section>` : `<section class="panel"><h2>Squadre</h2><p class="hint" style="margin-top:0">Salva qui la tua squadra e, se vuoi, le avversarie con i numeri: le ritrovi in ogni nuova partita.</p></section>`;
    $app.innerHTML = topBar('Squadre', '', `<button class="tb" data-act="home">‹ Partite</button>`) + `
      <main class="page"><div class="cols">
        <section class="panel"><h2>Squadre salvate</h2><div class="list">${list}</div>
          <div class="row" style="margin-top:12px"><button class="btn primary" data-act="newteam">Nuova squadra</button></div></section>
        ${editor}
      </div></main>`;
  }

  // ------------------------------------------------------------------ scambio guidato
  function resetSel() {
    const exp = Engine.expect(A.match);
    A.sel = { team: exp.team, number: exp.step === 'serve' ? (exp.server || '') : '', skill: exp.skills[0], type: 'H',
      manual: false, dir: null };
    A.serveDir = null;
  }

  function phaseOf(m, r) {
    return Engine.rallyActions(m, r.id).some(a => Engine.SK[a.fund]) ? 'play' : 'serve';
  }

  function layout(m, r, side) {
    return Engine.scouted(m, side) ? Court.layoutTeam(m, r, side, phaseOf(m, r)) : [];
  }

  function attackZoneOf(side, number) {
    const m = A.match;
    const p = layout(m, Engine.current(m), side).find(x => x.number === number);
    return p ? p.attackZone : '';
  }

  function pickPlayer(side, number, quiet) {
    const m = A.match;
    const exp = Engine.expect(m);
    const s = A.sel;
    if (s.team === side && s.number === number && !quiet) {
      A.sel = { ...s, number: '', dir: null };
      return render();
    }
    // In battuta, la direzione tracciata con la battitrice selezionata resta per la battuta automatica.
    if (exp.step === 'serve' && s.skill === 'S' && s.dir && s.dir.end) A.serveDir = s.dir;
    // Il fondamentale scelto a mano vale per l'azione che stai registrando: se l'hai scelto prima della
    // giocatrice vale per la giocatrice che tocchi; se tocchi un'altra giocatrice torna quello proposto.
    const keep = s.manual && s.team === side && !s.manualFor;
    A.sel = { team: side, number, skill: keep ? s.skill : Engine.autoSkill(m, exp, side, number), type: s.type, manual: keep,
      manualFor: keep ? number : '', dir: null };
    A.zoneAid = null;
    if (!quiet) render();
  }

  function zonePending(m) {
    if (A.zoneAid == null) return null;
    const a = m.actions.find(x => x.id === A.zoneAid);
    if (!a || (a.zStart && a.zEnd)) { A.zoneAid = null; return null; }
    return a;
  }

  function describe(actions) {
    const m = A.match;
    return actions.filter(a => a.fund).map(a => {
      const side = a.team === OPP ? OPP : OWN;
      if (a.fund === 'Time out') return `Time-out ${m.teams[side].name}`;
      if (a.fund === 'Cambio') return `Cambio ${m.teams[side].name}: entra ${a.number}`;
      if (!a.number) return a.fund === 'Battuta' && a.grade === '=' ? `Battuta sbagliata ${m.teams[side].name}` : '';
      return `${side === OPP ? 'Avv. ' : ''}${a.number}${a.name ? ' ' + a.name : ''} · ${a.fund} ${a.grade}`;
    }).filter(Boolean).join('  +  ');
  }

  let flashTimer = null;
  function flash(text) {
    A.flash = { text, until: Date.now() + 2600 };
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      const p = document.getElementById('prompt');
      if (p && A.view === 'scout') p.innerHTML = promptHtml(A.match, Engine.expect(A.match));
    }, 2700);
  }

  function afterResult(res) {
    if (res && res.ended) {
      const e = res.ended;
      setTimeout(() => endSetSheet(e), 150);
    }
  }

  function commitGrade(g) {
    const m = A.match;
    const s = A.sel;
    const exp = Engine.expect(m);
    if (!s.number) return toast(s.team === OPP && !Engine.scouted(m, OPP) ? 'Gli avversari non sono rilevati: usa Punto o Battuta sbagliata.' : 'Tocca prima la giocatrice.', true);
    if (!s.skill) return toast('Scegli il fondamentale.', true);
    let res;
    if (exp.step === 'serve' && s.skill === 'R' && s.team !== exp.team && exp.server) {
      const d = A.serveDir;
      res = mutate(mm => Engine.serveAndReception(mm, { team: exp.team, number: exp.server, start: d && d.start, end: d && d.end, sub: d && d.sub },
        { team: s.team, number: s.number, grade: g, type: s.type }));
    } else {
      const d = s.dir || {};
      let start = d.start || '';
      const end = d.end || '', sub = d.sub || '';
      if (!start && s.skill === 'A' && m.settings.auto_start) start = attackZoneOf(s.team, s.number);
      res = mutate(mm => Engine.commit(mm, { team: s.team, number: s.number, skill: s.skill, type: s.type, grade: g, start, end, sub }));
    }
    if (!res) return;
    // Direzione da completare toccando il campo (non per gli errori: la palla non arriva da nessuna parte).
    const target = res.actions.find(a => (a.fund === 'Battuta' || a.fund === 'Attacco') && a.number && !a.zEnd && a.grade !== '=');
    A.zoneAid = target ? target.id : null;
    flash(describe(res.actions));
    resetSel();
    render();
    afterResult(res);
  }

  // ------------------------------------------------------------------ schermata di scouting
  function renderScout() {
    const m = A.match;
    const r = Engine.current(m);
    if (!A.sel) resetSel();
    const exp = Engine.expect(m);
    const sets = Engine.setsWon(m);
    const serve = Engine.serving(m, r);
    const leftSide = m.ownLeft !== false ? OWN : OPP;
    const rightSide = leftSide === OWN ? OPP : OWN;
    const pts = side => (side === OWN ? r.home : r.away);
    const won = side => (side === OWN ? sets.own : sets.opp);
    const over = sets.own === 3 || sets.opp === 3;
    const box = side => `<div class="bt ${side === OWN ? 'own' : 'opp'}"><span class="full">${esc(m.teams[side].name)}</span><span class="abbr">${esc(abbr(m.teams[side].name))}</span>${serve === side ? '<span class="ball" title="Batte"></span>' : ''}</div>`;
    const head = `<header class="top sbar">
      <button class="tb" data-act="menu">Menu</button>
      <div class="board">
        ${box(leftSide)}<div class="setw">${won(leftSide)}</div><button class="pts" data-act="scoresheet" aria-label="Correggi il punteggio">${pts(leftSide)}</button>
        <div class="setlab">${over ? 'Fine' : `Set ${r.set_no}`}</div>
        <button class="pts" data-act="scoresheet" aria-label="Correggi il punteggio">${pts(rightSide)}</button><div class="setw">${won(rightSide)}</div>${box(rightSide)}
      </div>
      <button class="tb ${m.settings.directions ? 'on' : ''}" data-act="toggledir" aria-pressed="${m.settings.directions ? 'true' : 'false'}">Direzioni</button>
      <button class="tb" data-act="stats">Statistiche</button>
      <button class="tb" data-act="undo" ${A.undo.length ? '' : 'disabled'}>Annulla</button>
    </header>`;
    $app.innerHTML = head + `<main class="sc">
      ${teamColumn(m, r, leftSide, 'l')}
      <section class="mid"><div class="prompt" id="prompt">${promptHtml(m, exp)}</div>
        <div class="courtwrap">${courtSvg(m, r, exp)}</div></section>
      ${teamColumn(m, r, rightSide, 'r')}
      <section class="pad">${padHtml(m, exp)}</section>
      <footer class="events">${eventsHtml(m)}</footer>
    </main>`;
    bindCourt();
  }

  function teamColumn(m, r, side, pos) {
    const t = m.teams[side];
    const sc = Engine.scouted(m, side);
    const st = Engine.teamState(r, side);
    const to = Engine.timeouts(m, r.set_no, side);
    const dots = [0, 1].map(i => `<i class="${i < to ? 'on' : ''}"></i>`).join('');
    let html = `<aside class="tc ${pos} ${side === OWN ? 'own' : 'opp'}">
      <div class="tn"><span class="sw"></span><b>${esc(t.name)}</b></div>
      <div class="tinfo">${sc ? (st.setter ? `Rotazione ${esc(st.setter)}` : 'Senza formazione') : 'Non rilevata'}${Engine.serving(m, r) === side ? ' · batte' : ''}</div>
      ${sc && st.lineup ? (p => (p ? `<div class="tinfo warnt">${esc(p)}</div>` : ''))(Court.receptionProblem(m, side, r)) : ''}
      <button class="ptb" data-act="point" data-v="${side}">Punto</button>
      <div class="two"><button class="cb" data-act="timeout" data-v="${side}">Time-out <span class="dots">${dots}</span></button>
        ${sc ? `<button class="cb" data-act="subsheet" data-v="${side}">Cambio</button>` : ''}</div>`;
    if (sc) {
      html += `<div class="two"><button class="cb" data-act="rot" data-side="${side}" data-v="-1" aria-label="Ruota indietro">↺</button><button class="cb" data-act="rot" data-side="${side}" data-v="1" aria-label="Ruota avanti">↻</button></div>`;
      const shown = new Set(Engine.displayLineup(m, r, side) || []);
      const bench = t.players.filter(p => !shown.has(p.number));
      const lib = Engine.liberoOf(m, side).no;
      html += `<div class="bl">${st.lineup ? 'Panchina' : 'Giocatrici'}</div><div class="bench">${bench.map(p => `<button class="bc ${A.sel.team === side && A.sel.number === p.number ? 'on' : ''} ${p.number === lib ? 'lib' : ''}" data-act="pick" data-side="${side}" data-v="${esc(p.number)}"><b>${esc(p.number)}</b><span>${esc(p.surname)}</span></button>`).join('') || '<span class="none">—</span>'}</div>`;
      if (!st.lineup) html += `<button class="cb wide" data-act="setup">Formazione</button>`;
    }
    return html + '</aside>';
  }

  function promptHtml(m, exp) {
    const z = zonePending(m);
    const tn = side => esc(m.teams[side].name);
    let main, extra = '';
    if (exp.step === 'serve') {
      const nm = Engine.names(m, exp.team);
      main = exp.server ? `Battuta di <b>${esc(exp.server)} ${esc(nm[exp.server] || '')}</b>: tocca l’esito${Engine.scouted(m, DV.other(exp.team)) ? ' o chi riceve' : ''}` : `Chi batte per ${tn(exp.team)}?`;
      if (!A.sel.dir && !z) main += '<span class="sub"> · trascina sul campo per la direzione</span>';
    } else if (exp.step === 'reception') {
      main = `Chi riceve? <span class="sub">${tn(exp.team)}</span>`;
      if (exp.serveError) extra = `<button class="pbtn warn" data-act="serveerr" data-v="${exp.serveError}">Battuta sbagliata</button>`;
    } else if (exp.step === 'attack') {
      main = `Chi attacca? <span class="sub">${tn(exp.team)}</span>`;
    } else {
      main = `Muro o difesa <span class="sub">${tn(exp.team)}</span>`;
    }
    // Direzione dell'azione appena registrata: facoltativa, non blocca il tocco successivo.
    if (z) {
      main += `<span class="zt"> · direzione di ${esc(z.number)}: ${z.zStart ? 'tocca dove arriva' : 'tocca partenza e arrivo'}</span>`;
      extra = `<button class="pbtn" data-act="zonedone">Fatto</button>` + extra;
    }
    const f = A.flash && Date.now() < A.flash.until ? `<span class="flash">✓ ${esc(A.flash.text)}</span>` : '';
    return `<span class="ptext">${main}</span>${f}${extra}`;
  }

  function padHtml(m, exp) {
    const s = A.sel;
    const words = GRADE_WORDS[s.skill] || {};
    const ready = !!(s.number && s.skill);
    const suggest = s.dir && s.dir.out ? '=' : '';
    const nm = Engine.names(m, s.team);
    const who = s.number ? `<b>${s.team === OPP ? 'Avv. ' : ''}${esc(s.number)}${nm[s.number] ? ' ' + esc(nm[s.number]) : ''}</b>` : '<span class="muted">nessuna giocatrice</span>';
    const auto = exp.step === 'serve' && s.skill === 'R' && s.team !== exp.team && exp.server ? ' · la battuta prende il voto dalla ricezione' : '';
    const dirTxt = s.dir ? (s.dir.end ? ` · direzione ${esc(s.dir.start || '')}→${esc(s.dir.end)}${esc(s.dir.sub || '')}${s.dir.out ? ' (fuori)' : ''}` : ` · partenza ${esc(s.dir.start)}`) : '';
    return `<div class="left">
        <div class="who">${who} · ${s.skill ? esc(DV.SKILLS[s.skill]) : 'fondamentale'}${dirTxt}<span class="muted">${auto}</span></div>
        <div class="skills">${SKILL_ORDER.map(k => `<button class="sk ${s.skill === k ? 'on' : ''} ${exp.skills.includes(k) && s.team === exp.team ? 'exp' : ''}" data-act="skill" data-v="${k}"><b>${k}</b><span>${DV.SKILLS[k]}</span></button>`).join('')}</div>
        <div class="types"><span class="lab">Tipo</span>${Object.keys(DV.TYPES).map(k => `<button class="${s.type === k ? 'on' : ''}" data-act="type" data-v="${k}" title="${esc(DV.TYPES[k])}">${k}</button>`).join('')}</div>
      </div>
      <div class="grades">${GRADE_ORDER.map(g => `<button class="gb ${GRADE_CLASS[g]} ${suggest === g ? 'sug' : ''}" data-act="grade" data-v="${esc(g)}" aria-disabled="${ready ? 'false' : 'true'}">
        <span class="k">${esc(g)}</span><span class="w">${esc(words[g] || DV.GRADES[g].split(' / ')[0])}</span></button>`).join('')}</div>`;
  }

  function eventsHtml(m) {
    const last = m.actions.slice(-8).reverse();
    return `<div class="evlist">${last.map(a => `<button class="ev ${a.team === OPP ? 'opp' : 'own'} ${a.number || a.fund === 'Time out' ? '' : 'wait'}" data-act="editaction" data-id="${a.id}"><i></i>${esc(a.code)}</button>`).join('') || '<span class="muted">Le azioni registrate compaiono qui: toccale per correggerle.</span>'}</div>
      <button class="eb" data-act="codesheet">Codice</button><button class="eb" data-act="allactions">Azioni</button>`;
  }

  // Campo orizzontale: frecce dell'analisi, ultima direzione, giocatrici nelle posizioni di gioco.
  function arrowSvg(x1, y1, x2, y2, color, w, op, dash) {
    const id = 'm' + color.slice(1);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round" opacity="${op}" ${dash ? 'stroke-dasharray="3 2.4"' : ''} marker-end="url(#${id})"/>`;
  }

  function actionArrow(m, a, w, op, dash) {
    if (!a.start_xy || !a.end_xy) return '';
    const side = a.team === OPP ? OPP : OWN;
    const [x1, y1] = Court.gridToScreen(m, side, a.start_xy);
    const [x2, y2] = Court.gridToScreen(m, side, a.end_xy);
    return arrowSvg(x1, y1, x2, y2, GRADE_COLOR[a.grade] || '#5B6878', w, op, dash);
  }

  function courtSvg(m, r, exp) {
    const K = Court.C;
    const leftOwn = m.ownLeft !== false;
    const tint = side => (side === OWN ? '#F6DDE1' : '#DCE4EF');
    let s = `<svg id="court" viewBox="0 0 ${K.W} ${K.H}" role="img" aria-label="Campo: tocca una giocatrice, tocca o trascina per le direzioni">
      <defs>${Object.values(GRADE_COLOR).concat(['#1565D8']).filter((c, i, l) => l.indexOf(c) === i).map(c => `<marker id="m${c.slice(1)}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('')}</defs>
      <rect x="0" y="0" width="${K.W}" height="${K.H}" rx="7" fill="#CFDAE8"/>
      <rect x="${K.x0}" y="${K.y0}" width="90" height="90" fill="${tint(leftOwn ? OWN : OPP)}"/>
      <rect x="${K.net}" y="${K.y0}" width="90" height="90" fill="${tint(leftOwn ? OPP : OWN)}"/>
      <line x1="90" y1="${K.y0}" x2="90" y2="${K.y1}" stroke="#8D9AAD" stroke-width="0.7"/>
      <line x1="150" y1="${K.y0}" x2="150" y2="${K.y1}" stroke="#8D9AAD" stroke-width="0.7"/>
      <rect x="${K.x0}" y="${K.y0}" width="180" height="90" fill="none" stroke="#6D7C90" stroke-width="1.1"/>
      <line x1="${K.net}" y1="${K.y0 - 7}" x2="${K.net}" y2="${K.y1 + 7}" stroke="#0B2142" stroke-width="2.2" stroke-linecap="round"/>`;
    for (const z of Court.zoneLabels(m)) {
      s += `<text x="${z.x}" y="${z.y}" font-size="7" font-weight="700" fill="#A9B7C9">${z.zone}</text>`;
    }
    const phase = phaseOf(m, r);
    // Analisi prima della battuta: battute precedenti di chi batte, attacchi dopo ricezione della squadra che riceve.
    if (m.settings.directions && phase === 'serve' && exp.step === 'serve' && exp.server) {
      for (const a of Engine.serveHistory(m, exp.team, exp.server)) s += actionArrow(m, a, 1.1, 0.55);
      const recv = DV.other(exp.team);
      const setter = Engine.teamState(r, recv).setter;
      if (Engine.scouted(m, recv) && setter) for (const a of Engine.receptionAttacks(m, recv, setter)) s += actionArrow(m, a, 1.1, 0.5, true);
    } else if (m.settings.directions && phase === 'serve' && exp.step === 'reception') {
      const setter = Engine.teamState(r, exp.team).setter;
      if (setter) for (const a of Engine.receptionAttacks(m, exp.team, setter)) s += actionArrow(m, a, 1.1, 0.5, true);
    }
    // Ultima direzione registrata nello scambio in corso o in quello prima.
    const recent = new Set(m.rallies.slice(-2).map(x => x.id));
    const lastDir = m.actions.filter(a => recent.has(a.rally_id) && a.start_xy && a.end_xy).slice(-1)[0];
    if (lastDir) s += actionArrow(m, lastDir, 2.4, 0.95);
    const z = zonePending(m);
    if (z && z.start_xy && z.fund === 'Battuta') {      // per l'attacco la partenza è la giocatrice stessa
      const [x, y] = Court.gridToScreen(m, z.team === OPP ? OPP : OWN, z.start_xy);
      s += `<circle cx="${x}" cy="${y}" r="4" fill="none" stroke="#1565D8" stroke-width="1.4" stroke-dasharray="2 1.5"/>`;
    }
    const d = A.sel && A.sel.dir;
    const pend = d || (exp.step === 'serve' && A.serveDir);
    if (pend) {
      if (pend.end) s += arrowSvg(pend.sx, pend.sy, pend.ex, pend.ey, '#1565D8', 1.8, 0.95, true);
      else s += `<circle cx="${pend.sx}" cy="${pend.sy}" r="3.2" fill="#1565D8" stroke="#fff" stroke-width="1"/>`;
    }
    for (const side of [OWN, OPP]) {
      for (const p of layout(m, r, side)) s += chipSvg(m, exp, side, p);
    }
    s += `<line id="dragline" x1="0" y1="0" x2="0" y2="0" stroke="#1565D8" stroke-width="1.8" stroke-dasharray="3 2.4" visibility="hidden" marker-end="url(#m1565D8)"/>`;
    return s + '</svg>';
  }

  function isActive(m, exp, side, n) {
    if (exp.step === 'serve') return side === exp.team ? (!exp.server || n === exp.server) : Engine.scouted(m, side);
    return side === exp.team;
  }

  function chipSvg(m, exp, side, p) {
    const selected = A.sel.team === side && A.sel.number === p.number;
    const op = selected || isActive(m, exp, side, p.number) ? 1 : 0.42;
    const fill = p.libero ? '#FFE45C' : TEAM_COLOR[side];
    const ink = p.libero ? '#13243B' : '#fff';
    const name = (Engine.names(m, side)[p.number] || '').slice(0, 10);
    const { x, y } = p;
    return `<g class="chip" data-side="${side}" data-player="${esc(p.number)}" opacity="${op}">
      <circle cx="${x}" cy="${y + 2}" r="13.5" fill="#000" fill-opacity="0"/>
      ${selected ? `<circle cx="${x}" cy="${y}" r="11.6" fill="#D6E5FB" stroke="#1565D8" stroke-width="2"/>` : ''}
      <circle cx="${x}" cy="${y}" r="8.4" fill="${fill}" stroke="#fff" stroke-width="1.3"/>
      <text x="${x}" y="${y + 3}" text-anchor="middle" font-size="8.4" font-weight="800" fill="${ink}">${esc(p.number)}</text>
      ${p.setter ? `<circle cx="${x + 7}" cy="${y - 7}" r="3.4" fill="#fff" stroke="#1565D8" stroke-width="0.7"/><text x="${x + 7}" y="${y - 5.4}" text-anchor="middle" font-size="4.4" font-weight="800" fill="#1565D8">P</text>` : ''}
      ${p.server ? `<circle cx="${x + 7.5}" cy="${y + 6.5}" r="3" fill="#FFD23F" stroke="#C99A00" stroke-width="0.6"/>` : ''}
      ${name ? `<text x="${x}" y="${y + 14.2}" text-anchor="middle" font-size="4.6" font-weight="600" fill="#13243B">${esc(name)}</text>` : ''}
    </g>`;
  }

  // ------------------------------------------------------------------ tocchi e trascinamenti sul campo
  function bindCourt() {
    const svg = document.getElementById('court');
    if (!svg) return;
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', () => { A.drag = null; showDrag(null); });
  }
  function svgPoint(ev) {
    const svg = document.getElementById('court');
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, p.y];
  }
  function onDown(ev) {
    ev.preventDefault();
    const [x, y] = svgPoint(ev);
    const chip = ev.target.closest && ev.target.closest('[data-player]');
    A.drag = { x, y, x2: x, y2: y, moved: false, chip: chip ? { side: chip.dataset.side, number: chip.dataset.player } : null };
    try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) { /* */ }
  }
  function onMove(ev) {
    const d = A.drag;
    if (!d) return;
    const [x, y] = svgPoint(ev);
    d.x2 = x; d.y2 = y;
    if (!d.moved && Math.hypot(x - d.x, y - d.y) > 6) d.moved = true;
    if (d.moved) showDrag(d);
  }
  function onUp() {
    const d = A.drag;
    A.drag = null;
    showDrag(null);
    if (!d) return;
    if (d.moved) return courtDrag(d);
    if (d.chip) return pickPlayer(d.chip.side, d.chip.number);
    courtTap(d.x, d.y);
  }
  function showDrag(d) {
    const l = document.getElementById('dragline');
    if (!l) return;
    if (!d) { l.setAttribute('visibility', 'hidden'); return; }
    l.setAttribute('x1', d.x); l.setAttribute('y1', d.y); l.setAttribute('x2', d.x2); l.setAttribute('y2', d.y2);
    l.setAttribute('visibility', 'visible');
  }

  function courtDrag(d) {
    const m = A.match;
    const st = Court.zoneAtPoint(m, d.x, d.y), en = Court.zoneAtPoint(m, d.x2, d.y2);
    const z = zonePending(m);
    // Trascinamento che parte dalla giocatrice dell'azione appena registrata (o dal campo): è la sua direzione.
    if (z && (!d.chip || (d.chip.number === z.number && d.chip.side === (z.team === OPP ? OPP : OWN)))) {
      // Partendo dalla giocatrice, l'attacco tiene la partenza che già conosce (la sua posizione in gioco).
      const start = d.chip && z.fund === 'Attacco' && z.zStart ? z.zStart : st.zone;
      const ok = mutate(mm => Engine.setZones(mm, A.zoneAid, start, en.zone, en.sub));
      if (ok) { A.zoneAid = null; flash('Direzione registrata'); }
      return render();
    }
    if (d.chip) {
      // Trascinare da una giocatrice vuol dire battuta o attacco: la si seleziona e si prende la direzione.
      pickPlayer(d.chip.side, d.chip.number, true);
      if (A.sel.skill !== 'S' && A.sel.skill !== 'A') {
        const exp = Engine.expect(m);
        A.sel.skill = exp.step === 'serve' && d.chip.side === exp.team && d.chip.number === exp.server ? 'S' : 'A';
      }
    }
    if (A.sel.number && (A.sel.skill === 'S' || A.sel.skill === 'A')) {
      A.sel.dir = { start: st.zone, end: en.zone, sub: en.sub, out: en.out, sx: d.x, sy: d.y, ex: d.x2, ey: d.y2 };
      return render();
    }
    toast('Tocca prima chi batte o chi attacca, poi traccia la direzione.');
    render();
  }

  function courtTap(x, y) {
    const m = A.match;
    const hit = Court.zoneAtPoint(m, x, y);
    if (zonePending(m)) {
      const ok = mutate(mm => Engine.tapZone(mm, A.zoneAid, hit.zone, hit.sub));
      if (ok) {
        const a = m.actions.find(q => q.id === A.zoneAid) || A.match.actions.find(q => q.id === A.zoneAid);
        if (a && a.zStart && a.zEnd) { A.zoneAid = null; flash('Direzione registrata'); }
      }
      return render();
    }
    const s = A.sel;
    if (s.number && (s.skill === 'S' || s.skill === 'A')) {
      const d = s.dir;
      if (!d || d.end) {
        const auto = s.skill === 'A' && m.settings.auto_start ? attackZoneOf(s.team, s.number) : '';
        if (auto) {
          const p = layout(m, Engine.current(m), s.team).find(q => q.number === s.number);
          s.dir = { start: auto, end: hit.zone, sub: hit.sub, out: hit.out, sx: p.x, sy: p.y, ex: x, ey: y };
        } else {
          s.dir = { start: hit.zone, sx: x, sy: y };
        }
      } else {
        Object.assign(d, { end: hit.zone, sub: hit.sub, out: hit.out, ex: x, ey: y });
      }
      return render();
    }
    toast(s.number ? 'Le direzioni si tracciano per battuta e attacco.' : 'Tocca una giocatrice.');
  }

  // ------------------------------------------------------------------ preparazione del set (sul campo)
  function openSetup(newSet) {
    const m = A.match;
    const r = Engine.current(m);
    const teams = {};
    for (const side of [OWN, OPP]) {
      const st = Engine.teamState(r, side);
      const lib = Engine.liberoOf(m, side);
      const t = { lineup: st.lineup ? st.lineup.slice() : ['', '', '', '', '', ''], setterNo: st.setterNo, libero: lib.no, liberoFor: lib.for.slice(),
        liberoManual: lib.for.length > 0, slot: 0, roles: {} };
      for (const n of t.lineup) if (n) t.roles[n] = Engine.courtRole(m, side, r, n);
      if (!t.libero) { const l = m.teams[side].players.find(p => p.role === 'Libero'); if (l) t.libero = l.number; }
      t.slot = nextSlot(t);
      teams[side] = t;
    }
    A.setup = { newSet: !!newSet, serve: Engine.serving(m, r), ownLeft: m.ownLeft !== false, tab: OWN, teams,
      canServe: !Engine.rallyActions(m, r.id).length, oppNums: '' };
    A.view = 'setup';
    render();
  }

  function nextSlot(t) {
    const i = t.lineup.findIndex(n => !n);
    if (i >= 0) return i;
    return t.libero ? 'done' : 'L';
  }

  /* Ruolo in campo di chi viene messa in formazione: all'inizio quello in rosa, poi si cambia a piacere
     (una banda da opposto). Palleggiatrice e libero seguono i ruoli in campo. */
  function autoRoles(side, t) {
    const m = A.match;
    const placed = t.lineup.filter(Boolean);
    t.roles = t.roles || {};
    for (const n of Object.keys(t.roles)) if (!placed.includes(n)) delete t.roles[n];
    for (const n of placed) {
      if (t.roles[n]) continue;
      const r = Engine.roleOf(m, side, n);
      t.roles[n] = r === 'Libero' ? '' : r;
      if (r === 'Palleggiatore' && t.setterNo && t.setterNo !== n && placed.includes(t.setterNo)) t.roles[n] = 'Opposto';
    }
    if (!t.setterNo || !placed.includes(t.setterNo)) {
      const s = placed.find(n => t.roles[n] === 'Palleggiatore');
      t.setterNo = s || '';
    }
    t.liberoFor = t.liberoFor.filter(n => placed.includes(n));
    // Il libero entra al posto delle centrali, finché non si sceglie a mano.
    if (t.libero && !t.liberoManual) t.liberoFor = placed.filter(n => t.roles[n] === 'Centrale');
  }

  const COURT_ROLES = ['Palleggiatore', 'Schiacciatore', 'Opposto', 'Centrale'];
  function setCourtRole(n, role) {
    const su = A.setup;
    const t = su.teams[su.tab];
    const m = A.match;
    t.roles = t.roles || {};
    if (role === 'Palleggiatore' && t.setterNo && t.setterNo !== n) {
      const prev = Engine.roleOf(m, su.tab, t.setterNo);
      t.roles[t.setterNo] = prev && prev !== 'Palleggiatore' && prev !== 'Libero' ? prev : 'Opposto';
    }
    t.roles[n] = role;
    if (role === 'Palleggiatore') t.setterNo = n;
    else if (t.setterNo === n) t.setterNo = '';
    autoRoles(su.tab, t);
    render();
  }

  function renderSetup() {
    const m = A.match;
    const su = A.setup;
    const r = Engine.current(m);
    const leftSide = su.ownLeft ? OWN : OPP, rightSide = su.ownLeft ? OPP : OWN;
    const half = side => `<button class="half ${side === OWN ? 'own' : 'opp'} ${su.serve === side ? 'on' : ''}" data-act="setserve" data-v="${side}" ${su.canServe ? '' : 'disabled'}>
      <b>${esc(m.teams[side].name)}</b><span>${su.serve === side ? '<i class="ball"></i> Batte' : 'Riceve'}</span></button>`;
    const sides = Engine.scouted(m, OPP) ? [OWN, OPP] : [OWN];
    const tab = sides.includes(su.tab) ? su.tab : OWN;
    const t = su.teams[tab];
    const nm = Engine.names(m, tab);
    const slot = (i) => {
      const n = t.lineup[i];
      const on = t.slot === i;
      const cr = n && t.roles && t.roles[n] ? t.roles[n] : '';
      return `<button class="slot ${on ? 'on' : ''} ${n ? 'full' : ''}" data-act="setslot" data-v="${i}"><small>Posizione ${i + 1}</small>${n ? `<b>${esc(n)}</b><span>${esc(nm[n] || '')}</span>${cr ? `<small class="cr">${esc(cr)}</small>` : ''}` : '<em>tocca una giocatrice</em>'}${n && n === t.setterNo ? '<i class="pp">P</i>' : ''}</button>`;
    };
    const placed = new Set([...t.lineup.filter(Boolean), t.libero].filter(Boolean));
    const roster = m.teams[tab].players.map(p => `<button class="rc ${placed.has(p.number) ? 'used' : ''} ${p.role === 'Libero' ? 'lib' : ''}" data-act="setpick" data-v="${esc(p.number)}">
      <b>${esc(p.number)}</b><span>${esc(p.surname || '')}</span><small>${esc(p.role || '')}</small></button>`).join('');
    const six = t.lineup.filter(Boolean);
    const chips = (act, sel, list) => list.map(n => `<button class="mini ${sel(n) ? 'on' : ''}" data-act="${act}" data-v="${esc(n)}">${esc(n)}</button>`).join('');
    const title = su.newSet ? `Set ${r.set_no}: battuta e formazioni` : `Formazioni · set ${r.set_no}, ${r.home}–${r.away}`;
    $app.innerHTML = topBar(title, '', `<button class="tb" data-act="setupnone">Senza formazione</button><button class="tb primary" data-act="setupsave">${su.newSet ? 'Inizia il set' : 'Salva'}</button>`,
      `<button class="tb ghost" data-act="setupback">‹ Indietro</button>`) + `
      <main class="page setup">
        <section class="panel">
          <h2>Chi batte</h2>
          <div class="servepick">${half(leftSide)}<div class="netv"></div>${half(rightSide)}</div>
          <div class="row" style="margin-top:10px"><button class="btn small" data-act="swapsides">Cambia campo</button>
            <span class="hint" style="margin:0">${su.canServe ? 'Tocca la metà campo della squadra che batte. Le squadre sono disposte come le vedi dalla panchina.' : 'Lo scambio è iniziato: chi batte non si cambia più qui.'}</span></div>
        </section>
        <section class="panel">
          ${sides.length > 1 ? `<div class="seg" style="margin-bottom:12px">${sides.map(sd => `<button data-act="setuptab" data-v="${sd}" class="${tab === sd ? 'on' : ''}">${esc(m.teams[sd].name)}</button>`).join('')}</div>` : ''}
          <div class="lu">
            <div>
              <div class="mini6"><div class="netlab">Rete</div>${[3, 2, 1, 4, 5, 0].map(slot).join('')}</div>
              <div class="row" style="margin-top:8px">
                <button class="slot lib ${t.slot === 'L' ? 'on' : ''} ${t.libero ? 'full' : ''}" data-act="setlib"><small>Libero</small>${t.libero ? `<b>${esc(t.libero)}</b><span>${esc(nm[t.libero] || '')}</span>` : '<em>facoltativo</em>'}</button>
                <button class="btn small" data-act="setrot" data-v="-1" aria-label="Ruota in senso antiorario">↺</button>
                <button class="btn small" data-act="setrot" data-v="1" aria-label="Ruota in senso orario">↻</button>
                <button class="btn small" data-act="setclear">Svuota</button>
              </div>
            </div>
            <div>
              <p class="hint" style="margin-top:0">Tocca le giocatrici nell’ordine: entrano nella posizione evidenziata (1, 2, 3 … 6, poi il libero). Tocca una posizione per cambiarla.</p>
              <div class="rgrid">${roster || '<span class="muted">Nessuna giocatrice in rosa.</span>'}</div>
              ${tab === OPP && !m.teams[OPP].players.length ? `<label class="f" for="oppnums">Numeri delle avversarie</label><div class="row"><input class="in" id="oppnums" inputmode="numeric" placeholder="Es. 2 4 6 8 11 13 15" style="flex:1"><button class="btn" data-act="addoppnums">Aggiungi</button></div>` : ''}
            </div>
          </div>
          ${six.length ? `<div class="croles"><span class="lab">Ruolo in campo</span>${six.map(n => {
              const cur = (t.roles || {})[n] || '';
              const roster = Engine.roleOf(m, tab, n);
              return `<label class="crole ${cur && roster && cur !== roster && roster !== 'Libero' ? 'diff' : ''}"><b>${esc(n)}</b><select data-courtrole="${esc(n)}" aria-label="Ruolo in campo del ${esc(n)}">${['', ...COURT_ROLES].map(r0 => `<option value="${esc(r0)}" ${r0 === cur ? 'selected' : ''}>${esc(r0 || '—')}</option>`).join('')}</select></label>`;
            }).join('')}</div>
            <p class="hint" style="margin:6px 0 0">Schemi di ricezione e posizioni seguono il ruolo in campo, non quello in rosa: una banda schierata da opposto gioca da opposto. Con un cambio chi entra prende il ruolo di chi esce; per cambiarlo a set iniziato apri Formazioni.</p>
            ${t.libero ? `<div class="roles"><div><span class="lab">Il libero entra al posto di</span>${chips('setlibfor', n => t.liberoFor.includes(n), six)}</div></div>` : ''}` : ''}
        </section>
      </main>`;
  }

  function setupPick(n) {
    const su = A.setup;
    const t = su.teams[su.tab];
    if (t.lineup.includes(n) || t.libero === n) return toast('Già inserita: tocca la sua posizione per toglierla.');
    if (t.slot === 'L') t.libero = n;
    else if (typeof t.slot === 'number') t.lineup[t.slot] = n;
    else return toast('Formazione completa: tocca una posizione per cambiarla.');
    autoRoles(su.tab, t);
    t.slot = nextSlot(t);
    render();
  }

  // ------------------------------------------------------------------ finestre
  function openSheet(html, wide) {
    $sheet.innerHTML = `<div class="card ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    $sheet.hidden = false;
  }
  function closeSheet() { $sheet.hidden = true; $sheet.innerHTML = ''; A.sheetDo = null; }
  $sheet.addEventListener('click', e => { if (e.target === $sheet) closeSheet(); });

  function ask(title, text, okLabel, danger) {
    return new Promise(resolve => {
      openSheet(`<h2>${esc(title)}</h2><p class="hint" style="font-size:16px">${text}</p>
        <div class="foot"><button class="btn" data-act="sheetno">Annulla</button><button class="btn ${danger ? 'danger' : 'primary'}" data-act="sheetyes">${esc(okLabel)}</button></div>`);
      A.sheetDo = resolve;
    });
  }

  function endSetSheet(info) {
    const m = A.match;
    const sets = Engine.setsWon(m);
    const over = sets.own >= 3 || sets.opp >= 3;
    const winner = info.home > info.away ? OWN : OPP;
    const nums = Object.keys(m.set_results).map(Number).sort((a, b) => a - b);
    const cards = nums.map(n => {
      const i = Engine.setInfo(m, n);
      return `<div class="setcard ${i.home > i.away ? 'w' : 'l'}"><b>Set ${n}</b><span>${i.home}–${i.away}</span><small>${i.minutes != null ? i.minutes + ' min · ' : ''}${i.actions} azioni</small></div>`;
    }).join('');
    openSheet(`<h2>${over ? `Partita finita ${sets.own}–${sets.opp}` : `Fine del set ${info.setEnded}`}</h2>
      <p class="hint" style="font-size:16px">Set ${info.setEnded} a ${esc(m.teams[winner].name)}, ${info.home}–${info.away}. Set vinti ${sets.own}–${sets.opp}.</p>
      <div class="setcards">${cards}</div>
      <div class="foot"><button class="btn" data-act="undopoint">Annulla l’ultimo punto</button><button class="btn" data-act="stats">Statistiche</button>
        ${over ? `<button class="btn" data-act="export" data-id="${esc(m.id)}">Esporta per il PC</button><button class="btn primary" data-act="home">Torna alle partite</button>`
        : `<button class="btn primary" data-act="nextset">Prepara il set ${info.setEnded + 1}</button>`}</div>`, true);
  }

  function statsSheet() {
    const m = A.match;
    const side = Engine.scouted(m, A.statsSide) ? A.statsSide : OWN;
    const setNo = A.statsSet;
    const st = Engine.playerStats(m, side, setNo);
    const rot = Engine.rotationStats(m, side, setNo);
    const pc = v => (v == null ? '–' : v + '%');
    const row = p => `<tr><td class="num">${esc(p.number)}</td><td class="nm">${esc(p.name)}</td><td class="b">${p.points}</td>
      <td>${p.S.tot}</td><td>${p.S['#']}</td><td>${p.S['=']}</td>
      <td>${p.R.tot}</td><td>${pc(p.recPos)}</td><td>${pc(p.recPerf)}</td><td>${p.R['=']}</td>
      <td>${p.A.tot}</td><td>${p.A['#']}</td><td>${p.A['=']}</td><td>${p.A['/']}</td><td class="b">${pc(p.attEff)}</td>
      <td>${p.B['#']}</td></tr>`;
    const setsPlayed = Math.max(...m.rallies.map(r => r.set_no));
    const sides = Engine.scouted(m, OPP) ? [OWN, OPP] : [OWN];
    openSheet(`<h2>Statistiche</h2>
      <div class="row" style="margin:6px 0 10px">${sides.length > 1 ? `<div class="seg">${sides.map(sd => `<button data-act="statside" data-v="${sd}" class="${side === sd ? 'on' : ''}">${esc(m.teams[sd].name)}</button>`).join('')}</div>` : ''}
        <div class="seg">${[0, ...Array.from({ length: setsPlayed }, (_, i) => i + 1)].map(n => `<button data-act="statset" data-v="${n}" class="${setNo === n ? 'on' : ''}">${n ? 'Set ' + n : 'Partita'}</button>`).join('')}</div></div>
      <div class="scroll"><table class="st"><thead>
        <tr><th colspan="3"></th><th colspan="3">Battuta</th><th colspan="4">Ricezione</th><th colspan="5">Attacco</th><th>Muro</th></tr>
        <tr><th>N.</th><th class="nm">Giocatrice</th><th>Pt</th><th>Tot</th><th>Ace</th><th>Err</th><th>Tot</th><th>Pos</th><th>Prf</th><th>Err</th><th>Tot</th><th>Pt</th><th>Err</th><th>Mur</th><th>Eff</th><th>Pt</th></tr></thead>
        <tbody>${st.rows.map(row).join('') || '<tr><td colspan="16" class="muted">Ancora nessuna azione.</td></tr>'}</tbody>
        <tfoot>${row(Object.assign(st.team, { number: '', name: 'Squadra' }))}</tfoot></table></div>
      <h3 class="h3">Cambio palla e break per rotazione</h3>
      <div class="scroll"><table class="st rt"><thead><tr><th>Rotazione</th><th>Cambio palla</th><th>%</th><th>Break</th><th>%</th></tr></thead>
        <tbody>${rot.map(x => `<tr><td class="b">${esc(x.p)}</td><td>${x.soWon}/${x.so}</td><td>${pc(x.so ? Math.round(100 * x.soWon / x.so) : null)}</td><td>${x.bpWon}/${x.bp}</td><td>${pc(x.bp ? Math.round(100 * x.bpWon / x.bp) : null)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Servono scambi con la formazione.</td></tr>'}</tbody></table></div>
      <p class="hint">Pos: ricezioni # e + sul totale; Prf: solo #. Eff attacco: punti meno errori e murate, sul totale. Rotazione: posizione della palleggiatrice.</p>
      <div class="foot"><button class="btn primary" data-act="close">Chiudi</button></div>`, true);
  }

  function menuSheet() {
    const m = A.match;
    const opp = Engine.scouted(m, OPP);
    openSheet(`<h2>${esc(m.name)}</h2><div class="menu grid2">
      <button class="btn" data-act="setup">Formazioni e battuta</button>
      <button class="btn" data-act="subsheet" data-v="*">Cambio ${esc(m.teams[OWN].name)}</button>
      ${opp ? `<button class="btn" data-act="subsheet" data-v="a">Cambio ${esc(m.teams[OPP].name)}</button>` : ''}
      <button class="btn" data-act="swapcourt">Inverti campo</button>
      <button class="btn" data-act="scoresheet">Correggi punteggio o termina il set</button>
      <button class="btn" data-act="addpl">Aggiungi giocatrice</button>
      <button class="btn" data-act="allactions">Tutte le azioni</button>
      <button class="btn" data-act="codesheet">Scrivi un codice</button>
      <button class="btn" data-act="settings">Impostazioni dello scouting</button>
      <button class="btn" data-act="legend">Legenda dei codici</button>
      <button class="btn" data-act="export" data-id="${esc(m.id)}">Esporta per il PC</button>
      <button class="btn" data-act="chat">Chat panchina</button>
      <button class="btn" data-act="home">Torna alle partite</button>
      </div><div class="foot"><button class="btn primary" data-act="close">Chiudi</button></div>`, true);
  }

  function subSheet() {
    const m = A.match;
    const { side, out, inn } = A.subPick;
    const r = Engine.current(m);
    const st = Engine.teamState(r, side);
    const lineup = st.lineup || [];
    const nm = Engine.names(m, side);
    const lib = Engine.liberoOf(m, side).no;
    const bench = m.teams[side].players.filter(p => !lineup.includes(p.number) && p.number !== lib);
    const courtBtn = z => { const n = lineup[z - 1]; return `<button class="sp ${out === n ? 'on' : ''}" data-act="subout" data-v="${esc(n)}"><small>zona ${z}</small><b>${esc(n)}</b><span>${esc(nm[n] || '')}</span></button>`; };
    openSheet(`<h2>Cambio · ${esc(m.teams[side].name)}</h2>
      ${lineup.length ? `<p class="hint">Tocca chi esce, poi chi entra.</p><div class="subgrid">${[4, 3, 2, 5, 6, 1].map(courtBtn).join('')}</div>
        <h3 class="h3">Entra</h3><div class="rgrid">${bench.map(p => `<button class="rc ${inn === p.number ? 'on' : ''}" data-act="subin" data-v="${esc(p.number)}"><b>${esc(p.number)}</b><span>${esc(p.surname)}</span></button>`).join('') || '<span class="muted">Nessuna giocatrice in panchina.</span>'}</div>`
      : `<p class="hint">Senza formazione: scrivi i numeri.</p><div class="row"><input class="in" id="sout" inputmode="numeric" placeholder="Esce" style="width:120px"><input class="in" id="sin" inputmode="numeric" placeholder="Entra" style="width:120px"></div>`}
      <div class="foot"><button class="btn" data-act="close">Annulla</button><button class="btn primary" data-act="subsave">Registra il cambio</button></div>`, true);
  }

  function editActionSheet(id) {
    const m = A.match;
    const a = m.actions.find(x => x.id === id);
    if (!a) return;
    const generic = a.fund === 'Cambio' || a.fund === 'Time out';
    const code = a.code.startsWith('*') ? a.code.slice(1) : a.code;
    openSheet(`<h2>Azione ${esc(a.code)}</h2>
      ${generic ? '' : `<label class="f" for="eacode">Codice</label><input class="in mono" id="eacode" value="${a.number ? esc(code.replace(/~+/g, '')) : ''}" placeholder="${a.number ? '' : 'Numero e fondamentale, es. a7R='}" autocapitalize="characters" spellcheck="false">
      <p class="hint">${a.number ? 'Correggi il codice: punteggio e scambi non cambiano.' : 'Codice creato in automatico: scrivi il numero della giocatrice avversaria.'}</p>`}
      <label class="f" for="eanote">Nota</label><textarea class="in" id="eanote" placeholder="Es. da rivedere nel video">${esc(a.note || '')}</textarea>
      <div class="foot">${!generic && a.number && (a.fund === 'Battuta' || a.fund === 'Attacco') ? `<button class="btn" data-act="eazones" data-id="${a.id}">Rifai la direzione</button>` : ''}
        <button class="btn danger" data-act="eadel" data-id="${a.id}">Elimina</button><span style="flex:1"></span>
        <button class="btn" data-act="close">Annulla</button><button class="btn primary" data-act="easave" data-id="${a.id}">Salva</button></div>`);
  }

  function allActionsSheet() {
    const m = A.match;
    const html = m.rallies.slice().reverse().map(r => {
      const acts = Engine.rallyActions(m, r.id);
      if (!acts.length) return '';
      return `<div class="rhead"><span>Set ${r.set_no} · ${r.home}–${r.away}</span></div>` + acts.map(a => `<button class="act" data-act="editaction" data-id="${a.id}">
        <span class="dot" style="background:${a.team === OPP ? '#8FA6C4' : 'var(--home)'}"></span><span><span class="c">${esc(a.code)}</span><br><span class="d">${esc(describe([a]) || (a.fund + ' ' + a.grade + ', giocatrice da indicare'))}</span></span>${a.note ? '<span class="zz">nota</span>' : ''}</button>`).join('');
    }).join('');
    openSheet(`<h2>Tutte le azioni</h2><div class="log">${html || '<div class="empty">Ancora nessuna azione.</div>'}</div>
      <div class="foot"><button class="btn primary" data-act="close">Chiudi</button></div>`, true);
  }

  function codeSheet() {
    openSheet(`<h2>Scrivi un codice</h2>
      <form class="codeline" data-form="code" autocomplete="off"><input id="codein" class="mono" placeholder="Es. 7AH#X54 oppure a10SQ=" autocapitalize="characters" spellcheck="false" enterkeyhint="send" aria-label="Codice DataVolley">
        <button class="btn primary" type="submit">Invia</button></form>
      <div class="clog">${A.codeLog.slice(0, 6).map(t => `<div>${esc(t)}</div>`).join('')}</div>
      <p class="hint">Più codici separati da uno spazio. Speciali: *p e ap punto, *T time-out, *c07:12 cambio.</p>
      <div class="foot"><button class="btn" data-act="legend">Legenda</button><button class="btn primary" data-act="close">Chiudi</button></div>`, true);
    const input = document.getElementById('codein');
    if (input) input.focus();
  }

  function legendSheet() {
    const list = (o) => Object.entries(o).map(([k, v]) => `<b>${esc(k)}</b> ${esc(v)}`).join(' · ');
    openSheet(`<h2>Codici DataVolley</h2>
      <p class="hint" style="font-size:15px">Ordine: [a per gli avversari] numero, fondamentale, tipo, esito, combinazione, zona di partenza, zona di arrivo, sottozona. Es. <b>7AH#X54</b>, <b>a10SQ=</b>.</p>
      <p class="hint"><b>Fondamentali</b>: ${list(DV.SKILLS)}</p><p class="hint"><b>Tipo</b>: ${list(DV.TYPES)}</p><p class="hint"><b>Esito</b>: ${list(DV.GRADES)}</p>
      <p class="hint"><b>Speciali</b>: *p e ap punto; *T e aT time-out; *c07:12 cambio (esce 7, entra 12); *z3 palleggiatrice in P3.</p>
      <div class="foot"><button class="btn primary" data-act="close">Chiudi</button></div>`, true);
  }

  // ------------------------------------------------------------------ file e backup
  async function exportMatchFile(id) {
    const m = A.match && A.match.id === id ? A.match : await Store.get('match:' + id, null);
    if (!m) return toast('Partita non trovata.', true);
    const data = Engine.exportMatch(m);
    const how = await Store.saveFile(`${Engine.safeName(m.name)}.rvpartita`, JSON.stringify(data, null, 1), 'application/json', true);
    if (how === 'downloaded') toast('File salvato nei Download. Sul PC: Backup → Importa partita dall’altro computer.');
    else if (how === 'shared') toast('File inviato. Sul PC: Backup → Importa partita dall’altro computer.');
  }

  async function saveBackup() {
    const matches = [];
    for (const x of A.index) {
      const m = A.match && A.match.id === x.id ? A.match : await Store.get('match:' + x.id, null);
      if (m) matches.push(m);
    }
    const data = { format: 'RV VolleyScout Tablet backup', version: 1, saved: new Date().toISOString(), teams: A.teams, matches };
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const how = await Store.saveFile(`RV_VolleyScout_tablet_${stamp}.json`, JSON.stringify(data), 'application/json', true);
    if (how !== 'cancelled') {
      A.meta.lastBackup = new Date().toISOString();
      await Store.set('meta', A.meta);
      toast('Backup salvato.');
      render();
    }
  }

  async function loadBackup() {
    const f = await Store.pickFile('.json,application/json');
    if (!f) return;
    let data;
    try { data = JSON.parse(f.text); } catch (e) { return toast('Il file non è un backup leggibile.', true); }
    if (!data || data.format !== 'RV VolleyScout Tablet backup') return toast('Il file non è un backup di RV VolleyScout Tablet.', true);
    const ok = await ask('Ripristina backup', `Il backup contiene ${data.matches.length} partite e ${data.teams.length} squadre. Partite e squadre con lo stesso codice vengono sostituite, le altre restano.`, 'Ripristina');
    closeSheet();
    if (!ok) return;
    for (const t of data.teams) { const i = A.teams.findIndex(x => x.id === t.id); if (i >= 0) A.teams[i] = t; else A.teams.push(t); }
    await saveTeams();
    for (const m of data.matches) {
      Engine.upgrade(m);
      await Store.set('match:' + m.id, m);
      const entry = { id: m.id, name: m.name, date: m.date, kind: m.kind, own: m.teams[OWN].name, opp: m.teams[OPP].name, ...Engine.summary(m) };
      const i = A.index.findIndex(x => x.id === m.id);
      if (i >= 0) A.index[i] = entry; else A.index.push(entry);
    }
    A.index.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    await saveIndex();
    toast('Backup ripristinato.');
    render();
  }

  function backupSheet() {
    const last = A.meta.lastBackup ? new Date(A.meta.lastBackup).toLocaleString('it-IT') : 'mai';
    openSheet(`<h2>Backup</h2><p class="hint" style="font-size:15px">Un file con tutte le partite e le squadre di questo tablet. Salvalo su File, Drive o invialo sul PC: serve per non perdere niente e per passare i dati da un tablet all’altro.</p>
      <p class="hint">Ultimo backup: <b>${esc(last)}</b></p>
      <div class="menu"><button class="btn primary" data-act="dobackup">Salva backup</button><button class="btn" data-act="restore">Ripristina da un backup…</button></div>
      <div class="foot"><button class="btn" data-act="close">Chiudi</button></div>`);
  }

  // ------------------------------------------------------------------ chat con il PC
  /* La chat la serve il programma RV VolleyScout del PC (widget Chat panchina, sulla stessa Wi-Fi): qui si
     ricorda il suo indirizzo e si apre la pagina. Non può stare dentro l'app perché il PC parla http e l'app
     è pubblicata in https. */
  function chatAddress(text) {
    let t = String(text || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (!t) return '';
    if (!/:\d+$/.test(t)) t += ':47623';
    return /^[\w.\-]+:\d+$/.test(t) ? 'http://' + t + '/' : '';
  }

  function chatSheet() {
    const host = A.meta.chatHost || '';
    openSheet(`<h2>Chat panchina</h2>
      <p class="hint" style="font-size:15px">Scrivi con chi usa RV VolleyScout sul PC: messaggi, messaggi rapidi e statistiche della partita.
      Tablet e PC devono essere sulla <b>stessa Wi-Fi</b> (va bene anche l’hotspot di un telefono, internet non serve).</p>
      <ol class="hint" style="font-size:15px;padding-left:20px;margin:6px 0 12px">
        <li>Sul PC apri il widget <b>Chat panchina</b> e premi <b>Attiva chat</b>.</li>
        <li>Scrivi qui sotto l’indirizzo che il PC mostra accanto a <b>tablet:</b> (per esempio 192.168.1.5).</li>
        <li>Nella pagina che si apre metti il tuo nome e il <b>codice</b> a 4 cifre del PC.</li></ol>
      <label class="f" for="chathost">Indirizzo del PC</label>
      <input class="in" id="chathost" inputmode="decimal" autocomplete="off" placeholder="Es. 192.168.1.5" value="${esc(host)}">
      <div class="foot"><button class="btn" data-act="close">Chiudi</button><button class="btn primary" data-act="chatopen">Apri la chat</button></div>`);
    setTimeout(() => { const el = document.getElementById('chathost'); if (el && !host) el.focus(); }, 60);
  }

  async function chatOpen() {
    const el = document.getElementById('chathost');
    const url = chatAddress(el ? el.value : A.meta.chatHost);
    if (!url) return toast('Scrivi l’indirizzo del PC, per esempio 192.168.1.5.', true);
    A.meta.chatHost = el ? el.value.trim() : A.meta.chatHost;
    await Store.set('meta', A.meta);
    if (A.match) await saveMatch(true);
    closeSheet();
    // Una finestra a parte: lo scouting resta aperto e ci si torna quando si vuole.
    const win = window.open(url, '_blank');
    if (!win) location.href = url;
  }

  // ------------------------------------------------------------------ comandi
  async function openMatch(id) {
    const m = await Store.get('match:' + id, null);
    if (!m) return toast('Partita non trovata.', true);
    A.match = Engine.upgrade(m); A.undo = []; A.zoneAid = null; A.sel = null; A.statsSide = OWN; A.statsSet = 0;
    const r = Engine.current(m);
    if (!r.lineup && !m.actions.length) return openSetup(true);
    A.view = 'scout';
    render();
  }

  function readNewMatchFields() {
    const nm = A.newMatch;
    document.querySelectorAll('[data-field]').forEach(el => {
      nm[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value;
    });
  }

  async function createMatch() {
    readNewMatchFields();
    const nm = A.newMatch;
    const own = A.teams.find(t => t.id === nm.own);
    if (!own) return toast('Scegli la tua squadra.', true);
    if (!own.players.length) return toast('La squadra non ha giocatrici: aggiungile in Squadre.', true);
    const oppTeam = A.teams.find(t => t.id === nm.opp);
    if (oppTeam && oppTeam.id === own.id) return toast('Scegli due squadre diverse.', true);
    const oppName = oppTeam ? oppTeam.name : (nm.oppName || '').trim() || 'Avversari';
    const name = (nm.name || '').trim() || `${own.name} – ${oppName}`;
    const m = Engine.newMatch({ name, date: nm.date || today(), kind: nm.kind ? 'allenamento' : 'partita', scoutOpp: !!nm.scoutOpp,
      own: { name: own.name, players: own.players }, opp: { name: oppName, players: oppTeam ? oppTeam.players : [] }, firstServe: nm.serve });
    A.match = m;
    await saveMatch(true);
    A.newMatch = null;
    Store.persist();
    openMatch(m.id);
  }

  function readTeamEditor() {
    const t = A.editTeam;
    if (!t) return;
    const name = document.querySelector('[data-tfield=name]');
    if (name) t.name = name.value;
    document.querySelectorAll('[data-p]').forEach(el => { t.players[Number(el.dataset.p)][el.dataset.k] = el.value; });
  }

  function parseList(text) {
    const out = [];
    for (const line of String(text).split(/\r?\n/)) {
      const mm = line.trim().match(/^(\d{1,2})[\s.;,\-–]+(.+)$/);
      if (!mm) continue;
      const parts = mm[2].split(/[\s;,]+/).filter(Boolean);
      const role = ROLES.find(r => r && parts.length > 1 && r.toLowerCase().startsWith(parts[parts.length - 1].toLowerCase().slice(0, 4))) || '';
      if (role) parts.pop();
      out.push({ number: mm[1], surname: parts[0] || '', first_name: parts.slice(1).join(' '), role });
    }
    return out;
  }

  function goScout() {
    A.view = 'scout';
    A.zoneAid = null;
    resetSel();
    render();
  }

  const handlers = {
    home() { closeSheet(); saveMatch(true); A.view = 'home'; A.editTeam = null; render(); },
    teams() { A.view = 'teams'; render(); },
    backup: backupSheet,
    chat() { closeSheet(); chatSheet(); },
    chatopen: chatOpen,
    dobackup() { closeSheet(); saveBackup(); },
    restore() { closeSheet(); loadBackup(); },
    open: el => openMatch(el.dataset.id),
    export: el => { closeSheet(); exportMatchFile(el.dataset.id); },
    async delmatch(el) {
      const x = A.index.find(i => i.id === el.dataset.id);
      if (!x) return;
      const ok = await ask('Elimina partita', `Eliminare «${esc(x.name)}» da questo tablet? Se non l’hai esportata o salvata in un backup, non si può recuperare.`, 'Elimina', true);
      closeSheet();
      if (!ok) return;
      A.index = A.index.filter(i => i.id !== x.id);
      await Store.del('match:' + x.id); await saveIndex();
      render();
    },
    create: createMatch,
    newteam() { A.editTeam = { id: Engine.uid(), name: '', players: [{ number: '', surname: '', first_name: '', role: '' }], isNew: true }; render(); },
    editteam(el) { const t = A.teams.find(x => x.id === el.dataset.id); A.editTeam = JSON.parse(JSON.stringify(t)); render(); },
    addplayer() { readTeamEditor(); A.editTeam.players.push({ number: '', surname: '', first_name: '', role: '' }); render();
      const inputs = document.querySelectorAll('[data-k=number]'); if (inputs.length) inputs[inputs.length - 1].focus(); },
    delplayer(el) { readTeamEditor(); A.editTeam.players.splice(Number(el.dataset.i), 1); render(); },
    pasteplayers() {
      readTeamEditor();
      openSheet(`<h2>Incolla elenco</h2><p class="hint">Una giocatrice per riga: numero, cognome, nome e, se vuoi, ruolo. Es. <b>7 Rossi Anna Opposto</b></p>
        <textarea class="in" id="plist" style="min-height:220px"></textarea>
        <div class="foot"><button class="btn" data-act="close">Annulla</button><button class="btn primary" data-act="plistok">Aggiungi</button></div>`);
    },
    plistok() {
      const add = parseList(document.getElementById('plist').value);
      closeSheet();
      if (!add.length) return toast('Nessuna riga riconosciuta: inizia ogni riga con il numero.', true);
      const t = A.editTeam;
      t.players = t.players.filter(p => p.number || p.surname).concat(add);
      render();
      toast(`${add.length} giocatrici aggiunte.`);
    },
    async saveteam() {
      readTeamEditor();
      const t = A.editTeam;
      t.name = (t.name || '').trim();
      if (!t.name) return toast('Scrivi il nome della squadra.', true);
      const numbers = t.players.map(p => String(p.number).trim()).filter(Boolean);
      if (new Set(numbers).size !== numbers.length) return toast('Due giocatrici hanno lo stesso numero.', true);
      const bad = t.players.find(p => (p.number || p.surname) && !/^\d{1,2}$/.test(String(p.number).trim()));
      if (bad) return toast(`Numero di maglia non valido per ${bad.surname || 'una giocatrice'}: da 0 a 99.`, true);
      const clean = { id: t.id, name: t.name, players: Engine.cleanPlayers(t.players) };
      const i = A.teams.findIndex(x => x.id === t.id);
      if (i >= 0) A.teams[i] = clean; else A.teams.push(clean);
      await saveTeams();
      A.editTeam = null;
      if (A.newMatch && !A.newMatch.own) A.newMatch.own = clean.id;
      toast('Squadra salvata. Le partite già iniziate tengono la rosa di allora.');
      render();
    },
    cancelteam() { A.editTeam = null; render(); },
    async delteam() {
      const ok = await ask('Elimina squadra', `Eliminare «${esc(A.editTeam.name)}»? Le partite già registrate non cambiano.`, 'Elimina', true);
      closeSheet();
      if (!ok) return;
      A.teams = A.teams.filter(x => x.id !== A.editTeam.id); A.editTeam = null;
      await saveTeams(); render();
    },
    sheetyes() { const f = A.sheetDo; A.sheetDo = null; if (f) f(true); },
    sheetno() { const f = A.sheetDo; A.sheetDo = null; closeSheet(); if (f) f(false); },
    close: closeSheet,

    // ---- preparazione del set
    setup() { closeSheet(); openSetup(false); },
    setupback() { A.view = 'scout'; A.setup = null; resetSel(); render(); },
    setuptab(el) { A.setup.tab = el.dataset.v; render(); },
    setserve(el) { A.setup.serve = el.dataset.v; render(); },
    swapsides() { A.setup.ownLeft = !A.setup.ownLeft; render(); },
    setpick: el => setupPick(el.dataset.v),
    setslot(el) {
      const t = A.setup.teams[A.setup.tab];
      const i = Number(el.dataset.v);
      const n = t.lineup[i];
      if (n) { t.lineup[i] = ''; if (t.setterNo === n) t.setterNo = ''; t.liberoFor = t.liberoFor.filter(x => x !== n); if (t.roles) delete t.roles[n]; }
      t.slot = i;
      render();
    },
    setlib() { const t = A.setup.teams[A.setup.tab]; if (t.libero) { t.libero = ''; t.liberoFor = []; t.liberoManual = false; } t.slot = 'L'; render(); },
    setrot(el) {
      const t = A.setup.teams[A.setup.tab];
      t.lineup = DV.rotate(t.lineup, Number(el.dataset.v) > 0 ? 1 : 5);   // ↻ come al cambio palla: chi è in 2 va in 1
      t.slot = nextSlot(t);
      render();
    },
    setclear() { const t = A.setup.teams[A.setup.tab]; t.lineup = ['', '', '', '', '', '']; t.setterNo = ''; t.roles = {}; t.liberoFor = []; t.liberoManual = false; t.slot = 0; render(); },
    setsetter(el) { const t = A.setup.teams[A.setup.tab]; t.setterNo = t.setterNo === el.dataset.v ? '' : el.dataset.v; render(); },
    setlibfor(el) { const t = A.setup.teams[A.setup.tab]; const n = el.dataset.v; t.liberoManual = true; t.liberoFor = t.liberoFor.includes(n) ? t.liberoFor.filter(x => x !== n) : t.liberoFor.concat(n); render(); },
    addoppnums() {
      const nums = (document.getElementById('oppnums').value.match(/\d{1,2}/g) || []);
      if (!nums.length) return toast('Scrivi i numeri separati da spazi.', true);
      const ok = mutate(m => { for (const n of nums) if (!m.teams[OPP].players.some(p => p.number === String(Number(n)))) Engine.addPlayer(m, OPP, { number: n }); });
      if (ok) render();
    },
    setupsave() {
      const su = A.setup;
      const m = A.match;
      const teams = { [OWN]: su.teams[OWN] };
      if (Engine.scouted(m, OPP)) teams[OPP] = su.teams[OPP];
      for (const side of Object.keys(teams)) {
        const t = teams[side];
        if (t.lineup.some(Boolean) && !t.lineup.every(Boolean)) {
          su.tab = side; render();
          return toast(`Completa le sei posizioni di ${m.teams[side].name}, oppure usa Senza formazione.`, true);
        }
      }
      const ok = mutate(mm => Engine.configure(mm, { serve: su.canServe ? su.serve : undefined, ownLeft: su.ownLeft, teams }));
      if (!ok) return;
      const r = Engine.current(A.match);
      if (!r.lineup) toast('Senza formazione: rotazioni e posizioni non vengono seguite.');
      else flash(su.newSet ? `Set ${r.set_no}: si comincia` : 'Formazioni aggiornate');
      A.setup = null;
      goScout();
    },
    setupnone() {
      const su = A.setup;
      for (const side of [OWN, OPP]) { su.teams[side].lineup = ['', '', '', '', '', '']; su.teams[side].setterNo = ''; }
      handlers.setupsave();
    },

    // ---- scouting
    menu: menuSheet,
    pick(el) { pickPlayer(el.dataset.side, el.dataset.v); },
    skill(el) { A.sel.skill = el.dataset.v; A.sel.manual = true; A.sel.manualFor = A.sel.number || ''; if (!['S', 'A'].includes(A.sel.skill)) A.sel.dir = null; render(); },
    type(el) { A.sel.type = el.dataset.v; render(); },
    grade: el => commitGrade(el.dataset.v),
    point(el) {
      const side = el.dataset.v;
      const res = mutate(m => ({ ended: Engine.point(m, side) }));
      if (!res) return;
      A.zoneAid = null;
      flash(`Punto ${A.match.teams[side].name}`);
      resetSel(); render(); afterResult(res);
    },
    serveerr(el) {
      const side = el.dataset.v;
      const res = mutate(m => Engine.serveError(m, side));
      if (!res) return;
      A.zoneAid = null;
      flash(`Battuta sbagliata ${A.match.teams[side].name}`);
      resetSel(); render(); afterResult(res);
    },
    undo() {
      if (!A.undo.length) return;
      A.match = JSON.parse(A.undo.pop());
      A.zoneAid = null;
      saveMatch();
      flash('Annullato');
      resetSel();
      render();
    },
    undopoint() { closeSheet(); handlers.undo(); },
    nextset() { closeSheet(); openSetup(true); },
    zonedone() { A.zoneAid = null; render(); },
    toggledir() { if (mutate(m => { m.settings.directions = !m.settings.directions; })) render(); },
    timeout(el) {
      const side = el.dataset.v;
      const m = A.match;
      if (Engine.timeouts(m, Engine.current(m).set_no, side) >= 2) return toast('Time-out già finiti in questo set.', true);
      if (mutate(mm => Engine.submit(mm, side === OPP ? 'aT' : '*T'))) { flash(`Time-out ${m.teams[side].name}`); render(); }
    },
    rot(el) {
      const side = el.dataset.side;
      if (mutate(m => Engine.rotateTeam(m, side, Number(el.dataset.v)))) { resetSel(); render(); }
    },
    subsheet(el) { A.subPick = { side: el.dataset.v || OWN, out: '', inn: '' }; subSheet(); },
    subout(el) { A.subPick.out = el.dataset.v; subSheet(); },
    subin(el) { A.subPick.inn = el.dataset.v; subSheet(); },
    subsave() {
      const sp = A.subPick;
      const out = sp.out || (document.getElementById('sout') || {}).value || '';
      const inn = sp.inn || (document.getElementById('sin') || {}).value || '';
      if (!/^\d{1,2}$/.test(String(out).trim()) || !/^\d{1,2}$/.test(String(inn).trim())) return toast('Indica chi esce e chi entra.', true);
      const code = `${sp.side === OPP ? 'a' : '*'}c${String(out).trim()}:${String(inn).trim()}`;
      if (mutate(m => Engine.submit(m, code))) { closeSheet(); flash(`Cambio: esce ${out}, entra ${inn}`); resetSel(); render(); }
    },
    swapcourt() { closeSheet(); if (mutate(m => { m.ownLeft = !(m.ownLeft !== false); })) render(); },
    scoresheet() {
      const m = A.match;
      const r = Engine.current(m);
      openSheet(`<h2>Punteggio</h2><p class="hint">Corregge lo scambio in corso. Per chiudere un set prima dei 25 (amichevoli, regole diverse) usa Termina il set.</p>
        <div class="row" style="align-items:flex-end"><div style="flex:1"><label class="f" for="cs">Set</label><input class="in" id="cs" inputmode="numeric" value="${r.set_no}"></div>
        <div style="flex:1"><label class="f" for="ch">${esc(m.teams[OWN].name)}</label><input class="in" id="ch" inputmode="numeric" value="${r.home}"></div>
        <div style="flex:1"><label class="f" for="ca">${esc(m.teams[OPP].name)}</label><input class="in" id="ca" inputmode="numeric" value="${r.away}"></div></div>
        <div class="foot"><button class="btn danger" data-act="endset">Termina il set</button><span style="flex:1"></span><button class="btn" data-act="close">Annulla</button><button class="btn primary" data-act="scoresave">Salva</button></div>`);
    },
    scoresave() {
      const v = id => parseInt(document.getElementById(id).value, 10);
      if (mutate(m => Engine.correctScore(m, v('cs'), v('ch'), v('ca')))) { closeSheet(); resetSel(); render(); }
    },
    endset() {
      closeSheet();
      const res = mutate(m => ({ ended: Engine.endSet(m) }));
      if (res) { resetSel(); render(); afterResult(res); }
    },
    settings() {
      const s = A.match.settings;
      openSheet(`<h2>Impostazioni dello scouting</h2>
        <label class="check"><input type="checkbox" id="setap" ${s.auto_point ? 'checked' : ''}> Punto automatico (ace, attacco o muro vincente, errori)</label>
        <label class="check"><input type="checkbox" id="setcp" ${s.complementary ? 'checked' : ''}> Codici complementari degli avversari (es. battuta # → ricezione = avversaria)</label>
        <label class="check"><input type="checkbox" id="setas" ${s.auto_start ? 'checked' : ''}> Partenza dell’attacco dalla posizione in campo: basta toccare dove cade la palla</label>
        <label class="check"><input type="checkbox" id="setdr" ${s.directions ? 'checked' : ''}> Direzioni precedenti prima di ogni battuta</label>
        <label class="check"><input type="checkbox" id="setop" ${A.match.scoutOpp ? 'checked' : ''}> Rileva anche gli avversari</label>
        <label class="f" for="setrc">Schema di ricezione (5-1)</label>
        <select class="in" id="setrc">${[['3', 'A tre: bande e libero, l’opposto non riceve'], ['4', 'A quattro: riceve anche l’opposto in seconda linea'], ['off', 'Nessuno: giocatrici nelle zone di rotazione']].map(([v, t]) => `<option value="${v}" ${s.reception === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div class="foot"><button class="btn" data-act="close">Annulla</button><button class="btn primary" data-act="setsave">Salva</button></div>`);
    },
    setsave() {
      const v = id => document.getElementById(id).checked;
      const vals = { ap: v('setap'), cp: v('setcp'), as: v('setas'), dr: v('setdr'), op: v('setop') };
      const turnedOn = vals.op && !A.match.scoutOpp;
      const rc = document.getElementById('setrc').value;
      const ok = mutate(m => { Object.assign(m.settings, { auto_point: vals.ap, complementary: vals.cp, auto_start: vals.as, directions: vals.dr, reception: rc }); m.scoutOpp = vals.op; });
      if (!ok) return;
      closeSheet();
      if (turnedOn) { openSetup(false); A.setup.tab = OPP; render(); toast('Inserisci la formazione degli avversari.'); }
      else { resetSel(); render(); }
    },
    stats() { closeSheet(); statsSheet(); },
    statside(el) { A.statsSide = el.dataset.v; statsSheet(); },
    statset(el) { A.statsSet = Number(el.dataset.v); statsSheet(); },
    legend: legendSheet,
    codesheet() { closeSheet(); codeSheet(); },
    allactions() { closeSheet(); allActionsSheet(); },
    editaction: el => editActionSheet(Number(el.dataset.id)),
    easave(el) {
      const id = Number(el.dataset.id);
      const code = document.getElementById('eacode');
      const note = document.getElementById('eanote').value;
      let text = code ? code.value.trim() : undefined;
      const a = A.match.actions.find(x => x.id === id);
      if (text && a && a.team === OPP && !/^a/i.test(text)) text = 'a' + text;
      if (mutate(m => { Engine.updateAction(m, id, text, note); })) { closeSheet(); render(); }
    },
    eadel(el) {
      const id = Number(el.dataset.id);
      closeSheet();
      if (mutate(m => Engine.deleteAction(m, id))) { toast('Azione eliminata. Il punteggio non cambia: correggilo se serve.'); resetSel(); render(); }
    },
    eazones(el) {
      const id = Number(el.dataset.id);
      const a = A.match.actions.find(x => x.id === id);
      closeSheet();
      if (!a || !a.base) return toast('Le zone di questo codice si correggono scrivendo il codice.', true);
      if (mutate(m => Engine.setZones(m, id, '', '', ''))) { A.zoneAid = id; render(); toast('Tocca o trascina sul campo la nuova direzione.'); }
    },
    addpl() {
      const m = A.match;
      closeSheet();
      A.apTeam = A.apTeam || OWN;
      openSheet(`<h2>Aggiungi giocatrice</h2><p class="hint">Vale solo per questa partita. Per le prossime aggiungila anche in Squadre.</p>
        <div class="seg" style="margin-top:6px"><button data-act="apteam" data-v="*" class="${A.apTeam !== OPP ? 'on' : ''}">${esc(m.teams[OWN].name)}</button><button data-act="apteam" data-v="a" class="${A.apTeam === OPP ? 'on' : ''}">${esc(m.teams[OPP].name)}</button></div>
        <div class="row" style="align-items:flex-end"><div style="width:90px"><label class="f" for="apn">Numero</label><input class="in" id="apn" inputmode="numeric" maxlength="2"></div>
        <div style="flex:1"><label class="f" for="aps">Cognome</label><input class="in" id="aps"></div>
        <div style="flex:1"><label class="f" for="apr">Ruolo</label><select class="in" id="apr">${ROLES.map(r => `<option value="${esc(r)}">${esc(r || '—')}</option>`).join('')}</select></div></div>
        <div class="foot"><button class="btn" data-act="close">Annulla</button><button class="btn primary" data-act="apsave">Aggiungi</button></div>`);
    },
    apteam(el) { A.apTeam = el.dataset.v; el.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); },
    apsave() {
      const side = A.apTeam === OPP ? OPP : OWN;
      const p = { number: document.getElementById('apn').value, surname: document.getElementById('aps').value, role: document.getElementById('apr').value };
      const ok = mutate(m => Engine.addPlayer(m, side, p));
      if (ok) { closeSheet(); toast(`Giocatrice ${ok.number} aggiunta.`); render(); }
    },
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !handlers[el.dataset.act]) return;
    if (el.getAttribute('aria-disabled') === 'true' && el.dataset.act === 'grade') {
      const m = A.match;
      toast(A.sel && A.sel.number ? 'Scegli il fondamentale.' : (Engine.expect(m).step === 'reception' ? 'Tocca chi riceve.' : 'Tocca prima la giocatrice.'), true);
      return;
    }
    e.preventDefault();
    handlers[el.dataset.act](el);
  });
  document.addEventListener('submit', e => {
    if (e.target.dataset.form !== 'code') return;
    e.preventDefault();
    const input = document.getElementById('codein');
    const text = input.value.trim();
    if (!text) return;
    const res = mutate(m => Engine.submit(m, text));
    if (!res) { codeSheet(); return; }
    const target = res.action && (res.action.fund === 'Battuta' || res.action.fund === 'Attacco') && !res.action.zEnd ? res.action.id : null;
    A.zoneAid = target;
    const d = describe(res.actions) || text.toUpperCase();
    A.codeLog.unshift(`${text.toUpperCase()} → ${d}`);
    flash(d);
    resetSel();
    render();
    codeSheet();
    afterResult(res);
  });
  document.addEventListener('change', e => {
    if (e.target.dataset.field === 'opp') { readNewMatchFields(); render(); }
    if (e.target.dataset.courtrole && A.setup) setCourtRole(e.target.dataset.courtrole, e.target.value);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$sheet.hidden) closeSheet();
  });

  // ------------------------------------------------------------------ avvio
  load().then(() => {
    render();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  });
  window.RV = { A, handlers, version: VERSION, render };
})();
