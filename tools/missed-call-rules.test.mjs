import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fill, newMemory, onMissedCall, onText, onOwnerReply, textParts, missedMath } from '../missed-call/rules.js';

const words = JSON.parse(readFileSync(new URL('../missed-call/words.json', import.meta.url), 'utf8'));
const HOUR = 3600000;
const from = 'caller-1';
const shopOf = (kind, tone = 'warm') => {
  const k = words.kinds[kind];
  return { ...k, shop: k.name, openText: words.tones[tone].open, closedText: words.tones[tone].closed };
};
const shop = shopOf('repair');
const call = (m, at = 0, open = true, who = from) => onMissedCall(m, { from: who, at, open }, shop, words);
const say = (m, body) => onText(m, { from, body }, shop, words);

test('a missed call gets one text naming the shop, with a way out', () => {
  const r = call(newMemory());
  assert.equal(r.texts.length, 1);
  assert.match(r.texts[0], /Blue Door Plumbing/);
  assert.match(r.texts[0], /STOP/);
});
test('after closing they hear when you open', () => {
  assert.match(call(newMemory(), 0, false).texts[0], /closed.*8am/);
});
test('calling twice does not text twice, and nudges louder', () => {
  const m = newMemory();
  call(m, 0);
  const r = call(m, HOUR);
  assert.deepEqual(r.texts, []);
  assert.equal(r.alert, 'loud');
  assert.equal(call(m, 24 * HOUR).texts.length, 1);
});
test('STOP in any spelling is confirmed once, then silence', () => {
  for (const body of ['STOP', 'stop.', ' Stop! ', 'Unsubscribe', 'opt out', 'opt-out', 'REVOKE']) {
    const m = newMemory();
    call(m);
    assert.equal(say(m, body).texts.length, 1, body);
    assert.equal(say(m, body).texts.length, 0, body);
    assert.equal(call(m, 48 * HOUR).texts.length, 0, body);
    assert.equal(say(m, 'my sink is leaking').texts.length, 0, body);
    assert.equal(onOwnerReply(m, from).allowed, false, body);
  }
});
test('a sentence with stop in it is not an opt-out', () => {
  const m = newMemory();
  call(m);
  assert.equal(say(m, 'my tap will not stop dripping').lead, 'waiting');
  assert.equal(call(m, 48 * HOUR).texts.length, 1);
});
test('START undoes STOP', () => {
  const m = newMemory();
  say(m, 'stop');
  assert.equal(say(m, 'start').texts.length, 1);
  assert.equal(call(m).texts.length, 1);
});
test('one thank-you, then the automatic answers stay out', () => {
  const m = newMemory();
  call(m);
  assert.equal(say(m, 'My water heater quit').texts.length, 1);
  assert.equal(say(m, 'It is a 40 gallon').texts.length, 0);
});
test('no thank-you after the owner has already answered', () => {
  const m = newMemory();
  call(m);
  onOwnerReply(m, from);
  assert.equal(say(m, 'great, see you then').texts.length, 0);
});
test('urgent words raise the alarm, whole words only', () => {
  const m = newMemory();
  assert.equal(say(m, 'My pipe BURST!').alert, 'loud');
  assert.equal(say(newMemory(), 'I need a gasket').alert, 'normal');
});
test('a hidden number is shown but never texted', () => {
  const r = call(newMemory(), 0, true, null);
  assert.deepEqual(r.texts, []);
  assert.equal(r.lead, 'hidden');
});
test('two callers do not affect each other', () => {
  const m = newMemory();
  call(m);
  say(m, 'stop');
  assert.equal(call(m, 0, true, 'caller-2').texts.length, 1);
});
test('every shop and tone fills in completely and the sample replies behave', () => {
  for (const kind of Object.keys(words.kinds)) {
    for (const tone of Object.keys(words.tones)) {
      const s = shopOf(kind, tone);
      for (const open of [true, false]) {
        const text = onMissedCall(newMemory(), { from, at: 0, open }, s, words).texts[0];
        assert.doesNotMatch(text, /[{}]/);
        assert.ok(textParts(text) <= 2, `${kind} ${tone} is ${text.length} characters`);
      }
    }
    const k = shopOf(kind);
    const leads = k.replies.map((body) => onText(newMemory(), { from, body }, k, words).lead);
    assert.deepEqual(leads, ['waiting', 'waiting', 'urgent'], kind);
  }
});
test('text length counting follows the 160 and 153 rule, and 70 for emoji', () => {
  assert.equal(textParts('a'.repeat(160)), 1);
  assert.equal(textParts('a'.repeat(161)), 2);
  assert.equal(textParts('a'.repeat(307)), 3);
  assert.equal(textParts('\u{1F600}' + 'a'.repeat(69)), 2);
});
test('the money numbers add up', () => {
  assert.deepEqual(missedMath({ perWeek: 6, worth: 350, voicemailShare: 0.15 }), { perMonth: 26, silent: 22, oneBack: 350, oneBackYear: 4200 });
  assert.equal(fill('{nope} hi', {}), '{nope} hi');
});
