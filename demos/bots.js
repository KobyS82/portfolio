// "Watch one night": an animated, made-up run of the night-bot system.
// All words and fake tasks live in demos/bots.json. This file only draws and animates them.
// How it is called: index.html opens a pop-up and runs DEMOS.bots(box, data, {motion}).
// It returns a stop() function that index.html calls when the pop-up closes.
// Board columns (left to right): inbox notes, queue, AI agent (working), needs your review, checked.
(window.DEMOS = window.DEMOS || {}).bots = function (box, D, opt) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => n.toFixed(2);
  const fill = (t, o) => t.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
  const SPEED = opt.motion ? 1 : 0.15;          // reduce-motion visitors get a much faster run with no sliding
  let stopped = false, running = false, timers = [];
  const wait = ms => new Promise(r => { const t = setTimeout(r, ms * SPEED); timers.push(t); });

  // ---- state (start over = fresh copy from the JSON) ----
  let S;
  function fresh() {
    S = {
      inbox: D.inbox.map(x => ({ ...x })),
      queue: D.queue.map(x => ({ ...x })),
      agent: null,
      review: D.review.map(x => ({ ...x })),
      checked: [],
      spent: D.spentBefore, tonight: 0, night: 0,
      cap: S ? S.cap : D.capDefault, sunday: S ? S.sunday : false
    };
  }
  fresh();

  // ---- layout ----
  box.innerHTML = `
    <div class="bd-head"><h2>${esc(D.title)}</h2><p>${esc(D.note)}</p></div>
    <div class="bd-ctl">
      <button class="bd-run solid" type="button"></button>
      <button class="bd-reset" type="button">${esc(D.resetText)}</button>
      <label class="bd-cap">${esc(D.capLabel)} <b></b>
        <input type="range" min="${D.capMin}" max="${D.capMax}" step="0.5" value="${D.capDefault}"></label>
      <label class="bd-sun"><input type="checkbox"> ${esc(D.sundayLabel)}</label>
      <div class="bd-meter"><div class="bd-mtxt">${esc(D.spentLabel)} <b></b></div><div class="bd-bar"><i></i></div></div>
    </div>
    <div class="bd-board">${D.columns.map((c, i) => `<div class="bd-col" data-col="${i}"><h3>${esc(c)}</h3><div class="bd-list"></div></div>`).join('')}</div>
    <div class="bd-foot">
      <ol class="bd-log" aria-live="polite"></ol>
      <div class="bd-guard"><h3>${esc(D.guardTitle)}</h3><ul>${D.guardrails.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>
    </div>
    <p class="bd-real">${esc(D.realLine)}</p>`;
  const $ = s => box.querySelector(s);
  const runBtn = $('.bd-run'), capIn = $('.bd-cap input'), sunIn = $('.bd-sun input'), log = $('.bd-log');
  const lists = [...box.querySelectorAll('.bd-list')];

  // ---- drawing: cards slide from where they were to where they are now (FLIP animation) ----
  function card(t, col) {
    let extra = '';
    if (col === 0) return `<div class="bd-card note ${t.kind}" data-id="n-${esc(t.text)}">${esc(t.text)}</div>`;
    if (col === 1 && t.redo) extra = `<span class="bd-tag">redo</span>`;
    if (col === 2) extra = `<span class="bd-tag work">working</span>`;
    if (col === 3) extra = `<span class="bd-btns"><button type="button" data-ok="${esc(t.id)}">${esc(D.reviewOk)}</button><button type="button" data-redo="${esc(t.id)}">${esc(D.reviewRedo)}</button></span>`;
    const cost = t.cost && col > 1 && col < 4 ? `<span class="bd-cost">$${money(t.cost)}</span>` : '';
    const file = col > 2 ? `<span class="bd-file">${esc(t.file)}</span>` : '';
    return `<div class="bd-card" data-id="${esc(t.id)}"><span class="bd-t">${esc(t.title)}</span>${cost || file ? `<span class="bd-meta">${cost}${file}</span>` : ''}${extra}</div>`;
  }
  function draw() {
    const colOf = el => lists.indexOf(el.parentElement);
    const before = new Map([...box.querySelectorAll('.bd-card')].map(el => [el.dataset.id, { r: el.getBoundingClientRect(), col: colOf(el) }]));
    const cols = [S.inbox, S.queue, S.agent ? [S.agent] : [], S.review, S.checked];
    lists.forEach((l, i) => { l.innerHTML = cols[i].map(t => card(t, i)).join('') || '<div class="bd-empty">-</div>'; });
    // a card that just arrived in a box scrolls into view inside that box (the box itself never changes size)
    box.querySelectorAll('.bd-card').forEach(el => { const b = before.get(el.dataset.id); if (!b || b.col !== colOf(el)) { const l = el.parentElement; l.scrollTop = Math.max(0, el.offsetTop - l.clientHeight + el.offsetHeight + 8); } });
    if (opt.motion) box.querySelectorAll('.bd-card').forEach(el => {
      const r0 = before.get(el.dataset.id)?.r, r1 = el.getBoundingClientRect();
      if (!r0) { el.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'ease-out' }); return; }
      const dx = r1.left - r0.left, dy = r1.top - r0.top;
      if (Math.abs(dx) + Math.abs(dy) < 2) return;
      if (Math.abs(dx) < 2) { el.animate([{ transform: `translateY(${-dy}px)` }, { transform: 'none' }], { duration: 450, easing: 'ease-out' }); return; }   // same box: just slide
      // Moving to another box: the boxes scroll, so they would clip the card. Fly a floating copy over the board instead.
      const g = el.cloneNode(true);
      Object.assign(g.style, { position: 'fixed', left: r0.left + 'px', top: r0.top + 'px', width: r0.width + 'px', margin: 0, zIndex: 5, pointerEvents: 'none', boxShadow: '0 18px 40px -12px rgba(0,0,0,.7)' });
      box.append(g); el.style.visibility = 'hidden';
      g.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px)` }], { duration: 650, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => { g.remove(); el.style.visibility = ''; };
    });
    // meter + controls
    const over = S.spent >= S.cap;
    $('.bd-cap b').textContent = '$' + money(S.cap);
    $('.bd-mtxt b').textContent = `$${money(S.spent)} of $${money(S.cap)}`;
    $('.bd-bar i').style.width = Math.min(100, S.spent / S.cap * 100) + '%';
    $('.bd-meter').classList.toggle('over', over);
    runBtn.textContent = running ? D.runningText : S.night ? D.againText : D.runText;
    runBtn.disabled = running;
    box.querySelectorAll('.bd-btns button').forEach(b => b.disabled = running);
    capIn.disabled = sunIn.disabled = running;
  }
  function say(text, cls) {
    const li = document.createElement('li'); li.textContent = text; if (cls) li.className = cls;
    log.append(li); log.scrollTop = log.scrollHeight;
  }

  // ---- one night ----
  async function night() {
    running = true; S.night++; S.tonight = 0; let made = 0; log.innerHTML = ''; draw();
    say(D.lines.start); await wait(700);
    if (S.inbox.length) {
      say(D.lines.inbox); await wait(700);
      while (S.inbox.length) {
        const n = S.inbox.shift();
        if (n.kind === 'did') {
          const i = S.review.findIndex(t => t.id === n.task);
          if (i > -1) { const [t] = S.review.splice(i, 1); S.checked.push(t); say(fill(D.lines.did, t)); }
        } else if (n.kind === 'new') { S.queue.push({ ...n.task }); say(fill(D.lines.new, n.task)); }
        draw(); if (stopped) return; await wait(900);
      }
    }
    if (S.sunday && S.queue.length > 1) {
      S.queue.sort((a, b) => (a.redo ? -1 : 0) - (b.redo ? -1 : 0) || a.rank - b.rank);
      S.spent += D.plannerCost; S.tonight += D.plannerCost;
      say(fill(D.lines.planner, { cost: money(D.plannerCost) })); draw(); if (stopped) return; await wait(1100);
    }
    for (let k = 0; k < D.tasksPerNight; k++) {
      if (!S.queue.length) { say(D.lines.empty); break; }
      if (S.spent >= S.cap) { say(D.lines.cap, 'warn'); break; }        // checked BEFORE each task, like the real runner
      S.agent = S.queue.shift(); say(fill(D.lines.pick, S.agent)); draw(); if (stopped) return;
      await wait(1500);
      const t = S.agent; S.agent = null; delete t.redo;
      S.spent += t.cost; S.tonight += t.cost; S.review.push(t); made++;
      say(fill(D.lines.done, { file: t.file, cost: money(t.cost) })); draw(); if (stopped) return;
      await wait(700);
    }
    say(fill(D.lines.morning, { n: made, cost: money(S.tonight) }), 'good');
    running = false; draw();
  }

  // ---- controls ----
  runBtn.onclick = () => { if (!running) night(); };
  $('.bd-reset').onclick = () => { if (running) return; fresh(); log.innerHTML = ''; draw(); };
  capIn.oninput = () => { S.cap = +capIn.value; draw(); };
  sunIn.onchange = () => { S.sunday = sunIn.checked; };
  box.onclick = e => {
    const ok = e.target.closest('[data-ok]'), redo = e.target.closest('[data-redo]');
    if (running || (!ok && !redo)) return;
    const id = (ok || redo).dataset[ok ? 'ok' : 'redo'], i = S.review.findIndex(t => t.id === id);
    if (i < 0) return;
    const [t] = S.review.splice(i, 1);
    if (ok) { S.checked.push(t); say(fill(D.lines.ok, t)); } else { t.redo = true; S.queue.unshift(t); say(fill(D.lines.redo, t)); }
    draw();
  };
  draw();
  return () => { stopped = true; timers.forEach(clearTimeout); };
};
