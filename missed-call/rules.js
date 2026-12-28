const HOUR = 3600000;

export function fill(text, shop) {
  return text.replace(/\{(\w+)\}/g, (whole, key) => shop[key] ?? whole).replace(/ {2,}/g, ' ').trim();
}

export function newMemory() {
  return { callers: {} };
}

function callerIn(memory, from) {
  return memory.callers[from] ??= { lastAutoText: null, stopped: false, answered: false, calls: 0 };
}

function normalize(body) {
  return body.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
}

const isCommand = (body, words) => words.some((word) => normalize(word) === body);
const mentions = (body, words) => words.some((word) => ` ${body} `.includes(` ${normalize(word)} `));

export function onMissedCall(memory, { from, at, open }, shop, words) {
  if (!from) {
    return { texts: [], alert: 'normal', lead: 'hidden', why: 'Hidden number, so there is nowhere to text. You still see that someone called.' };
  }
  const caller = callerIn(memory, from);
  caller.calls += 1;
  if (caller.stopped) {
    return { texts: [], alert: 'normal', lead: 'called', why: 'They said STOP earlier, so nothing was texted. You still see the call.' };
  }
  const quiet = words.rules.quietHoursBetweenTexts * HOUR;
  if (caller.lastAutoText !== null && at - caller.lastAutoText < quiet) {
    return { texts: [], alert: 'loud', lead: 'again', why: `Second call within ${words.rules.quietHoursBetweenTexts} hours. No repeat text, but you get a louder nudge.` };
  }
  caller.lastAutoText = at;
  caller.answered = false;
  return {
    texts: [fill(open ? shop.openText : shop.closedText, shop)],
    alert: 'normal',
    lead: 'texted',
    why: open ? 'Missed while you were open, so they got your busy text.' : 'Missed after closing, so they got your closed text with your opening time.',
  };
}

export function onText(memory, { from, body }, shop, words) {
  const caller = callerIn(memory, from);
  const said = normalize(body);
  const answer = (key) => fill(words.answers[key], shop);
  if (isCommand(said, words.rules.stopWords)) {
    if (caller.stopped) return { texts: [], alert: 'none', lead: 'stopped', why: 'Already opted out. Nothing more is sent.' };
    caller.stopped = true;
    return { texts: [answer('stopped')], alert: 'none', lead: 'stopped', why: 'They said STOP. One confirmation, then silence for good.' };
  }
  if (isCommand(said, words.rules.startWords)) {
    if (!caller.stopped) return { texts: [], alert: 'none', lead: 'same', why: 'They were never opted out, so nothing changed.' };
    caller.stopped = false;
    return { texts: [answer('started')], alert: 'none', lead: 'texted', why: 'They said START, so texts are allowed again.' };
  }
  if (caller.stopped) {
    return { texts: [], alert: 'normal', lead: 'waiting', why: 'They opted out, so no automatic answer. You still see what they wrote.' };
  }
  if (isCommand(said, words.rules.helpWords)) {
    return { texts: [answer('help')], alert: 'none', lead: 'same', why: 'They asked for HELP, so they got the standard answer.' };
  }
  if (mentions(said, shop.urgent)) {
    const first = !caller.answered;
    caller.answered = true;
    return { texts: first ? [answer('urgent')] : [], alert: 'loud', lead: 'urgent', why: 'It spotted one of your urgent words and moved this caller to the top.' };
  }
  if (caller.answered) {
    return { texts: [], alert: 'normal', lead: 'waiting', why: 'You two are talking now, so the automatic answers stay out of it.' };
  }
  caller.answered = true;
  return { texts: [answer('gotIt')], alert: 'normal', lead: 'waiting', why: 'First reply: one short thank-you, then it is your conversation.' };
}

export function onOwnerReply(memory, from) {
  const caller = callerIn(memory, from);
  if (caller.stopped) return { allowed: false, why: 'They said STOP, so this can only be a phone call.' };
  caller.answered = true;
  return { allowed: true, why: 'You answered from your own list. They see it in the same text thread.' };
}

const GSM = /^[\n\r A-Za-z0-9@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/;

export function textParts(text) {
  const plain = GSM.test(text);
  const single = plain ? 160 : 70;
  const joined = plain ? 153 : 67;
  return text.length <= single ? 1 : Math.ceil(text.length / joined);
}

export function missedMath({ perWeek, worth, voicemailShare }) {
  const perMonth = Math.round(perWeek * 52 / 12);
  return { perMonth, silent: Math.round(perMonth * (1 - voicemailShare)), oneBack: worth, oneBackYear: worth * 12 };
}
