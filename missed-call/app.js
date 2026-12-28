import { fill, newMemory, onMissedCall, onText, onOwnerReply, textParts, missedMath } from './rules.js';

const VOICEMAIL_SHARE = 0.15;
const CALLER_DIGITS = '5125550134';
const QUICK_RING_MS = 1300;
const PING_MS = 4200;
const LOG_LINES = 3;
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const HANDSET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h3l1.5 4.5-2.2 1.7a12 12 0 0 0 5.5 5.5l1.7-2.2L21 14v3a3 3 0 0 1-3 3A15 15 0 0 1 4 6a3 3 0 0 1 3-3z"/></svg>';
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21 22 12 3 3v7l12 2-12 2z"/></svg>';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dollars = (n) => '$' + n.toLocaleString('en-US');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const callerNumber = CALLER_DIGITS.replace(/(\d{3})(\d{3})(\d{4})/, '($1) $2-$3');

const words = await fetch('words.json', { cache: 'no-store' }).then((r) => {
  if (!r.ok) throw new Error(`words.json: ${r.status}`);
  return r.json();
}).catch((error) => {
  $('failed').hidden = false;
  throw error;
});

const params = new URLSearchParams(location.search);
const askedKind = params.get('kind') ?? '';
const state = {
  kind: Object.hasOwn(words.kinds, askedKind) ? askedKind : words.startKind,
  name: (params.get('shop') ?? '').trim().slice(0, 28),
  open: true,
  tone: 'warm',
  edited: { open: null, closed: null },
  sound: false,
};
let run = 0;
let sim;

function shop() {
  const kind = words.kinds[state.kind];
  const base = { ...kind, shop: state.name || kind.name };
  return {
    ...base,
    openText: state.edited.open ?? fill(words.tones[state.tone].open, base),
    closedText: state.edited.closed ?? fill(words.tones[state.tone].closed, base),
  };
}

function hourOf(label) {
  const [, digits, half] = label.match(/^(\d+)(am|pm)$/);
  return (Number(digits) % 12) + (half === 'pm' ? 12 : 0);
}

function startTime() {
  const s = shop();
  return state.open ? (hourOf(s.opens) + 2) * HOUR + 14 * MINUTE : Math.max(hourOf(s.closes) + 1, 20) * HOUR + 40 * MINUTE;
}

function clock(at) {
  const minutes = Math.floor(at / MINUTE) % 1440;
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

function reset() {
  run += 1;
  clearTimeout(sim?.pingTimer);
  sim = { memory: newMemory(), now: startTime(), caller: 'contact', owner: 'list', thread: [], lead: null, leadIsNew: false, log: [], ping: null, fresh: null, hidden: false, busy: false, badge: 0 };
}

function paint(box, html) {
  const active = box.contains(document.activeElement) ? document.activeElement : null;
  const typed = [...box.querySelectorAll('input')].map((input) => [input.id, input.value]);
  const focus = active && { id: active.id, start: active.selectionStart, end: active.selectionEnd };
  const scrolled = box.querySelector('.leads')?.scrollTop ?? 0;
  box.innerHTML = html;
  for (const [id, value] of typed) if ($(id)) $(id).value = value;
  if (focus) {
    const same = focus.id ? $(focus.id) : null;
    const target = same && !same.disabled ? same : $('stage');
    target.focus({ preventScroll: true });
    if (target.matches('input')) target.setSelectionRange(focus.start, focus.end);
  }
  const thread = box.querySelector('.thread');
  if (thread) thread.scrollTop = thread.scrollHeight;
  const leads = box.querySelector('.leads');
  if (leads) leads.scrollTop = scrolled;
}

const statusBar = () => `<div class="bar"><span>${clock(sim.now)}</span><i></i></div>`;

function callerScreen() {
  const s = shop();
  const face = `<span class="face" aria-hidden="true">${esc([...s.shop][0].toUpperCase())}</span><b>${esc(s.shop)}</b>`;
  if (sim.caller === 'contact') {
    return `${statusBar()}<div class="dial">${face}<span>${state.open ? `Open until ${s.closes}` : `Closed. Opens at ${s.opens}`}</span><button class="round" id="dial" type="button" data-do="call" aria-label="Call ${esc(s.shop)}">${HANDSET}</button></div>`;
  }
  if (sim.caller === 'calling') {
    return `<div class="screen dark">${statusBar()}<div class="dial">${face}<span>Ringing...</span><span class="round no">${HANDSET}</span></div></div>`;
  }
  const bubbles = sim.thread.map((m, i) => {
    const look = { note: 'note', caller: 'out', shop: 'in' }[m.by];
    return `<p class="${look}${i === sim.fresh ? ' fresh' : ''}">${esc(m.text)}</p>`;
  }).join('');
  const used = sim.thread.filter((m) => m.by === 'caller').map((m) => m.text);
  const chips = [...s.replies, 'STOP'].filter((r) => !used.includes(r));
  const locked = sim.busy ? ' disabled' : '';
  const canText = sim.thread.some((m) => m.by === 'shop');
  return `${statusBar()}<div class="top"><b>${esc(s.shop)}</b><button id="redial" type="button" data-do="call" aria-label="Call again"${locked}>${HANDSET}</button></div>
    <div class="thread" tabindex="0" role="group" aria-label="Text messages">${bubbles}</div>
    ${canText ? `<div class="quick">${chips.map((c, i) => `<button id="say-${i}" type="button" data-say="${esc(c)}"${locked}>${esc(c)}</button>`).join('')}</div>
    <form class="send"><input id="caller-text" type="text" maxlength="160" autocomplete="off" aria-label="Text the shop as the caller" placeholder="Text back"><button type="submit" id="caller-send" aria-label="Send">${ARROW}</button></form>` : ''}`;
}

const STATES = {
  texted: ['Texted back', ''],
  again: ['Called twice', 'hot'],
  waiting: ['Waiting on you', 'wait'],
  urgent: ['Urgent', 'hot'],
  stopped: ['Said STOP, call only', ''],
  called: ['Called again', ''],
  hidden: ['Hidden number', ''],
  answered: ['You answered', ''],
  won: ['Booked', 'won'],
};
const NEEDS_OWNER = ['again', 'waiting', 'urgent'];

function leadCard() {
  const { lead } = sim;
  if (!lead) return '';
  const [label, look] = STATES[lead.state];
  const optedOut = sim.memory.callers[CALLER_DIGITS]?.stopped;
  const canReply = lead.said && !sim.hidden && !optedOut && lead.state !== 'won';
  const replies = shop().ownerReplies.filter((r) => r !== lead.mine);
  const finished = sim.hidden || lead.state === 'won';
  return `<article class="leadcard${sim.leadIsNew ? ' fresh' : ''}"><header><b>${sim.hidden ? 'No number shown' : callerNumber}</b><time>${clock(lead.at)}</time></header>
    <span class="state ${look}">${label}</span>
    ${lead.said ? `<q>${esc(lead.said)}</q>` : ''}
    ${lead.mine ? `<span class="mine">You: ${esc(lead.mine)}</span>` : ''}
    ${canReply ? `<div class="quick">${replies.map((r, i) => `<button id="answer-${i}" type="button" data-answer="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
    ${finished ? '' : '<div class="acts"><button id="callback" type="button" data-do="callback">Call back</button><button id="booked" type="button" data-do="booked">Booked</button></div>'}</article>`;
}

function ownerScreen() {
  const s = shop();
  if (sim.owner === 'ringing') {
    const scene = state.open ? s.scene : `${s.owner} is off the clock`;
    return `<div class="screen dark">${statusBar()}<div class="dial"><span class="face" aria-hidden="true">?</span><b>${sim.hidden ? 'No caller ID' : callerNumber}</b><span>${esc(scene)}.<br>Nobody can pick up.</span></div></div>`;
  }
  const waiting = sim.lead && NEEDS_OWNER.includes(sim.lead.state);
  const booked = sim.lead?.state === 'won';
  const headline = waiting ? '1 waiting on you' : booked ? 'Booked. Nice one!' : 'Nobody waiting';
  const alert = sim.ping ? `<div class="ping${sim.ping.loud ? ' loud' : ''}${sim.ping.shown ? '' : ' fresh'}"><b>${esc(sim.ping.title)}</b><span>${esc(sim.ping.text)}</span></div>` : '';
  return `<div class="screen desk"><div class="head">${statusBar()}<p>${headline}</p></div>${alert}<div class="leads" tabindex="0" role="group" aria-label="Your missed calls">${leadCard()}
    <article class="leadcard"><header><b>${esc(s.earlier.name)}</b><time>${s.earlier.at}</time></header><span class="state won">Booked</span><q>${esc(s.earlier.need)}</q></article></div></div>`;
}

function draw() {
  paint($('caller'), callerScreen());
  paint($('owner'), ownerScreen());
  $('stage').classList.toggle('ringing', sim.owner === 'ringing');
  $('call').disabled = sim.busy;
  $('call').querySelector('span').textContent = sim.busy ? 'Calling...' : sim.thread.length ? 'Call again' : 'Call the shop';
  $('badge').hidden = !sim.badge;
  $('badge').textContent = sim.badge;
  for (const button of document.querySelectorAll('#tries button, #try-words')) button.disabled = sim.busy;
  $('log').innerHTML = sim.log.length
    ? sim.log.slice(-LOG_LINES).map((l) => `<li><time>${clock(l.at)}</time><span>${esc(l.text)}</span></li>`).join('')
    : '<li class="idle">Press Call the shop. Each step shows up here with the reason for it.</li>';
  sim.fresh = null;
  sim.leadIsNew = false;
  if (sim.ping) sim.ping.shown = true;
}

function note(text) {
  sim.log.push({ at: sim.now, text });
}

function add(by, text) {
  sim.thread.push({ by, text });
  sim.fresh = sim.thread.length - 1;
}

const onlyCallerShows = () => getComputedStyle($('pane-owner')).display === 'none';

function ping(title, text, loud) {
  const mine = sim;
  clearTimeout(mine.pingTimer);
  mine.ping = { title, text, loud, shown: false };
  if (onlyCallerShows()) mine.badge += 1;
  mine.pingTimer = setTimeout(() => {
    mine.ping = null;
    if (sim === mine && mine.owner === 'list') draw();
  }, PING_MS);
  if (state.sound) beep(loud ? [880, 1175, 880, 1175] : [784, 1047], 0.09);
}

let audio;
function beep(notes, length) {
  audio ??= new AudioContext();
  audio.resume();
  notes.forEach((frequency, i) => {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const from = audio.currentTime + i * length;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.12, from);
    volume.gain.exponentialRampToValueAtTime(0.001, from + length);
    tone.connect(volume).connect(audio.destination);
    tone.start(from);
    tone.stop(from + length);
  });
}

async function ring(ms, mine) {
  const until = performance.now() + ms;
  while (performance.now() < until && mine === run) {
    if (state.sound) beep([440, 554, 440, 554, 440, 554, 440, 554], 0.08);
    await wait(Math.min(1600, Math.max(0, until - performance.now())));
  }
}

function show(which) {
  document.querySelector('.front').dataset.show = which;
  $('tab-caller').setAttribute('aria-pressed', which === 'caller');
  $('tab-owner').setAttribute('aria-pressed', which === 'owner');
  if (which === 'owner') sim.badge = 0;
}

const PINGS = {
  texted: ['Missed call', 'We texted them for you.'],
  again: ['They called again', 'No second text. Worth a call back.'],
  called: ['Missed call', 'They said STOP, so no text was sent.'],
  hidden: ['Hidden number called', 'There was no number to text.'],
};

async function call({ hidden = false, quick = false } = {}) {
  if (sim.busy) return false;
  const mine = run;
  const hurry = quick || calm.matches;
  sim.busy = true;
  sim.hidden = hidden;
  sim.now += MINUTE;
  sim.caller = 'calling';
  sim.owner = 'ringing';
  sim.ping = null;
  show('caller');
  draw();
  await ring(hurry ? QUICK_RING_MS : words.ringSeconds * 1000, mine);
  if (mine !== run) return false;
  const result = onMissedCall(sim.memory, { from: hidden ? null : CALLER_DIGITS, at: sim.now, open: state.open }, shop(), words);
  sim.caller = 'thread';
  sim.owner = 'list';
  add('note', hidden ? 'You called with a hidden number. No answer.' : 'You called. No answer.');
  draw();
  await wait(hurry ? 500 : words.textDelaySeconds * 1000);
  if (mine !== run) return false;
  for (const text of result.texts) add('shop', text);
  sim.leadIsNew = !sim.lead;
  sim.lead = { ...sim.lead, at: sim.now, state: result.lead };
  ping(...PINGS[result.lead], result.alert === 'loud');
  note(result.why);
  sim.busy = false;
  draw();
  return true;
}

function say(body) {
  const text = body.trim();
  if (!text || sim.busy || sim.caller !== 'thread') return;
  const mine = run;
  sim.now += MINUTE;
  add('caller', text);
  const result = onText(sim.memory, { from: CALLER_DIGITS, body: text }, shop(), words);
  sim.lead = { ...sim.lead, said: text, at: sim.now, state: result.lead === 'same' ? sim.lead.state : result.lead };
  note(result.why);
  if (result.alert !== 'none') ping(result.alert === 'loud' ? 'Urgent message' : 'They wrote back', text, result.alert === 'loud');
  draw();
  if (!result.texts.length) return;
  setTimeout(() => {
    if (mine !== run) return;
    for (const reply of result.texts) add('shop', reply);
    draw();
  }, 900);
}

function answer(text) {
  const result = onOwnerReply(sim.memory, CALLER_DIGITS);
  if (result.allowed) {
    sim.now += MINUTE;
    add('shop', text);
    sim.lead = { ...sim.lead, mine: text, state: 'answered' };
  }
  note(result.why);
  draw();
}

function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('toast').hidden = true; }, 3200);
}

const ACTIONS = {
  call: () => call(),
  callback() {
    note(`${shop().owner} taps once and their phone rings. No number to look up.`);
    toast('In the real thing, this dials them.');
    if (sim.lead.state !== 'stopped') sim.lead = { ...sim.lead, state: 'answered' };
    draw();
  },
  booked() {
    sim.lead = { ...sim.lead, state: 'won' };
    note('Booked. That one started as a missed call.');
    draw();
  },
};

function fitSign() {
  const label = $('sign');
  const board = label.parentElement;
  label.style.fontSize = '40px';
  const widest = 40 * (board.clientWidth - 44) / label.offsetWidth;
  label.style.fontSize = `${Math.min(board.clientHeight * 0.6, widest)}px`;
}

function drawTexts() {
  const s = shop();
  for (const which of ['open', 'closed']) {
    const text = s[`${which}Text`];
    const box = $(`text-${which}`);
    if (box !== document.activeElement) box.value = text;
    const parts = textParts(text);
    const tips = [];
    if (!box.value.trim()) tips.push('Empty, so the style you picked is used instead.');
    else {
      tips.push(`${text.length} characters, sent as ${parts === 1 ? 'one text' : `${parts} joined texts`}.`);
      if (!/\bstop\b/i.test(text)) tips.push('Keep the STOP line, people need a way out.');
      if (!text.toLowerCase().includes(s.shop.toLowerCase())) tips.push("Say your shop's name, so they know who it is.");
    }
    $(`count-${which}`).textContent = tips.join(' ');
  }
}

function drawMath() {
  const perWeek = Number($('per-week').value);
  const worth = Number($('worth').value);
  const m = missedMath({ perWeek, worth, voicemailShare: VOICEMAIL_SHARE });
  $('per-week-out').textContent = perWeek;
  $('worth-label').textContent = `What ${words.kinds[state.kind].jobLabel} brings in`;
  $('worth-out').textContent = dollars(worth);
  $('silent').textContent = `That's about ${m.perMonth} missed calls a month. Around ${m.silent} of them say nothing.`;
  $('calls').className = m.perMonth > 60 ? 'calls many' : 'calls';
  $('calls').innerHTML = Array.from({ length: m.perMonth }, (_, i) => `<i${i < m.perMonth - m.silent ? ' class="voice"' : ''}></i>`).join('');
  $('back').innerHTML = `Win back just one a month and that's <b>${dollars(m.oneBackYear)}</b> a year.`;
}

function dress() {
  const s = shop();
  document.body.dataset.kind = state.kind;
  document.body.dataset.open = state.open;
  $('shop-name').placeholder = words.kinds[state.kind].name;
  $('sign').textContent = s.shop;
  $('end-name').textContent = s.shop;
  $('plate').textContent = state.open ? 'Open' : 'Closed';
  $('flip').textContent = state.open ? 'Try it after closing' : 'Open the shop again';
  const untouched = state.edited.open === null && state.edited.closed === null;
  for (const b of $('kinds').children) b.setAttribute('aria-pressed', b.dataset.kind === state.kind);
  for (const b of $('tones').children) b.setAttribute('aria-pressed', b.dataset.tone === state.tone && untouched);
  fitSign();
  document.fonts.load(`40px ${getComputedStyle(document.body).getPropertyValue('--sign')}`, s.shop).then(fitSign);
  drawTexts();
  drawMath();
}

function restart() {
  reset();
  dress();
  draw();
}

function goToStage() {
  $('stage').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
  $('stage').focus({ preventScroll: true });
}

async function pause() {
  const mine = run;
  await wait(calm.matches ? 600 : 2200);
  return mine === run;
}

function peekAtOwner() {
  show('owner');
  draw();
}

const quickCall = (options) => call({ quick: true, ...options });
const TRIES = [
  {
    title: 'Call twice in a row', button: 'Call twice',
    text: 'They get one text, not two. You get a louder nudge, because someone really wants you.',
    async go() { if (await quickCall() && await pause() && await quickCall() && await pause()) peekAtOwner(); },
  },
  {
    title: 'Say STOP', button: 'Send STOP, then call',
    text: 'One polite confirmation, then silence for good. Even if they call again.',
    async go() {
      if (!await quickCall() || !await pause()) return;
      say('STOP');
      if (await pause()) await quickCall();
    },
  },
  {
    title: 'Have an emergency', button: 'Send something urgent',
    text: 'You pick the words that matter in your trade. When one shows up, that caller jumps the line.',
    async go() {
      if (!await quickCall() || !await pause()) return;
      say(shop().replies.at(-1));
      if (await pause()) peekAtOwner();
    },
  },
  {
    title: 'Call after closing', button: 'Call at night',
    text: 'They hear when you open, so they have a reason to wait instead of calling the next shop.',
    async go() {
      state.open = false;
      restart();
      await quickCall();
    },
  },
  {
    title: 'Hide your number', button: 'Call with no caller ID',
    text: "There is nothing to text, so it doesn't pretend. You still see that somebody called.",
    async go() { if (await quickCall({ hidden: true }) && await pause()) peekAtOwner(); },
  },
  {
    title: 'Start chatting', button: 'Have a short chat',
    text: 'Once you two are talking, the automatic answers get out of the way.',
    async go() {
      if (!await quickCall() || !await pause()) return;
      say(shop().replies[1]);
      if (!await pause()) return;
      answer(shop().ownerReplies[1]);
      if (await pause()) say('Perfect, thank you!');
    },
  },
];

function build() {
  $('kinds').innerHTML = Object.entries(words.kinds).map(([id, k]) => `<button type="button" data-kind="${id}">${esc(k.label)}</button>`).join('');
  $('tones').innerHTML = Object.entries(words.tones).map(([id, t]) => `<button type="button" data-tone="${id}"><b>${esc(t.label)}</b><span>${esc(t.line)}</span></button>`).join('');
  $('tries').innerHTML = TRIES.map((t, i) => `<li><b>${esc(t.title)}</b><p>${esc(t.text)}</p><button type="button" data-try="${i}">${esc(t.button)}</button></li>`).join('');
  $('home').textContent = words.home.text;
  $('home').href = words.home.url;
  $('contact').textContent = words.contact.text;
  $('contact').href = words.contact.url;
  $('shop-name').value = state.name;
  $('worth').value = words.kinds[state.kind].job;
  $('share').hidden = self !== top;
}

$('stage').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.do) ACTIONS[button.dataset.do]();
  else if (button.dataset.say) say(button.dataset.say);
  else if (button.dataset.answer) answer(button.dataset.answer);
});
$('stage').addEventListener('submit', (event) => {
  event.preventDefault();
  if (sim.busy) return;
  const input = $('caller-text');
  const text = input.value;
  input.value = '';
  say(text);
});
for (const which of ['caller', 'owner']) {
  $(`tab-${which}`).addEventListener('click', () => {
    show(which);
    draw();
  });
}
$('maker').addEventListener('submit', (event) => {
  event.preventDefault();
  goToStage();
  call();
});
$('shop-name').addEventListener('input', (event) => {
  state.name = event.target.value.trim();
  restart();
});
$('kinds').addEventListener('click', (event) => {
  const kind = event.target.closest('button')?.dataset.kind;
  if (!kind || kind === state.kind) return;
  state.kind = kind;
  state.edited = { open: null, closed: null };
  $('worth').value = words.kinds[kind].job;
  restart();
});
$('flip').addEventListener('click', () => {
  state.open = !state.open;
  restart();
});
$('tones').addEventListener('click', (event) => {
  const tone = event.target.closest('button')?.dataset.tone;
  if (!tone) return;
  state.tone = tone;
  state.edited = { open: null, closed: null };
  dress();
});
for (const which of ['open', 'closed']) {
  $(`text-${which}`).addEventListener('input', (event) => {
    state.edited[which] = event.target.value.trim() ? event.target.value : null;
    dress();
  });
  $(`text-${which}`).addEventListener('blur', () => setTimeout(drawTexts));
}
$('try-words').addEventListener('click', () => {
  reset();
  goToStage();
  quickCall();
});
$('tries').addEventListener('click', (event) => {
  const index = event.target.closest('button')?.dataset.try;
  if (index === undefined || sim.busy) return;
  state.open = true;
  restart();
  goToStage();
  TRIES[index].go();
});
for (const id of ['per-week', 'worth']) $(id).addEventListener('input', drawMath);
$('again').addEventListener('click', () => {
  restart();
  $('top').scrollIntoView();
  $('shop-name').focus({ preventScroll: true });
});
$('sound').addEventListener('click', () => {
  state.sound = !state.sound;
  $('sound').setAttribute('aria-pressed', state.sound);
  $('sound').textContent = state.sound ? 'Turn the ringer off' : 'Turn the ringer on';
  if (state.sound) beep([784, 1047], 0.09);
});
$('share').addEventListener('click', async () => {
  const link = new URL(location.pathname, location.origin);
  link.searchParams.set('kind', state.kind);
  if (state.name) link.searchParams.set('shop', state.name);
  try {
    await navigator.clipboard.writeText(link.href);
    toast('Link copied. It opens with this shop on the sign.');
  } catch {
    history.replaceState(null, '', link);
    toast('Your browser blocked copying, so the link is in the address bar.');
  }
});

build();
restart();
new ResizeObserver(fitSign).observe($('sign').parentElement);
