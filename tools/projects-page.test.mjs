import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const kit = process.env.SITE_TESTS || 'S:/projects/side/client-sites/site-tests';
const { chromium } = createRequire(path.join(kit, 'package.json'))('playwright-core');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const shots = process.env.SHOTS;
const types = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' };
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const on = l => l.filter(x => x.show !== false);
const site = read('content.json');
const more = read('projects/more.json');
const total = on(site.projects).length + on(site.games).length + on(more.items).length;
let server, browser, base;

before(async () => {
  server = http.createServer((q, r) => {
    let p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
    if (p.endsWith(path.sep)) p += 'index.html';
    fs.readFile(p, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); r.end(e ? '' : b); });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'msedge' });
});
after(async () => { await browser?.close(); server?.close(); });

const open = async (url, width, height = 850) => {
  const page = await browser.newPage({ viewport: { width, height } });
  page.problems = [];
  page.on('pageerror', e => page.problems.push(e.message));
  page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400 && !r.url().endsWith('favicon.ico')) page.problems.push(r.url()); });
  await page.goto(base + url, { waitUntil: 'domcontentloaded' });
  return page;
};

for (const width of [360, 390, 720, 1366]) {
  test(`every project shows, nothing sticks out sideways, at ${width}px`, async () => {
    const page = await open('/projects/', width);
    await page.waitForSelector('.card');
    assert.equal(await page.locator('.card').count(), total);
    assert.equal(await page.locator('#small li').count(), on(more.small).length);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.evaluate(async () => { for (const i of document.images) { i.loading = 'eager'; await i.decode(); } });
    if (shots) await page.screenshot({ path: `${shots}/p-${width}.png`, fullPage: true });
    assert.deepEqual(page.problems, []);
    await page.close();
  });
}

test('the projects follow the order list, and every name in it is real', async () => {
  const page = await open('/projects/', 1366);
  await page.waitForSelector('.card');
  const titles = await page.locator('.card h3').allInnerTexts();
  assert.deepEqual(titles.slice(0, more.order.length), more.order);
  await page.close();
});

test('every filter has projects and none is lost', async () => {
  const page = await open('/projects/', 1366);
  await page.waitForSelector('.card');
  let sum = 0;
  for (const g of more.groups) {
    await page.click(`[data-group=${g.id}]`);
    const n = await page.locator('.card').count();
    assert.ok(n > 0, g.id);
    assert.equal(await page.textContent('#count'), `${n} project${n === 1 ? '' : 's'}`);
    if (!['all', 'try'].includes(g.id)) sum += n;
  }
  assert.equal(sum, total);
  await page.close();
});

test('each project opens, has its own link, and closes', async () => {
  const page = await open('/projects/', 390);
  await page.waitForSelector('.card');
  for (let i = 0; i < total; i++) {
    const card = page.locator('.card').nth(i);
    const hash = await card.getAttribute('href');
    await card.click();
    await page.waitForSelector('#detail[open]');
    assert.equal(await page.evaluate(() => location.hash), hash);
    assert.equal(await page.evaluate(() => document.getElementById('detail').scrollWidth > document.getElementById('detail').clientWidth), false, hash);
    await page.click('#detail .x');
    await page.waitForFunction(() => location.hash === '');
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('a direct link opens its project and Back closes it', async () => {
  const page = await open('/projects/#budget-app', 1366);
  await page.waitForSelector('#detail[open]');
  assert.match(await page.textContent('#detail'), /Budget app/);
  if (shots) await page.screenshot({ path: `${shots}/detail.png` });
  await page.click('#detail .x');
  await page.locator('.card').first().click();
  await page.waitForSelector('#detail[open]');
  await page.goBack();
  await page.waitForSelector('#detail:not([open])', { state: 'attached' });
  await page.close();
});

test('the night bots demo plays twice', async () => {
  const page = await open('/projects/#night-bots', 390);
  for (let i = 0; i < 2; i++) {
    await page.click('[data-demo=bots]');
    await page.waitForSelector('#demo[open] .bd-run');
    await page.click('#demo .x');
    await page.waitForSelector('#demo:not([open])', { state: 'attached' });
  }
  assert.deepEqual(page.problems, []);
  await page.close();
});

test('the main page links here, and links back to it work', async () => {
  const page = await open('/', 1366);
  await page.waitForSelector('#sumCta a', { state: 'attached' });
  assert.equal(await page.locator('#sumCta a[href="projects/"]').count(), 1);
  assert.equal(await page.locator('[data-allwork] a[href="projects/"]').count(), 2);
  await page.goto(`${base}/projects/#home-server`, { waitUntil: 'domcontentloaded' });
  await page.click('#detail .main');
  await page.waitForTimeout(2500);
  const top = await page.evaluate(() => document.querySelector('section.build').getBoundingClientRect().top);
  assert.ok(Math.abs(top) < 200, `landed ${top}px away`);
  assert.deepEqual(page.problems, []);
  await page.close();
});
