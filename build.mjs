import { readdir, readFile, writeFile, appendFile, mkdir, copyFile, link, rm, cp } from 'node:fs/promises';
import { existsSync, watch } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import exifr from 'exifr';
import YAML from 'yaml';
import { marked } from 'marked';

const stamp = () => new Date().toLocaleTimeString('ru-RU', { hour12: false });
for (const m of ['log', 'warn', 'error']) {
  const orig = console[m].bind(console);
  console[m] = (...a) => orig(`[${stamp()}]`, ...a);
}

const SIZES = [640, 1280, 2560]; // длинная сторона, px
const QUALITY = { 640: 80, 1280: 84, 2560: 90 }; // качество webp для каждого размера
const DIST = 'dist', CACHE = '.cache', IMG_OUT = 'dist-img';
// Корень пользовательских данных: my/ (если есть), иначе шаблон starter/
const MY = existsSync('my') ? 'my' : 'starter';
const PH = `${MY}/photos`, PAGES = `${MY}/pages`, CONTENT = `${MY}/content`, CUSTOM = `${MY}/custom`;
if (MY === 'starter') console.log('Используется шаблон starter/. Чтобы начать свой сайт: npm run setup');
const EXT = /\.(jpe?g|png|webp)$/i;
const ls = async d => (existsSync(d) ? readdir(d, { withFileTypes: true }) : []);
const norm = s => String(s).trim().replace(/^(\d{4}):(\d\d):(\d\d)/, '$1-$2-$3').replace(' ', 'T');
const ea = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ogTags = (title, desc, url, img) => `<meta property="og:type" content="website"><meta property="og:title" content="${ea(title)}"><meta property="og:description" content="${ea(desc)}"><meta property="og:url" content="${ea(url)}"><meta property="og:image" content="${ea(img)}"><meta name="twitter:card" content="summary_large_image">`;

// Ресайз + EXIF + цвет-заглушка. Результат кешируется по содержимому файла.
// sharp метаданные не копирует
async function analyze(file) {
  const buf = await readFile(file);
  const key = crypto.createHash('sha1').update(buf).update(SIZES.join() + JSON.stringify(QUALITY)).digest('hex').slice(0, 20);
  const dir = path.join(CACHE, key), mf = path.join(dir, 'meta.json');
  if (existsSync(mf)) return { dir, ...JSON.parse(await readFile(mf, 'utf8')) };
  await mkdir(dir, { recursive: true });

  const m = await sharp(buf).metadata();
  const sw = m.orientation >= 5;
  const W = sw ? m.height : m.width, H = sw ? m.width : m.height;
  const v = [];
  for (const s of SIZES) {
    const w = Math.round(W * Math.min(1, s / Math.max(W, H)));
    if (v.some(x => x[1] === w)) continue;
    await sharp(buf).rotate().resize({ width: w }).webp({ quality: QUALITY[s], smartSubsample: true }).toFile(path.join(dir, `${s}.webp`));
    v.push([String(s), w]);
  }
  const { data } = await sharp(buf).rotate().resize(1, 1).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const c = '#' + [...data.slice(0, 3)].map(n => n.toString(16).padStart(2, '0')).join('');

  let x = {};
  try {
    x = (await exifr.parse(buf, {
      gps: false, xmp: false, icc: false, iptc: false, jfif: false, ihdr: false, reviveValues: false,
      pick: ['Make', 'Model', 'LensModel', 'ISO', 'ExposureTime', 'FNumber', 'FocalLength', 'DateTimeOriginal'],
    })) || {};
  } catch {}
  const mk = (x.Make || '').trim(), md = (x.Model || '').trim();
  const dt = x.DateTimeOriginal instanceof Date ? x.DateTimeOriginal.toISOString().slice(0, 19) : x.DateTimeOriginal;
  const e = {
    camera: md.toLowerCase().includes(mk.split(' ')[0].toLowerCase()) ? md : `${mk} ${md}`.trim(),
    lens: x.LensModel,
    focal: x.FocalLength && `${Math.round(x.FocalLength)} mm`,
    aperture: x.FNumber && `f/${+(+x.FNumber).toFixed(1)}`,
    shutter: x.ExposureTime && (x.ExposureTime >= 1 ? `${+(+x.ExposureTime).toFixed(1)} s` : `1/${Math.round(1 / x.ExposureTime)} s`),
    iso: x.ISO && `ISO ${x.ISO}`,
    date: dt && norm(dt),
  };
  for (const k in e) if (!e[k]) delete e[k];
  const meta = { w: W, h: H, c, v, e };
  await writeFile(mf, JSON.stringify(meta));
  return { dir, ...meta };
}

// ---------- Страницы из папки pages/ ----------
const slugOf = n => n.replace(/^\d+[-_]/, '').replace(/[^\p{L}\p{N}_.-]+/gu, '-');
const isAbs = s => /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(s);
const pretty = n => { const s = n.replace(/^\d+[-_]/, '').replace(/[-_]+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
const unesc = s => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));

async function buildPages(cfg) {
  if (!existsSync(PAGES)) return [];
  const { langs, defaultLang: def } = cfg;
  const split = f => { const m = f.slice(0, -3).match(/^(.+)\.([a-z]{2})$/i); return m && langs.includes(m[2]) ? [m[1], m[2]] : [f.slice(0, -3), '']; };

  // Превращает md (на каждом языке) в html и заполняет название страницы
  async function compile(node, name, src, dir, fsRel) {
    node.title = {};
    for (const l of langs) {
      const f = src && (src[l] ?? src[def] ?? src[''] ?? Object.values(src)[0]);
      if (!f) { node.title[l] = pretty(name); continue; }
      let raw = await readFile(`${dir}/${f}`, 'utf8'), fm = {};
      const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
      if (m) {
        try { fm = YAML.parse(m[1]) || {}; } catch (err) { throw new Error(`Ошибка в начале файла ${dir}/${f}: ${err.message}`); }
        raw = raw.slice(m[0].length);
      }
      let html = marked.parse(raw);
      const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
      node.title[l] = fm.title ? String(fm.title) : h1 ? unesc(h1[1].replace(/<[^>]+>/g, '')) : pretty(name);
      if (!h1) html = `<h1>${ea(node.title[l])}</h1>\n` + html;
      html = html.replace(/(<img[^>]*?\ssrc=")([^"]+)"/g, (all, a, s) => (isAbs(s) ? all : `${a}pg/_files/${fsRel}${s}"`));
      const out = `${DIST}/pg/${node.path}.${l}.html`;
      await mkdir(path.dirname(out), { recursive: true });
      await writeFile(out, html);
      node.body = true;
    }
  }

  // Обходит папку: файлы становятся страницами, папки категориями
  async function walk(dir, fsRel, urlRel) {
    const files = new Map(), dirs = [];
    for (const d of await readdir(dir, { withFileTypes: true })) {
      if (/^[_.]/.test(d.name) || (dir === PAGES && d.name === 'menu.yaml')) continue;
      if (d.isDirectory()) dirs.push(d.name);
      else if (d.name.endsWith('.md')) {
        const [b, l] = split(d.name);
        if (!files.has(b)) files.set(b, {});
        files.get(b)[l] = d.name;
      } else {
        await mkdir(`${DIST}/pg/_files/${fsRel}`, { recursive: true });
        await copyFile(`${dir}/${d.name}`, `${DIST}/pg/_files/${fsRel}${d.name}`);
      }
    }
    const names = [...new Set([...dirs, ...[...files.keys()].filter(b => b !== 'index')])]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const kids = [], seen = new Set();
    for (const n of names) {
      const slug = slugOf(n), url = urlRel + slug;
      if (!slug || seen.has(slug)) { console.warn(`! Повтор или пустой адрес «${url}» в pages/, пропущено: ${n}`); continue; }
      seen.add(slug);
      const node = { path: url, dir: dirs.includes(n) };
      if (node.dir) {
        const r = await walk(`${dir}/${n}`, `${fsRel}${n}/`, `${url}/`);
        node.children = r.kids;
        await compile(node, n, r.index, `${dir}/${n}`, `${fsRel}${n}/`);
      } else await compile(node, n, files.get(n), dir, fsRel);
      kids.push(node);
    }
    return { kids, index: files.get('index') };
  }

  const { kids } = await walk(PAGES, '', '');
  let menu = [];
  if (existsSync(`${PAGES}/menu.yaml`)) {
    try { menu = YAML.parse(await readFile(`${PAGES}/menu.yaml`, 'utf8')) || []; }
    catch (err) { throw new Error(`Ошибка в файле pages/menu.yaml: ${err.message}`); }
  }
  const first = [];
  for (let m of menu) {
    if (typeof m === 'string') m = { path: m };
    const i = kids.findIndex(k => k.path === slugOf(String(m.path)));
    if (i < 0) { console.warn(`! В menu.yaml нет страницы «${m.path}»`); continue; }
    const [k] = kids.splice(i, 1);
    if (m.title) k.title = m.title;
    first.push(k);
  }
  return [...first, ...kids];
}

// Настройки: my/config.json (или starter/config.json) поверх значений по умолчанию
async function loadCfg() {
  const f = `${MY}/config.json`;
  let own = {};
  if (existsSync(f)) {
    try { own = JSON.parse(await readFile(f, 'utf8')); }
    catch (err) { throw new Error(`Ошибка в файле ${f}: ${err.message}`); }
  }
  return { title: 'Photos', defaultLang: 'ru', langs: ['ru', 'en'], defaultTheme: 'dark', perRow: { wide: 3, narrow: 2 }, originals: false, originalsBase: '', siteUrl: '', shareButton: true, imagesBase: '', ...own };
}

// Копирует интерфейс из site/ и i18n/ в dist/, затем накладывает my/custom/:
// файл с тем же путём заменяет оригинал, extra.css добавляется в конец style.css, i18n/*.json сливается по ключам
async function applySite(cfg) {
  await cp('site', DIST, { recursive: true });
  await cp('i18n', `${DIST}/i18n`, { recursive: true });
  if (existsSync(CUSTOM)) {
    for (const e of await readdir(CUSTOM, { withFileTypes: true })) {
      if (e.name === 'extra.css' || e.name === 'i18n' || e.name.startsWith('.')) continue;
      await cp(`${CUSTOM}/${e.name}`, `${DIST}/${e.name}`, { recursive: true, force: true });
      if (['style.css', 'app.js', 'index.html'].includes(e.name))
        console.warn(`! custom/${e.name} заменяет site/${e.name} целиком: после обновления каркаса сверьте его с оригиналом`);
    }
    if (existsSync(`${CUSTOM}/extra.css`))
      await appendFile(`${DIST}/style.css`, '\n/* custom/extra.css */\n' + await readFile(`${CUSTOM}/extra.css`, 'utf8'));
    if (existsSync(`${CUSTOM}/i18n`)) {
      for (const f of (await readdir(`${CUSTOM}/i18n`)).filter(f => f.endsWith('.json'))) {
        const target = `${DIST}/i18n/${f}`;
        let base = {}, over;
        if (existsSync(target)) base = JSON.parse(await readFile(target, 'utf8'));
        try { over = JSON.parse(await readFile(`${CUSTOM}/i18n/${f}`, 'utf8')); }
        catch (err) { throw new Error(`Ошибка в файле ${CUSTOM}/i18n/${f}: ${err.message}`); }
        await writeFile(target, JSON.stringify({ ...base, ...over }, null, 2));
      }
    }
  }
  if (['dark', 'light'].includes(cfg.defaultTheme)) {
    const p = `${DIST}/index.html`;
    await writeFile(p, (await readFile(p, 'utf8')).replace(/var d='(?:dark|light)'/, `var d='${cfg.defaultTheme}'`));
  }
}

async function build() {
  const cfg = await loadCfg();
  await rm(DIST, { recursive: true, force: true });
  await rm(IMG_OUT, { recursive: true, force: true });
  const remote = !!cfg.imagesBase;
  const imgDir = remote ? IMG_OUT : `${DIST}/img`;
  const imgBase = remote ? cfg.imagesBase.replace(/\/+$/, '') + '/' : 'img/';
  await mkdir(imgDir, { recursive: true });
  const put = (src, name) => link(src, `${imgDir}/${name}`).catch(() => copyFile(src, `${imgDir}/${name}`));
  const ogName = new Map();
  await applySite(cfg);

  const content = [];
  if (existsSync(CONTENT)) {
    await cp(CONTENT, `${DIST}/content`, { recursive: true });
    for (const f of await readdir(CONTENT)) {
      if (!f.endsWith('.md')) continue;
      content.push(f.slice(0, -3));
      const html = marked.parse(await readFile(`${CONTENT}/${f}`, 'utf8'))
        .replace(/(<img[^>]*?\ssrc=")([^"]+)"/g, (all, a, s) => (isAbs(s) ? all : `${a}content/${s}"`));
      await writeFile(`${DIST}/content/${f.slice(0, -3)}.html`, html);
    }
  }

  const pages = await buildPages(cfg);
  const photos = [], seen = new Set();
  // Папки с фото: годы (идут в ленту) и альбомы (любые другие папки, вложенность любая)
  const albSlug = s => String(s).trim().replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/^-+|-+$/g, '');
  const albPath = s => String(s).split('/').map(albSlug).filter(Boolean).join('/');
  const albums = [], albumMap = new Map(), folders = [];
  const ensureAlbum = p => {
    let l = albums, cur = '';
    for (const seg of p.split('/')) {
      cur += (cur ? '/' : '') + seg;
      let n = albumMap.get(cur);
      if (!n) { n = { path: cur, title: pretty(seg), children: [] }; albumMap.set(cur, n); l.push(n); }
      l = n.children;
    }
  };
  const scan = async rel => {
    for (const d of (await ls(`${PH}${rel ? '/' + rel : ''}`)).filter(d => d.isDirectory() && !/^[_.]/.test(d.name))) {
      const name = rel ? `${rel}/${d.name}` : d.name;
      if (!rel && /^\d{4}$/.test(d.name)) { folders.push({ name, isYear: true }); continue; }
      const album = albPath(name);
      if (!album) continue;
      ensureAlbum(album);
      folders.push({ name, album });
      const af = `${PH}/${name}/_album.yaml`;
      if (existsSync(af)) {
        try { const a = YAML.parse(await readFile(af, 'utf8')) || {}; if (a.title) albumMap.get(album).title = a.title; if (a.nested === true) albumMap.get(album).nested = true; }
        catch (err) { throw new Error(`Ошибка в файле ${af}: ${err.message}`); }
      }
      await scan(name);
    }
  };
  await scan('');
  for (const yd of folders) {
    for (const f of (await readdir(`${PH}/${yd.name}`)).filter(f => EXT.test(f))) {
      const id = f.replace(EXT, '');
      if (seen.has(id)) { console.warn(`! Имя ${id} повторяется (${yd.name}), файл пропущен`); continue; }
      seen.add(id);
      const a = await analyze(`${PH}/${yd.name}/${f}`);

      let y = {};
      for (const ext of ['yaml', 'yml']) {
        const yf = `${PH}/${yd.name}/${id}.${ext}`;
        if (!existsSync(yf)) continue;
        try { y = YAML.parse(await readFile(yf, 'utf8')) || {}; }
        catch (err) { throw new Error(`Ошибка в файле ${yf}: ${err.message}`); }
      }

      const safe = id.replace(/[^\w.-]/g, '_');
      const hash = path.basename(a.dir).slice(0, 8);
      for (const [s] of a.v) await put(path.join(a.dir, `${s}.webp`), `${safe}-${s}.${hash}.webp`);

      let original = y.original ? String(y.original) : undefined;
      if (!original && cfg.originals) {
        await mkdir(`${DIST}/originals/${yd.name}`, { recursive: true });
        await link(`${PH}/${yd.name}/${f}`, `${DIST}/originals/${yd.name}/${f}`).catch(() => copyFile(`${PH}/${yd.name}/${f}`, `${DIST}/originals/${yd.name}/${f}`));
        original = `originals/${yd.name}/${encodeURIComponent(f)}`;
      } else if (!original && cfg.originalsBase) {
        original = cfg.originalsBase.replace(/\/?$/, '/') + `${yd.name}/${encodeURIComponent(f)}`;
      }

      const e = { ...a.e };
      for (const k of ['camera', 'lens', 'focal', 'aperture', 'shutter', 'iso']) if (y[k] != null) e[k] = String(y[k]);
      const d = y.date != null ? norm(y.date) : e.date || '';
      delete e.date;
      let ts = Date.parse(d.length === 10 ? d + 'T00:00:00' : d);
      if (isNaN(ts)) ts = yd.isYear ? Date.UTC(+yd.name, 0, 1) : 0;

      // Где показывать фото: в ленте и годах (feed) и в каких альбомах
      const inFeed = yd.isYear || y.feed === true;
      const albs = [...new Set([...(yd.album ? [yd.album] : []), ...[].concat(y.album ?? []).map(albPath)])].filter(Boolean);
      for (const al of albs) ensureAlbum(al);
      const yr = yd.isYear ? yd.name : d && ts ? String(new Date(ts).getFullYear()) : undefined;

      let share;
      if (cfg.siteUrl) {
        const base = cfg.siteUrl.replace(/\/+$/, '') + '/';
        const og = path.join(a.dir, 'og.jpg');
        if (!existsSync(og)) await sharp(`${PH}/${yd.name}/${f}`).rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(og);
        const ogf = `${safe}-og.${hash}.jpg`;
        await put(og, ogf);
        ogName.set(id, ogf);
        const pick = v => (v && typeof v === 'object' ? v[cfg.defaultLang] ?? Object.values(v)[0] : v);
        const ttl = pick(y.title) || cfg.title, desc = pick(y.comment) || cfg.title;
        const to = `../../#/${inFeed ? 'feed' : 'album/' + albs[0].split('/').map(encodeURIComponent).join('/')}/${encodeURIComponent(id)}`;
        share = `p/${safe}/`;
        await mkdir(`${DIST}/p/${safe}`, { recursive: true });
        await writeFile(`${DIST}/p/${safe}/index.html`, `<!doctype html><html><head><meta charset="utf-8"><title>${ea(ttl)}</title>` + ogTags(ttl, desc, base + share, (remote ? imgBase : base + 'img/') + ogf) + `<meta http-equiv="refresh" content="0;url=${to}"><script>location.replace(${JSON.stringify(to)})</script></head><body><a href="${to}">${ea(ttl)}</a></body></html>`);
      }

      photos.push({
        id, year: yr, w: a.w, h: a.h, c: a.c, feed: inFeed || undefined, albums: albs.length ? albs : undefined,
        v: a.v.map(([s, w]) => [`${safe}-${s}.${hash}.webp`, w]),
        e, date: d || undefined, title: y.title, comment: y.comment,
        featured: y.featured || undefined, hero: y.hero || undefined, original, share, ts,
      });
    }
  }
  photos.sort((a, b) => b.ts - a.ts || b.id.localeCompare(a.id, undefined, { numeric: true }));
  const sortAlb = l => { l.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })); l.forEach(n => sortAlb(n.children)); };
  sortAlb(albums);
  const years = [...new Set(photos.filter(p => p.feed && p.year).map(p => p.year))].sort().reverse();
  const { title, defaultLang, langs, perRow, siteUrl, shareButton } = cfg;
  await writeFile(`${DIST}/data.json`, JSON.stringify({
    config: { title, defaultLang, langs, perRow, siteUrl, shareButton, imgBase }, years, content, pages, albums,
    photos: photos.map(({ ts, ...p }) => p),
  }));
  if (cfg.siteUrl && photos.length) {
    const base = cfg.siteUrl.replace(/\/+$/, '') + '/';
    const hp = photos.find(p => p.hero) || photos.find(p => p.featured) || photos[0];
    const html = await readFile(`${DIST}/index.html`, 'utf8');
    await writeFile(`${DIST}/index.html`, html.replace('</head>', ogTags(cfg.title, cfg.title, base, (remote ? imgBase : base + 'img/') + ogName.get(hp.id)) + '</head>'));
  }
  console.log(`Готово: ${photos.length} фото, лет: ${years.length}, альбомов: ${albumMap.size} -> ${DIST}/. Картинки: ${remote ? `${imgBase} (файлы в ${IMG_OUT}/)` : 'локально'}`);
}

if (process.argv.includes('--watch')) {
  let running = false, again = false, timer, needFull = true;
  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    do {
      again = false;
      const full = needFull || !existsSync(`${DIST}/data.json`);
      needFull = false;
      try {
        if (full) await build();
        else {
          await applySite(await loadCfg());
          console.log('Интерфейс обновлён (фото не пересобирались)');
        }
      } catch (e) { needFull = true; console.error('Ошибка:', e.message); }
    } while (again);
    running = false;
  };
  await run();
  for (const d of [PH, CONTENT, PAGES, 'site', 'i18n', `${MY}/config.json`, CUSTOM])
    if (existsSync(d)) watch(d, { recursive: true }, () => {
      if (d !== 'site' && d !== 'i18n' && d !== CUSTOM) needFull = true;
      clearTimeout(timer); timer = setTimeout(run, 400);
    });
  console.log('Слежу за изменениями... (Ctrl+C — выход)');
} else {
  await build();
}

