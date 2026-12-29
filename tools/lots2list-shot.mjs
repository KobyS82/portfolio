import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const app = process.env.LOTS2LIST_APP || 'S:/projects/side/dad-auctions/app';
const { startServer } = await import(pathToFileURL(path.join(app, 'tests/server.mjs')).href);
const { chromium } = createRequire(path.join(app, 'package.json'))('playwright-core');
const out = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'assets/shot-lots2list.jpg');

const DAY = 86400000;
const ITEMS = [
  { code: '4A', name: 'Cordless drill set', price: 65, days: 1, back: '#f3c969', art: '<path d="M70 95h150a30 30 0 0 1 30 30v20a20 20 0 0 1-20 20H70z" fill="#1f6f8b"/><path d="M250 122h60v14h-60z" fill="#555"/><path d="M100 160h52l14 95h-60z" fill="#174f63"/><rect x="78" y="250" width="112" height="48" rx="8" fill="#222"/><circle cx="110" cy="130" r="12" fill="#f3c969"/>' },
  { code: '7A', name: 'Stand mixer', price: 140, days: 2, back: '#bfe0d4', art: '<rect x="80" y="280" width="240" height="28" rx="12" fill="#a63232"/><rect x="250" y="130" width="62" height="160" rx="18" fill="#c43d3d"/><rect x="82" y="86" width="232" height="74" rx="37" fill="#d64545"/><path d="M96 190h130l-18 88h-94z" fill="#e9edf0"/><rect x="152" y="158" width="14" height="50" fill="#8a949c"/>' },
  { code: '9A', name: 'Camping tent, 4 person', price: 80, days: 3, back: '#cfe3f5', art: '<path d="M200 90 350 300H50z" fill="#e2762f"/><path d="M200 90 250 300H150z" fill="#7b3a12"/><path d="M200 90v210h-50z" fill="#f2a266"/><rect x="40" y="298" width="320" height="10" rx="5" fill="#5f7f4e"/>' },
  { code: '12A', name: 'Desk lamp', price: 25, days: 4, back: '#e6d6ef', art: '<rect x="130" y="290" width="140" height="18" rx="9" fill="#333"/><path d="M200 290 150 190 235 115" stroke="#333" stroke-width="12" fill="none" stroke-linejoin="round"/><path d="m215 85 88 62-72 30-50-50z" fill="#2c8c6b"/><circle cx="256" cy="172" r="17" fill="#ffe28a"/>' },
  { code: '15A', name: 'Kids bike, 16 inch', price: 45, days: 5, back: '#f7d3cb', art: '<g fill="none" stroke="#333" stroke-width="12"><circle cx="110" cy="235" r="58"/><circle cx="290" cy="235" r="58"/></g><path d="M110 235 165 140h90L200 235zM255 140l35 95M165 140l35 95" stroke="#2f66c4" stroke-width="13" fill="none" stroke-linejoin="round"/><path d="M140 125h52M255 140l-10-38h36" stroke="#333" stroke-width="12" fill="none" stroke-linecap="round"/>' },
  { code: '18A', name: 'Bluetooth speaker', price: 30, back: '#d9e7a8', art: '<rect x="70" y="120" width="260" height="150" rx="40" fill="#2b2f3a"/><circle cx="145" cy="195" r="46" fill="#4d5566"/><circle cx="255" cy="195" r="46" fill="#4d5566"/><circle cx="145" cy="195" r="18" fill="#f3c969"/><circle cx="255" cy="195" r="18" fill="#f3c969"/>' },
  { code: '21A', name: 'Patio umbrella', price: 55, back: '#ffe2b8', art: '<rect x="193" y="100" width="14" height="190" fill="#7a5a3a"/><path d="M50 185a150 110 0 0 1 300 0z" fill="#2c8c6b"/><path d="M150 185a50 110 0 0 1 100 0z" fill="#bfe0d4"/><rect x="140" y="286" width="120" height="22" rx="8" fill="#555"/>' },
];
const STAGE = { width: 1200, height: 900 };

const server = await startServer(8847);
const browser = await chromium.launch({ channel: 'msedge' });
try {
  const seller = await server.signIn('Sam', 'admin');
  const must = async (method, url, body, extra) => {
    const answer = await seller(method, url, body, extra);
    if (answer.status !== 200) throw new Error(`${method} ${url}: ${answer.status} ${JSON.stringify(answer.data)}`);
    return answer.data;
  };
  const draw = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const picture = async (item, zoom) => {
    await draw.setContent(`<body style="margin:0;background:${item.back}"><svg viewBox="0 0 400 400" style="display:block;width:400px;height:400px;transform:scale(${zoom})">${item.art}</svg>`);
    return new Uint8Array(await draw.screenshot({ type: 'jpeg', quality: 88 }));
  };

  await must('POST', '/api/batches', { letter: 'A', count: 30 });
  await must('POST', '/api/spots', { kind: 'place', name: 'Shelf 1' });
  const shelf = (await must('GET', '/api/spots')).spots.find((s) => s.name === 'Shelf 1');
  for (const item of ITEMS) {
    await must('PATCH', `/api/items/${item.code}`, { name: item.name, condition: 'New, open box', tested: 'tested', channel: 'marketplace', ask_cents: item.price * 100 });
    for (const [slot, zoom] of [['whole', 1], ['closeup', 1.7]]) {
      const id = randomUUID();
      const bytes = await picture(item, zoom);
      await must('PUT', `/api/items/${item.code}/photos/${id}?slot=${slot}`, bytes, { 'content-type': 'image/jpeg' });
      await must('PUT', `/api/photos/${id}/thumb`, bytes, { 'content-type': 'image/jpeg' });
    }
    await must('PUT', `/api/moves/${randomUUID()}`, { item: item.code, spot: shelf.code });
    if (item.days) {
      const at = Date.now() - item.days * DAY;
      await must('PATCH', `/api/items/${item.code}`, { on_facebook: 1, posted_cents: item.price * 100, listed_at: at, priced_at: at });
    }
  }

  const phone = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  await page.goto(`${server.base}/join#${await server.loginToken('Sam', 'admin')}`);
  await page.getByRole('button', { name: 'Sign in on this phone' }).click();
  await page.getByText('Signed in as Sam').waitFor();
  const screens = [];
  for (const url of ['/', '/selling?tab=listed', '/sell/18A']) {
    await page.goto(server.base + url);
    await page.waitForTimeout(2500);
    screens.push(`data:image/png;base64,${(await page.screenshot()).toString('base64')}`);
  }

  const stage = await browser.newPage({ viewport: STAGE });
  const phoneBox = (src, style) => `<img src="${src}" style="position:absolute;border:12px solid #101512;border-radius:46px;box-shadow:0 24px 60px #0007;${style}">`;
  await stage.setContent(`<body style="margin:0;overflow:hidden;background:linear-gradient(135deg,#2c8c6b,#163a30)">
    ${phoneBox(screens[0], 'width:350px;left:36px;top:130px')}
    ${phoneBox(screens[2], 'width:350px;right:36px;top:130px')}
    ${phoneBox(screens[1], 'width:400px;left:388px;top:44px')}`);
  await stage.waitForTimeout(500);
  await stage.screenshot({ path: out, type: 'jpeg', quality: 86 });
  console.log(`Saved ${out}`);
} finally {
  await browser.close();
  server.stop();
}
