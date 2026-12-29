{
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const web = u => /^(https?:|mailto:)/i.test(u || '') ? u : '';
  const shown = list => (list || []).filter(x => x.show !== false);
  const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const getJson = async path => {
    const r = await fetch(path, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  };

  const pagePath = p => /^[a-z0-9-]+\/$/.test(p || '') ? `../${p}` : /^\.\.\/#[a-z-]+$/.test(p || '') ? p : '';
  const picture = p => p.tile || p.image ? `../${p.tile || p.image}` : '';
  const canTry = p => Boolean(p.demo || p.try || /^[a-z0-9-]+\/$/.test(p.page || ''));

  const card = p => `<a class="card" href="#${p.id}">
    <div class="pic">${picture(p) ? `<img src="${esc(picture(p))}" alt="" loading="lazy">` : `<span aria-hidden="true">${esc(p.title)}</span>`}${canTry(p) ? '<i>Try it</i>' : ''}</div>
    <h3>${esc(p.title)}</h3>${p.kind ? `<small>${esc(p.kind)}</small>` : ''}<p>${esc(p.headline || p.text)}</p></a>`;

  const actions = p => {
    const list = [];
    if (pagePath(p.page)) list.push(`<a href="${esc(pagePath(p.page))}">${esc(p.pageText || 'Try it')}</a>`);
    if (p.demo) list.push(`<button type="button" data-demo="${esc(p.demo)}">${esc(p.demoText || 'Try it')}</button>`);
    if (web(p.url)) list.push(`<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.linkText || 'Visit website')}</a>`);
    if (web(p.code)) list.push(`<a href="${esc(p.code)}" target="_blank" rel="noopener">Code on GitHub</a>`);
    if (list.length) list[0] = list[0].replace(/^<(a|button)/, '<$1 class="main"');
    return [...list, '<button type="button" id="copy">Copy link</button>'].join('');
  };

  const detail = p => `${picture(p) ? `<img class="shot" src="${esc(picture(p))}" alt="${esc(p.title)} screenshot">` : ''}
    <div class="info">
      <p class="kind">${esc([p.title, p.kind].filter(Boolean).join(' · '))}</p>
      <h2 id="dTitle">${esc(p.headline || p.title)}</h2>
      <p>${esc(p.text)}</p>
      ${p.stat?.big ? `<div class="stat"><b>${esc(p.stat.big)}</b><span>${esc(p.stat.small)}</span></div>` : ''}
      ${p.uses?.length ? `<p>${esc(p.usesLabel)}</p><ul>${p.uses.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
      <div class="acts">${actions(p)}</div>
    </div>`;

  const closers = box => {
    box.querySelector('.x').onclick = () => box.close();
    box.addEventListener('click', e => { if (e.target === box) box.close(); });
  };

  const demoBox = $('demo');
  let stopDemo = null;
  const attach = (tag, attrs) => new Promise((ok, no) => {
    const el = Object.assign(document.createElement(tag), attrs);
    el.onload = ok;
    el.onerror = no;
    document.head.append(el);
  });
  const loaded = {};
  const openDemo = async name => {
    if (!/^[a-z0-9-]+$/.test(name) || demoBox.open) return;
    try {
      loaded[name] ??= Promise.all([getJson(`../demos/${name}.json`), attach('link', { rel: 'stylesheet', href: `../demos/${name}.css` }), attach('script', { src: `../demos/${name}.js` })]);
      const [data] = await loaded[name];
      if (demoBox.open) return;
      $('demoBody').innerHTML = '';
      stopDemo = window.DEMOS[name]($('demoBody'), data, { motion: !still });
      demoBox.showModal();
    } catch (err) {
      console.error(err);
      delete loaded[name];
      alert('Sorry, this demo could not load.');
    }
  };
  demoBox.addEventListener('close', () => { stopDemo?.(); stopDemo = null; $('demoBody').innerHTML = ''; });
  closers(demoBox);

  const start = (site, more) => {
    const place = p => { const i = (more.order || []).indexOf(p.title); return i < 0 ? Infinity : i; };
    const all = [...shown(site.projects), ...shown(more.items), ...shown(site.games)]
      .sort((a, b) => place(a) === place(b) ? 0 : place(a) - place(b))
      .map(p => ({ ...p, id: slug(p.title), usesLabel: site.usesLabel || 'Where a business uses this' }));
    const box = $('detail');
    let filter = 'all';

    $('title').textContent = more.title;
    $('lead').textContent = more.lead;
    $('fan').innerHTML = (more.headerPictures || []).map(src => `<img src="../${esc(src)}" alt="">`).join('');
    if (site.contact?.title) $('contactTitle').textContent = site.contact.title;
    $('smallTitle').textContent = more.smallTitle;
    $('smallLead').textContent = more.smallLead;
    $('small').innerHTML = shown(more.small).filter(s => web(s.url)).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}<span>${esc(s.text)}</span></a></li>`).join('');
    $('links').innerHTML = shown(site.links).filter(l => web(l.url)).map(l => `<a href="${esc(l.url)}"${/^mailto:/i.test(l.url) ? '' : ' target="_blank" rel="noopener"'}>${esc(l.text)}</a>`).join('');

    const inGroup = (p, g) => g === 'all' || (g === 'try' ? canTry(p) : p.group === g);
    const groups = more.groups.filter(g => all.some(p => inGroup(p, g.id)));
    $('chips').innerHTML = groups.map(g => `<button type="button" data-group="${esc(g.id)}">${esc(g.label)}</button>`).join('');
    const draw = () => {
      const list = all.filter(p => inGroup(p, filter));
      $('grid').innerHTML = list.map(card).join('');
      $('count').textContent = `${list.length} project${list.length === 1 ? '' : 's'}`;
      $('chips').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.group === filter));
    };
    $('chips').addEventListener('click', e => {
      const b = e.target.closest('[data-group]');
      if (b) { filter = b.dataset.group; draw(); }
    });
    draw();

    const followHash = () => {
      const p = all.find(x => `#${x.id}` === location.hash);
      if (!p) { if (box.open) box.close(); return; }
      $('detailBody').innerHTML = detail(p);
      if (!box.open) box.showModal();
      box.scrollTop = 0;
    };
    box.addEventListener('close', () => { if (all.some(p => `#${p.id}` === location.hash)) history.replaceState(null, '', location.pathname + location.search); });
    closers(box);
    addEventListener('hashchange', followHash);
    followHash();

    document.addEventListener('click', async e => {
      const demo = e.target.closest('[data-demo]');
      if (demo) openDemo(demo.dataset.demo);
      if (e.target.id !== 'copy') return;
      try { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; }
      catch { prompt('Copy this link:', location.href); }
    });
  };

  Promise.all([getJson('../content.json'), getJson('more.json')])
    .then(([site, more]) => start(site, more))
    .catch(err => { console.error(err); $('err').hidden = false; });
}
