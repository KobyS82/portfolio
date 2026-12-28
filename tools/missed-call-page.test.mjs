import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, readFileSync, readFile } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const browserTools = process.env.SITE_TESTS;
if (!browserTools) throw new Error('Set SITE_TESTS to a folder with playwright-core and axe-core installed.');
const require = createRequire(path.join(browserTools, 'package.json'));
const { chromium } = require('playwright-core');
const axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const root = fileURLToPath(new URL('../', import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg' };
const server = http.createServer((q, s) => {
  let file = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!path.extname(file)) file = path.join(file, 'index.html');
  readFile(file, (error, body) => {
    s.writeHead(error ? 404 : 200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
    s.end(error ? '' : body);
  });
}).listen(0);
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome' });
after(async () => {
  await browser.close();
  server.close();
});

async function visit(width = 1280, { url = '/missed-call/', motion = 'no-preference' } = {}) {
  const page = await browser.newPage({ viewport: { width, height: width < 700 ? 844 : 800 }, reducedMotion: motion });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(base + url, { waitUntil: 'networkidle' });
  return { page, errors };
}
const shot = async (page, name, fullPage = false) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage }); };
async function audit(page) {
  await page.addScriptTag({ content: axe });
  return page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.failureSummary}`).join(' | ')}`));
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const thread = (page) => page.locator('#caller .thread p').allTextContents();

for (const width of [320, 390, 720, 1024, 1280, 1920]) {
  test(`fits and is accessible at ${width}px, before and after a call`, async () => {
    const { page, errors } = await visit(width, { motion: 'reduce' });
    assert.ok(await overflow(page) <= 0, 'scrolls sideways');
    assert.deepEqual(await audit(page), []);
    await shot(page, `start-${width}`);
    await page.click('#call');
    await page.waitForSelector('#caller .in');
    await shot(page, `texted-${width}`);
    assert.deepEqual(await audit(page), []);
    assert.ok(await overflow(page) <= 0, 'scrolls sideways after a call');
    await shot(page, `full-${width}`, true);
    assert.deepEqual(errors, []);
    await page.close();
  });
}
for (const kind of ['repair', 'salon', 'garage', 'bakery', 'dojo']) {
  test(`${kind}: open and closed colors are readable`, async () => {
    const { page, errors } = await visit(1280, { url: `/missed-call/?kind=${kind}`, motion: 'reduce' });
    assert.deepEqual(await audit(page), []);
    await shot(page, `kind-${kind}`);
    await page.click('#flip');
    await page.click('#call');
    await page.waitForSelector('#caller .in');
    assert.deepEqual(await audit(page), []);
    await shot(page, `night-${kind}`);
    assert.deepEqual(errors, []);
    await page.close();
  });
}
test('the full story: call, text, reply, answer, booked', async () => {
  const { page, errors } = await visit();
  await page.fill('#shop-name', "Zoe's <b>Best</b> Pipes");
  assert.equal(await page.textContent('#sign'), "Zoe's <b>Best</b> Pipes");
  await page.click('#call');
  await page.waitForSelector('#owner .dark');
  await page.waitForTimeout(400);
  await shot(page, 'ringing');
  await page.waitForSelector('#caller .in', { timeout: 12000 });
  assert.match((await thread(page)).at(-1), /Zoe's <b>Best<\/b> Pipes/);
  await page.click('#say-0');
  await page.waitForFunction(() => document.querySelectorAll('#caller .in').length === 2);
  assert.match(await page.textContent('#owner .head'), /1 waiting on you/);
  await shot(page, 'replied');
  await page.click('#answer-0');
  assert.match((await thread(page)).at(-1), /I can be there at 3/);
  await page.fill('#caller-text', 'Great, see you then');
  await page.press('#caller-text', 'Enter');
  await page.waitForTimeout(1200);
  assert.equal((await thread(page)).at(-1), 'Great, see you then');
  await page.click('#booked');
  assert.match(await page.textContent('#owner .head'), /Booked/);
  assert.deepEqual(errors, []);
  await page.close();
});
test('every "try to break it" button shows what it promises', async () => {
  const { page, errors } = await visit(1280, { motion: 'reduce' });
  const autoTexts = () => page.locator('#caller .in').count();
  const go = async (i, lines) => {
    await page.click(`[data-try="${i}"]`);
    await page.waitForFunction((n) => document.querySelectorAll('#log time').length === n, lines, { timeout: 15000 });
    await page.waitForTimeout(1100);
  };
  await go(0, 2);
  assert.equal(await autoTexts(), 1);
  assert.match(await page.textContent('#owner'), /Called twice/);
  await go(1, 3);
  assert.equal(await autoTexts(), 2);
  assert.match(await page.textContent('#log'), /said STOP earlier/);
  assert.equal(await page.locator('[data-answer]').count(), 0);
  await go(2, 2);
  assert.match(await page.textContent('#owner'), /Urgent/);
  await go(3, 1);
  assert.match((await thread(page)).at(-1), /closed.*8am/);
  assert.equal(await page.textContent('#plate'), 'Closed');
  await go(4, 1);
  assert.equal(await autoTexts(), 0);
  assert.match(await page.textContent('#owner'), /No number shown/);
  await go(5, 3);
  await page.waitForFunction(() => document.querySelector('#caller .thread p:last-child').textContent === 'Perfect, thank you!');
  assert.equal(await autoTexts(), 3);
  assert.equal((await thread(page)).at(-1), 'Perfect, thank you!');
  assert.deepEqual(errors, []);
  await page.close();
});
test('edited words are what the caller gets, and warnings show', async () => {
  const { page } = await visit(390, { motion: 'reduce' });
  await page.fill('#text-open', 'Howdy, call you later.');
  assert.match(await page.textContent('#count-open'), /STOP line.*shop's name/);
  await page.click('#try-words');
  await page.waitForSelector('#caller .in');
  assert.equal((await thread(page)).at(-1), 'Howdy, call you later.');
  assert.equal(await page.isVisible('#badge'), true);
  await page.click('#tab-owner');
  assert.equal(await page.isVisible('#badge'), false);
  assert.equal(await page.isVisible('#owner .leadcard'), true);
  await shot(page, 'owner-390');
  await page.close();
});
test('changing the shop in the middle of a call starts clean', async () => {
  const { page, errors } = await visit();
  await page.click('#call');
  await page.waitForSelector('#owner .dark');
  await page.click('#kinds [data-kind=salon]');
  await page.waitForTimeout(9000);
  assert.equal(await page.locator('#caller .thread').count(), 0);
  assert.equal(await page.isEnabled('#call'), true);
  assert.deepEqual(errors, []);
  await page.close();
});
test('a shared link opens with that shop on the sign, and a bad one still works', async () => {
  const { page } = await visit(390, { url: '/missed-call/?kind=bakery&shop=Rise%20%26%20Shine' });
  assert.equal(await page.textContent('#sign'), 'Rise & Shine');
  assert.equal(await page.getAttribute('body', 'data-kind'), 'bakery');
  const bad = await visit(390, { url: '/missed-call/?kind=toString&shop=' });
  assert.equal(await bad.page.getAttribute('body', 'data-kind'), 'repair');
  assert.deepEqual(bad.errors, []);
  await page.close();
  await bad.page.close();
});
test('the calculator follows the sliders', async () => {
  const { page } = await visit();
  assert.match(await page.textContent('#silent'), /26 missed calls a month. Around 22/);
  await page.fill('#per-week', '30');
  await page.fill('#worth', '1000');
  assert.match(await page.textContent('#back'), /\$12,000/);
  assert.equal(await page.locator('#calls i').count(), 130);
  await page.close();
});
