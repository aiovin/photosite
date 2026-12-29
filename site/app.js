'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const get = async (u, json) => { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u); return json ? r.json() : r.text(); };

let D, T = {}, lang, list = [], heroP = null, page = 'home', pid = null, shown = null, pushed = false;
const cur = () => (heroP && pid === heroP.id ? [heroP] : list);
const t = k => T[k] ?? k;
const imgUrl = n => D.config.imgBase + n;
const loc = v => (v && typeof v === 'object' ? v[lang] ?? v[D.config.defaultLang] ?? Object.values(v)[0] : v);

const ph = (p, sizes, lazy = 1, cls = '') =>
  `<a class="ph${cls}" href="#/${page}/${encodeURIComponent(p.id)}" style="flex-grow:${Math.round(p.w / p.h * 1000)};aspect-ratio:${p.w}/${p.h};--r:${(p.w / p.h).toFixed(4)};--c:${p.c}">` +
  `<img src="${imgUrl(p.v[0][0])}" srcset="${p.v.map(([n, w]) => `${imgUrl(n)} ${w}w`).join(',')}" sizes="${sizes}" width="${p.w}" height="${p.h}"${lazy ? ' loading="lazy"' : ''} alt="${esc(loc(p.title) || p.id)}"></a>`;

// Сетка: в каждом ряду одно и то же число фото
// Чтобы на 1080p и 2K в сетке грузилась самая маленькая копия (640): сделать '25vw' : '52vw' (чтобы в сетке 1280: '34vw' : '52vw')
function grid(ps) {
  if (!ps.length) return `<p class="empty">${esc(t('empty'))}</p>`;
  const n = matchMedia('(min-width:900px)').matches ? D.config.perRow.wide : D.config.perRow.narrow;
  let h = '';
  for (let i = 0; i < ps.length; i += n) {
    const r = ps.slice(i, i + n);
    h += `<div class="row"${r.length < n ? ` style="max-width:${r.length / n * 100}%"` : ''}>${r.map(p => ph(p, n > 2 ? '25vw' : '52vw')).join('')}</div>`;
  }
  return h + `<p class="count">${ps.length}</p>`;
}

function tabs() {
  const a = D.albums && D.albums.length ? `<a href="#/albums"${page === 'albums' ? ' class="on"' : ''}>${esc(t('albums'))}</a>` : '';
  return `<nav class="tabs">${a}${['feed', ...D.years].map(k => `<a href="#/${k}"${k === page ? ' class="on"' : ''}>${k === 'feed' ? esc(t('all')) : k}</a>`).join('')}</nav>`;
}

async function md(names) {
  for (const l of [lang, D.config.defaultLang])
    for (const n of names) if (D.content.includes(`${n}.${l}`)) return get(`content/${n}.${l}.html`);
  return '';
}

const href = p => '#/p/' + p.split('/').map(encodeURIComponent).join('/');
const findNode = (nodes, p) => {
  for (const n of nodes || []) {
    if (n.path === p) return n;
    if (n.children && p.startsWith(n.path + '/')) return findNode(n.children, p);
  }
};
async function renderPage(path) {
  list = [];
  const n = findNode(D.pages, path);
  if (!n) return '<div class="prose"><p class="empty">404</p></div>';
  const parts = path.split('/');
  const crumbs = parts.slice(0, -1).map((_, i) => { const q = parts.slice(0, i + 1).join('/'); return `<a href="${href(q)}">${esc(loc(findNode(D.pages, q).title))}</a>`; });
  const body = n.body
    ? await get(`pg/${path.split('/').map(encodeURIComponent).join('/')}.${lang}.html`).catch(() => '')
    : `<h1>${esc(loc(n.title))}</h1>`;
  const kids = n.children && n.children.length
    ? `<ul class="kids">${n.children.map(c => `<li><a href="${href(c.path)}">${esc(loc(c.title))}</a></li>`).join('')}</ul>` : '';
  return `<div class="prose page">${crumbs.length ? `<nav class="crumbs">${crumbs.join(' / ')}</nav>` : ''}${body}${kids}</div>`;
}

const albHref = p => '#/album/' + p.split('/').map(encodeURIComponent).join('/');
const albTree = (ns, deep) => `<ul class="albs${deep ? '' : ' grid'}">${ns.map(n => `<li><a href="${albHref(n.path)}">${esc(loc(n.title))}</a>${deep && n.children.length ? albTree(n.children, true) : ''}</li>`).join('')}</ul>`;
const findAlbum = (p, ns = D && D.albums) => {
  for (const n of ns || []) {
    if (n.path === p) return n;
    if (p.startsWith(n.path + '/')) { const r = findAlbum(p, n.children); if (r) return r; }
  }
};

async function render() {
  let h;
  heroP = null;
  if (page === 'about') {
    list = [];
    h = `<div class="prose page">${await md(['about', 'home'])}</div>`;
  } else if (page === 'feed' || D.years.includes(page)) {
    list = D.photos.filter(p => p.feed && (page === 'feed' || p.year === page));
    h = tabs() + grid(list);
  } else if (page === 'albums') {
    list = [];
    h = tabs() + albTree(D.albums, true);
  } else if (page.startsWith('album/')) {
    const n = findAlbum(page.slice(6));
    if (n) {
      list = D.photos.filter(p => (p.albums || []).some(a => a === n.path || (n.nested && a.startsWith(n.path + '/'))));
      const parts = n.path.split('/');
      const up = parts.slice(0, -1).map((_, i) => { const q = parts.slice(0, i + 1).join('/'); return ` / <a href="${albHref(q)}">${esc(loc(findAlbum(q).title))}</a>`; }).join('');
      h = `<nav class="crumbs"><a href="#/albums">${esc(t('albums'))}</a>${up}</nav><h2 class="sect">${esc(loc(n.title))}</h2>` + (n.children.length ? albTree(n.children) : '') + (list.length || !n.children.length ? grid(list) : '');
    } else { list = []; h = '<p class="empty">404</p>'; }
  } else if (page.startsWith('p/')) {
    h = await renderPage(page.slice(2));
  } else {
    page = 'home';
    const hero = D.photos.find(p => p.hero) || null;
    const f = D.photos.filter(p => p.featured && p !== hero);
    heroP = hero;
    list = f;
    h = `<section class="intro">${hero ? ph(hero, '(min-width:800px) 66vw,100vw', 0, ' hero') : ''}<div class="prose">${await md(['home'])}</div></section>` + (f.length ? `<h2 class="sect">${esc(t('featured'))}</h2>` : '') + grid(f);
  }
  $('main').innerHTML = h;
}

async function route() {
  const seg = location.hash.slice(2).split('/').map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  let np = seg[0] || 'home';
  pid = seg[1] || null;
  if (seg[0] === 'p') { np = 'p/' + seg.slice(1).join('/'); pid = null; }
  else if (seg[0] === 'album') {
    let ap = seg.slice(1).join('/');
    pid = null;
    if (!findAlbum(ap) && seg.length > 2) { ap = seg.slice(1, -1).join('/'); pid = seg.at(-1); }
    np = 'album/' + ap;
  }
  if (np !== page || shown !== np) {
    const first = shown === null;
    page = np;
    await render();
    shown = np;
    if (!first) scrollTo(0, 0);
  }
  const key = D.years.includes(page) || page === 'albums' || page.startsWith('album/') ? 'feed' : page;
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.k === key));
  document.querySelectorAll('#cats > a, #cats > .dd > a').forEach(a => a.classList.toggle('on', page === 'p/' + a.dataset.p || page.startsWith('p/' + a.dataset.p + '/')));
  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest('#cats')) ae.blur(); // закрыть выпадающее меню после перехода
  if (!pid) pushed = false;
  viewer();
}

// "(devicePixelRatio || 1) * 1.6" = все фото открываются в 2560. "1.3" = все горизонтальные по прежнему 2560, а квадраты 1280, без множителя вообще вертикальные могут открываться в минимальном качестве.
// Горизонтальные кадры берут 2560 при любом значении.
const best = p => {
  const need = Math.min(innerWidth, (innerHeight - 90) * p.w / p.h) * (devicePixelRatio || 1) * 1.3;
  return imgUrl((p.v.find(x => x[1] >= need) || p.v.at(-1))[0]);
};
const fdate = s => {
  if (!s) return '';
  const d = new Date(s.length === 10 ? s + 'T00:00' : s);
  return isNaN(d) ? s : d.toLocaleDateString(lang, { dateStyle: 'long' }) + (s.length > 10 ? ', ' + s.slice(11, 16) : '');
};

// Показ в просмотре: сразу маленькая копия этого же кадра (никогда не предыдущее фото),
// когда большая загрузилась и декодирована, подмена на неё
const keep = [];
function preload(url) {
  const img = new Image();
  img.src = url;
  img.decode().catch(() => {});
  keep.push(img);
  if (keep.length > 6) keep.shift();
}
function show(p) {
  const im = $('#vimg'), url = best(p);
  im.alt = loc(p.title) || p.id;
  if (im.dataset.url === url) return;
  im.dataset.url = url;
  const hi = new Image();
  hi.src = url;
  if (hi.complete) { im.src = url; return; }
  im.src = imgUrl(p.v[0][0]);
  const swap = () => { if (im.dataset.url === url) im.src = url; };
  hi.decode().then(swap, swap);
}

function viewer() {
  const L = cur(), v = $('#viewer'), i = pid ? L.findIndex(p => p.id === pid) : -1;
  document.body.classList.toggle('lock', i >= 0);
  v.hidden = i < 0;
  if (i < 0) return;
  const p = L[i], e = p.e || {};
  show(p);
  [L[i - 1], L[i + 1]].forEach(n => { if (n) preload(best(n)); });
  const m = [e.camera, e.lens, e.focal, e.aperture, e.shutter, e.iso, fdate(p.date)].filter(Boolean).join(' · ');
  $('#cap').innerHTML = (p.title ? `<b>${esc(loc(p.title))}</b>` : '') + (p.comment ? `<p>${esc(loc(p.comment))}</p>` : '') + (m ? `<small>${esc(m)}</small>` : '')
    + (p.original ? `<a class="orig" href="${esc(p.original)}" download target="_blank" rel="noopener">${esc(t('original'))}</a>` : '')
    + (p.share && D.config.shareButton !== false ? `<button class="share" data-u="${esc(D.config.siteUrl.replace(/\/+$/, '') + '/' + p.share)}">${esc(t('share'))}</button>` : '');
}

function step(d) {
  const L = cur(), n = L[L.findIndex(p => p.id === pid) + d];
  if (!n) return;
  history.replaceState(null, '', `#/${page}/${encodeURIComponent(n.id)}`);
  pid = n.id;
  viewer();
}
function close() {
  if (pushed) { pushed = false; history.back(); } else location.hash = '#/' + page;
}

function chrome() {
  const c = D.config;
  $('#brand').textContent = c.title;
  $('#theme').title = t('theme');
  $('#theme').setAttribute('aria-label', t('theme'));
  const mi = n => `<a href="${href(n.path)}" data-p="${esc(n.path)}">${esc(loc(n.title))}</a>`;
  $('#cats').innerHTML = (D.pages || []).map(n => n.children && n.children.length
    ? `<div class="dd">${mi(n)}<div class="dd-menu">${n.children.map(mi).join('')}</div></div>` : mi(n)).join('');
  $('#nav').innerHTML = ['home', 'feed', 'about'].map(k => `<a href="#/${k}" data-k="${k}">${esc(t('nav.' + k))}</a>`).join('');
  $('#langs').innerHTML = c.langs.length > 1 ? c.langs.map(l => `<button data-l="${l}"${l === lang ? ' class="on"' : ''}>${l.toUpperCase()}</button>`).join('') : '';
  $('#foot').textContent = `© ${new Date().getFullYear()} ${c.title}.`;
}
async function setLang(l) {
  lang = l;
  T = await get(`i18n/${l}.json`, 1).catch(() => ({}));
  document.documentElement.lang = l;
  chrome();
  shown = null;
  await route();
}

$('#langs').onclick = e => { const l = e.target.dataset && e.target.dataset.l; if (l) { ls.set('lang', l); setLang(l); } };
$('main').addEventListener('click', e => { if (e.target.closest('a.ph')) pushed = true; });
$('#vl').onclick = () => step(-1);
$('#vr').onclick = () => step(1);
$('#theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  ls.set('theme', next);
};
$('#vx').onclick = close;
$('#totop').onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
const fsBtn = $('#vf'), root = document.documentElement;
if (!root.requestFullscreen) fsBtn.hidden = true; // например, iPhone не умеет
const toggleFs = () => { document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => {}); };
fsBtn.onclick = toggleFs;
document.addEventListener('fullscreenchange', () => fsBtn.setAttribute('aria-pressed', !!document.fullscreenElement));
$('.stage').addEventListener('click', e => { if (!e.target.closest('.zone')) close(); });
$('#cap').addEventListener('click', async e => {
  const b = e.target.closest('.share');
  if (!b) return;
  try {
    // сенсорные устройства: системное "Поделиться", на компьютере: копирование ссылки
    if (matchMedia('(pointer: coarse)').matches && navigator.share) await navigator.share({ url: b.dataset.u });
    else {
      const original = b.textContent;
      await navigator.clipboard.writeText(b.dataset.u);
      b.textContent = t('copied');
      setTimeout(() => b.textContent = original, 2000);
    }
  } catch {}
});
addEventListener('keydown', e => {
  if ($('#viewer').hidden) return;
  if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'Escape') close(); else if (e.code === 'KeyF') toggleFs();
});
let wheelAt = 0;
$('#viewer').addEventListener('wheel', e => {
  if (e.ctrlKey) return;
  const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (Math.abs(d) < 4 || Date.now() - wheelAt < 50) return;
  wheelAt = Date.now();
  step(d > 0 ? 1 : -1);
}, { passive: true });
let sx = 0, sy = 0;
$('#viewer').addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
$('#viewer').addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  else if (dy > 90 && dy > Math.abs(dx) * 1.5) close();
}, { passive: true });
document.addEventListener('load', e => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);

// Увеличение картинок из страниц
const lb = document.createElement('div');
lb.id = 'lb';
lb.hidden = true;
lb.innerHTML = '<img alt="">';
document.body.appendChild(lb);
const lbImg = lb.firstChild;
const lbClose = () => {
  if (lb.hidden) return;
  lb.hidden = true;
  lbImg.removeAttribute('src');
  document.body.classList.remove('lock');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
};
$('main').addEventListener('click', e => {
  const im = e.target.closest('.prose img');
  if (!im || im.closest('a') || im.matches('.no-zoom, .no-shadow')) return;
  lbImg.src = im.currentSrc || im.src;
  lbImg.alt = im.alt;
  lb.hidden = false;
  document.body.classList.add('lock');
});
lb.addEventListener('click', lbClose);
addEventListener('keydown', e => {
  if (lb.hidden) return;
  if (e.key === 'Escape') lbClose(); else if (e.code === 'KeyF') toggleFs();
});
addEventListener('hashchange', lbClose);

addEventListener('hashchange', route);
matchMedia('(min-width:900px)').addEventListener('change', () => { shown = null; route(); });

(async () => {
  D = await get('data.json', 1);
  document.title = D.config.title;
  const c = D.config, saved = ls.get('lang');
  const guess = (navigator.languages || [navigator.language]).map(l => String(l).slice(0, 2).toLowerCase()).find(l => c.langs.includes(l));
  await setLang(c.langs.includes(saved) ? saved : guess || c.defaultLang);
})().catch(e => { $('main').textContent = 'Не удалось загрузить данные (' + e.message + '). Откройте сайт через веб-сервер, а не как файл.'; });
