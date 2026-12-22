/* Kortkoll: Pokémonkortens värde i kronor. Ingen byggprocess, bara vanlig JavaScript,
   så att samma mapp (www/) kan paketeras med Capacitor till en mobilapp. */
(() => {
'use strict';

// ---------- Inställningar ----------
const PTCG = 'https://api.pokemontcg.io/v2';
const DEX = 'https://api.tcgdex.net/v2/en';
const PAGE = 24;
const APP_V = 8;
const FALLBACK_RATES = { EUR: 11.0, USD: 9.5 }; // används bara om kursen inte går att hämta
const K = { col: 'kk.collection.v1', hist: 'kk.hist.v1', total: 'kk.total.v1', rates: 'kk.rates.v1', key: 'kk.apikey' };

// ---------- Hjälpare ----------
const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Kunde inte spara på enheten'); } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const num = v => (typeof v === 'number' && isFinite(v) && v > 0) ? v : null;
const sekFmt = v => {
  if (v == null) return '–';
  const d = v < 100 ? 2 : 0;
  return new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v) + ' kr';
};
const curFmt = (v, c) => v == null ? '–' : new Intl.NumberFormat('sv-SE', { style: 'currency', currency: c }).format(v);
const pct = (a, b) => (a && b) ? ((a - b) / b) * 100 : null;
const chgHtml = p => p == null ? '' : `<span class="chg ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(1).replace('.', ',')} %</span>`;
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }

async function getJSON(url, opts = {}, ms = 20000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ac.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
const ptcgHeaders = () => { const k = load(K.key, ''); return k ? { headers: { 'X-Api-Key': k } } : {}; };

// ---------- Växelkurs ----------
let rates = load(K.rates, null);
async function loadRates() {
  const fresh = rates && Date.now() - rates.at < 12 * 3600e3;
  if (!fresh) {
    for (const u of ['https://api.frankfurter.dev/v1/latest?base=EUR&symbols=SEK,USD', 'https://api.frankfurter.app/latest?from=EUR&to=SEK,USD']) {
      try {
        const j = await getJSON(u, {}, 8000);
        if (j?.rates?.SEK && j?.rates?.USD) { rates = { EUR: j.rates.SEK, USD: j.rates.SEK / j.rates.USD, date: j.date, at: Date.now() }; save(K.rates, rates); break; }
      } catch { /* prova nästa */ }
    }
  }
  if (!rates) rates = { ...FALLBACK_RATES, date: null, at: 0, est: true };
  $('#rate').textContent = `1 € = ${rates.EUR.toFixed(2).replace('.', ',')} kr${rates.est ? ' (uppsk.)' : ''}`;
}
const toSek = (v, cur) => v == null || !rates ? null : v * rates[cur];

// ---------- Datakällor -> gemensamt format ----------
// Kort: { src, id, name, number, setName, setTotal, rarity, img, imgLarge, cm:{url,updated,std:{...},rev:{...}}, tp:{url,updated,variants:[{name,market,low,mid,high}]} }
const TP_NAMES = { normal: 'Normal', holofoil: 'Holo', reverseHolofoil: 'Reverse holo', '1stEditionHolofoil': '1st Edition holo', '1stEditionNormal': '1st Edition', unlimitedHolofoil: 'Unlimited holo', unlimited: 'Unlimited', '1stEdition': '1st Edition', reverse: 'Reverse holo', holo: 'Holo', 'reverse-holofoil': 'Reverse holo' };

function fromPtcg(c) {
  const p = c.cardmarket?.prices || {};
  const std = { trend: num(p.trendPrice), avg: num(p.averageSellPrice), low: num(p.lowPrice), avg1: num(p.avg1), avg7: num(p.avg7), avg30: num(p.avg30) };
  const rev = { trend: num(p.reverseHoloTrend), avg: num(p.reverseHoloSell), low: num(p.reverseHoloLow), avg1: num(p.reverseHoloAvg1), avg7: num(p.reverseHoloAvg7), avg30: num(p.reverseHoloAvg30) };
  const tpv = Object.entries(c.tcgplayer?.prices || {}).map(([k, v]) => ({ key: k, name: TP_NAMES[k] || k, market: num(v.market), low: num(v.low), mid: num(v.mid), high: num(v.high) }));
  return {
    src: 'ptcg', id: c.id, name: c.name, number: c.number, setName: c.set?.name, setTotal: c.set?.printedTotal, series: c.set?.series, released: c.set?.releaseDate,
    rarity: c.rarity, img: c.images?.small, imgLarge: c.images?.large,
    cm: c.cardmarket ? { url: c.cardmarket.url, updated: c.cardmarket.updatedAt, std, rev } : null,
    tp: c.tcgplayer ? { url: c.tcgplayer.url, updated: c.tcgplayer.updatedAt, variants: tpv } : null
  };
}
function fromDex(c) {
  const cm = c.pricing?.cardmarket, tp = c.pricing?.tcgplayer;
  const g = (o, s) => ({ trend: num(o?.['trend' + s]), avg: num(o?.['avg' + s]), low: num(o?.['low' + s]), avg1: num(o?.['avg1' + s]), avg7: num(o?.['avg7' + s]), avg30: num(o?.['avg30' + s]) });
  const tpv = tp ? Object.entries(tp).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => ({ key: k, name: TP_NAMES[k] || k, market: num(v.marketPrice), low: num(v.lowPrice), mid: num(v.midPrice), high: num(v.highPrice) })) : [];
  return {
    src: 'dex', id: c.id, name: c.name, number: c.localId, setName: c.set?.name, setTotal: c.set?.cardCount?.official, rarity: c.rarity,
    img: c.image ? c.image + '/low.webp' : null, imgLarge: c.image ? c.image + '/high.webp' : null,
    cm: cm ? { url: null, updated: cm.updated, std: g(cm, ''), rev: g(cm, '-holo') } : null,
    tp: tpv.length ? { url: null, updated: tp.updated, variants: tpv } : null
  };
}

// Varianter som användaren kan välja: Standard och Reverse holo. Cardmarket (EUR) först, annars TCGplayer (USD).
function variants(card) {
  const out = [];
  const tpStd = card.tp?.variants.find(v => !/reverse/i.test(v.key) && v.market);
  const tpRev = card.tp?.variants.find(v => /reverse/i.test(v.key) && v.market);
  const cmS = card.cm?.std, cmR = card.cm?.rev;
  if (cmS?.trend || cmS?.avg || tpStd) out.push({ key: 'std', label: 'Standard', cm: cmS?.trend || cmS?.avg ? cmS : null, tp: tpStd || null });
  if (cmR?.trend || cmR?.avg || tpRev) out.push({ key: 'rev', label: card.src === 'dex' ? 'Holo / reverse' : 'Reverse holo', cm: cmR?.trend || cmR?.avg ? cmR : null, tp: tpRev || null });
  return out;
}
// Ett pris i originalvaluta för en variant: { amount, cur, source }
function priceOf(v) {
  if (!v) return null;
  if (v.cm) return { amount: v.cm.trend || v.cm.avg, cur: 'EUR', source: 'Cardmarket' };
  if (v.tp) return { amount: v.tp.market, cur: 'USD', source: 'TCGplayer' };
  return null;
}
function mainSek(card) { const p = priceOf(variants(card)[0]); return p ? toSek(p.amount, p.cur) : null; }

// ---------- API-anrop ----------
function ptcgQuery(text) {
  const words = text.replace(/[^\p{L}\p{N}\s/'.-]/gu, ' ').split(/\s+/).filter(Boolean);
  const parts = [];
  for (const w of words) {
    const m = w.match(/^(\d+[a-z]?)(?:\/\d+)?$/i);
    if (m && words.length > 1) parts.push(`number:${m[1]}`);
    else if (/^[\p{L}\p{N}]+$/u.test(w)) parts.push(`name:${w}*`);
    else parts.push(`name:"${w.replace(/"/g, '')}"`);
  }
  return parts.join(' ');
}
// TCGdex är huvudkälla. Pokémon TCG API används bara som reserv (det stängs 2027-03-01).
const dexBrief = c => ({ src: 'dex', id: c.id, name: c.name, number: c.localId, img: c.image ? c.image + '/low.webp' : null, brief: true });
const numKey = x => { x = String(x ?? '').trim().toUpperCase(); return /^\d+$/.test(x) ? String(parseInt(x, 10)) : x.replace(/^([A-Z]+)0+(\d)/, '$1$2'); };
const sameNum = (a, b) => numKey(a) === numKey(b);
const listCache = new Map(), detailCache = new Map();
async function dexList(name) {
  const k = name.toLowerCase().trim(); if (listCache.has(k)) return listCache.get(k);
  const j = await getJSON(`${DEX}/cards?name=${encodeURIComponent(k)}`);
  const arr = (Array.isArray(j) ? j : []).reverse(); // nyaste seten först
  listCache.set(k, arr); return arr;
}
function dexDetail(id) {
  if (!detailCache.has(id)) detailCache.set(id, getCard('dex', id).catch(e => { detailCache.delete(id); throw e; }));
  return detailCache.get(id);
}
function splitQuery(text) {
  const m = text.match(/(?:^|\s)#?([A-Z]{0,3}\d{1,3}[a-z]?)(?:\s*\/\s*([A-Z]{0,3}\d{1,3}))?(?=\s|$)/i);
  const name = (m ? text.replace(m[0], ' ') : text).replace(/\s+/g, ' ').trim();
  return { name, num: m ? m[1] : null, total: m && m[2] ? numKey(m[2]) : null };
}
async function searchCards(text) {
  const { name, num, total } = splitQuery(text);
  try {
    let list = (await dexList(name || text)).map(dexBrief);
    if (num && name) { const f = list.filter(c => sameNum(c.number, num)); if (f.length) list = f; }
    return { list, src: 'dex', total };
  } catch (e) {
    const u = `${PTCG}/cards?q=${encodeURIComponent(ptcgQuery(text))}&orderBy=-set.releaseDate&pageSize=100&select=id,name,number,rarity,set,images,cardmarket,tcgplayer`;
    const j = await getJSON(u, ptcgHeaders());
    return { list: (j.data || []).map(fromPtcg), src: 'ptcg', total };
  }
}
async function getCard(src, id) {
  if (src === 'dex') return fromDex(await getJSON(`${DEX}/cards/${encodeURIComponent(id)}`));
  const j = await getJSON(`${PTCG}/cards/${encodeURIComponent(id)}`, ptcgHeaders());
  return fromPtcg(j.data);
}
async function getMany(items) {
  const out = new Map();
  const ptcg = [...new Set(items.filter(i => i.src === 'ptcg').map(i => i.id))];
  for (let i = 0; i < ptcg.length; i += 40) {
    const ids = ptcg.slice(i, i + 40);
    const q = '(' + ids.map(id => `id:"${id}"`).join(' OR ') + ')';
    const j = await getJSON(`${PTCG}/cards?q=${encodeURIComponent(q)}&pageSize=250&select=id,name,number,rarity,set,images,cardmarket,tcgplayer`, ptcgHeaders(), 30000);
    for (const c of j.data || []) out.set('ptcg|' + c.id, fromPtcg(c));
  }
  const dex = [...new Set(items.filter(i => i.src === 'dex').map(i => i.id))];
  for (let i = 0; i < dex.length; i += 4) {
    await Promise.all(dex.slice(i, i + 4).map(async id => { try { out.set('dex|' + id, await getCard('dex', id)); } catch { } }));
  }
  return out;
}

// ---------- Prishistorik som sparas på enheten ----------
// hist: { "src|id|variant": [{d, sek}] }  en punkt per dag
function recordHist(key, sek) {
  if (sek == null) return;
  const h = load(K.hist, {}); const arr = h[key] || [];
  const d = today(); const last = arr[arr.length - 1];
  if (last && last.d === d) last.sek = sek; else arr.push({ d, sek });
  h[key] = arr.slice(-400); save(K.hist, h);
}
const histOf = key => load(K.hist, {})[key] || [];

// ---------- Samling ----------
let col = load(K.col, []);
const saveCol = () => save(K.col, col);
const itemKey = i => `${i.src}|${i.id}|${i.variant}`;
const itemSek = i => i.price ? toSek(i.price.amount, i.price.cur) : null;
function totals() {
  let sum = 0, cards = 0, missing = 0;
  for (const i of col) { const s = itemSek(i); cards += i.qty; if (s == null) missing += i.qty; else sum += s * i.qty; }
  return { sum, cards, missing, unique: col.length };
}
function recordTotal() {
  if (!col.length) return;
  const t = load(K.total, []); const d = today(); const s = Math.round(totals().sum * 100) / 100;
  const last = t[t.length - 1];
  if (last && last.d === d) last.sek = s; else t.push({ d, sek: s });
  save(K.total, t.slice(-400));
}
function addToCol(card, vkey, qty) {
  const v = variants(card).find(x => x.key === vkey);
  const price = priceOf(v);
  const ex = col.find(i => i.src === card.src && i.id === card.id && i.variant === vkey);
  if (ex) { ex.qty += qty; ex.price = price; }
  else col.push({ src: card.src, id: card.id, name: card.name, number: card.number, setName: card.setName, setTotal: card.setTotal, img: card.img, variant: vkey, variantLabel: v?.label || 'Standard', qty, price, added: Date.now(), updated: Date.now() });
  saveCol(); recordTotal();
}
function takeFromCol(card, vkey, qty) {
  const i = col.findIndex(x => x.src === card.src && x.id === card.id && x.variant === vkey); if (i < 0) return;
  col[i].qty -= qty; if (col[i].qty <= 0) col.splice(i, 1);
  saveCol(); recordTotal();
}

// ---------- Diagram ----------
let ro;
function lineChart(el, pts, fmt = sekFmt) {
  if (ro) ro.disconnect();
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight; if (!W) return;
    const vals = pts.map(p => p.v);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi === lo) { hi *= 1.1; lo *= 0.9; if (!hi) hi = 1; }
    const pad = { l: 8, r: 8, t: 26, b: 26 };
    const x = i => pad.l + (pts.length === 1 ? (W - pad.l - pad.r) / 2 : i * (W - pad.l - pad.r) / (pts.length - 1));
    const y = v => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    const area = `${line}L${x(pts.length - 1)},${H - pad.b}L${x(0)},${H - pad.b}Z`;
    const step = Math.ceil(pts.length / (W < 520 ? 4 : 7));
    const labels = pts.map((p, i) => (i % step === 0 || i === pts.length - 1) ? `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}" font-size="12" fill="#aaa3cc">${esc(p.label)}</text>` : '').join('');
    const li = pts.length - 1;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Prisutveckling">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcb2f" stop-opacity=".35"/><stop offset="1" stop-color="#ffcb2f" stop-opacity="0"/></linearGradient></defs>
      <line x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}" stroke="#3a3266"/>
      <path d="${area}" fill="url(#g)"/><path d="${line}" fill="none" stroke="#ffcb2f" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="${pts.length > 20 ? 0 : 3.5}" fill="#ffcb2f"/>`).join('')}
      <circle cx="${x(li)}" cy="${y(pts[li].v)}" r="5" fill="#ffcb2f" stroke="#16122b" stroke-width="2"/>
      <text x="${x(li)}" y="${Math.max(14, y(pts[li].v) - 10)}" text-anchor="end" font-size="13" font-weight="700" fill="#f4f1ff">${esc(fmt(pts[li].v))}</text>
      ${labels}</svg>`;
  };
  ro = new ResizeObserver(draw); ro.observe(el); draw();
}

// ---------- Vyer ----------
const S = { q: '', list: [], total: null, cards: [], page: 1, more: false, src: null, scroll: 0, loading: false, error: null };
const SUGGEST = ['Charizard', 'Pikachu', 'Mewtwo', 'Umbreon', 'Gengar', 'Rayquaza'];

function tileHtml(c, extra = '') {
  const sek = c.brief ? null : mainSek(c);
  return `<a class="tile" data-k="${esc(c.src + '|' + c.id)}" href="#kort/${esc(c.src)}/${encodeURIComponent(c.id)}">
    <div class="img">${c.img ? `<img src="${esc(c.img)}" alt="${esc(c.name)}" loading="lazy">` : ''}</div>
    <div class="nm">${esc(c.name)}</div>
    <div class="meta">${[c.setName ? esc(c.setName) : '', c.number ? esc(c.number) + (c.setTotal ? '/' + esc(c.setTotal) : '') : ''].filter(Boolean).join(' · ')}</div>
    ${c.brief ? '<div class="pr none">Hämtar pris…</div>' : sek != null ? `<div class="pr">${sekFmt(sek)}</div>` : '<div class="pr none">Inget pris</div>'}
    ${extra}</a>`;
}

function renderSearch() {
  view.innerHTML = `<h1>Vad är kortet värt?</h1>
    <form class="search" id="sf" role="search">
      <input id="q" type="search" placeholder="Kortnamn, t.ex. Charizard 4/102" autocomplete="off" enterkeyhint="search" value="${esc(S.q)}" aria-label="Sök kort">
      <button class="btn" type="submit">Sök</button>
    </form>
    <button class="btn ghost scan" id="scanbtn" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>
      Skanna ett kort
    </button>
    <button class="btn ghost scan" id="scanmany" type="button">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="11" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v13"/></svg>
      Skanna flera i rad till samlingen
    </button>
    <p class="hint">Sök på namnet på engelska och lägg gärna till kortnumret, t.ex. Charizard 4/102. <span style="opacity:.6">Version ${APP_V}</span></p>
    <div id="res"></div>`;
  $('#sf').addEventListener('submit', e => { e.preventDefault(); const q = $('#q').value.trim(); if (q) runSearch(q, 1); });
  $('#scanbtn').addEventListener('click', () => openScanner());
  $('#scanmany').addEventListener('click', () => openScanner(true));
  drawResults();
  if (S.scroll) requestAnimationFrame(() => window.scrollTo(0, S.scroll));
}
function drawResults() {
  const r = $('#res'); if (!r) return;
  if (S.loading && !S.cards.length) { r.innerHTML = `<div class="state"><div class="spin"></div><span id="lmsg">${esc(S.loadMsg || 'Söker…')}</span></div>`; return; }
  if (S.scanErr) { r.innerHTML = `<div class="state"><strong>Kunde inte läsa kortet</strong>${esc(S.scanErr)}</div>`; return; }
  if (S.error) { r.innerHTML = `<div class="state"><strong>Sökningen misslyckades</strong>Kortdatabasen svarar inte just nu. Försök igen om en stund.<div class="more"><button class="btn ghost small" id="retry">Försök igen</button></div></div>`; $('#retry').onclick = () => runSearch(S.q, 1); return; }
  if (!S.q) { r.innerHTML = `<div class="chips">${SUGGEST.map(s => `<button class="chip" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>`; r.querySelectorAll('.chip').forEach(b => b.onclick = () => { $('#q').value = b.dataset.s; runSearch(b.dataset.s, 1); }); return; }
  if (!S.cards.length) { r.innerHTML = `<div class="state"><strong>Inga kort hittades</strong>Kontrollera stavningen, eller sök bara på namnet.</div>`; return; }
  const lk = S.scanLinks ? `<div class="panel"><h2>${esc(S.scanLinks.title)}</h2><p class="note" style="margin-top:6px">${esc(S.scanLinks.text)}</p><div class="links">${S.scanLinks.urls.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join('')}</div></div>` : '';
  r.innerHTML = `${lk}${S.scanNote ? `<p class="hint">${esc(S.scanNote)}</p>` : ''}${S.src === 'ptcg' ? '<p class="hint">TCGdex svarade inte, så resultaten kommer från reservkällan.</p>' : ''}
    <div class="grid">${S.cards.map(c => tileHtml(c)).join('')}</div>
    ${S.more ? `<div class="more"><button class="btn ghost" id="more" ${S.loading ? 'disabled' : ''}>${S.loading ? 'Hämtar…' : 'Visa fler'}</button></div>` : ''}`;
  const m = $('#more'); if (m) m.onclick = () => { showMore(); drawResults(); };
}
async function runSearch(q, page) {
  S.q = q; S.loading = true; S.error = null; S.loadMsg = '';
  if (page === 1) { S.cards = []; S.list = []; S.scroll = 0; S.scanNote = ''; S.scanErr = ''; S.scanLinks = null; }
  drawResults();
  try {
    if (page === 1) { const r = await searchCards(q); if (S.q !== q) return; S.list = r.list; S.src = r.src; S.total = r.total; }
    showMore();
  } catch { if (page === 1) S.error = true; else toast('Kunde inte hämta fler kort'); }
  S.loading = false; drawResults();
}
// Visar nästa sida av listan och hämtar pris och set för korten
function showMore() {
  const next = S.list.slice(S.cards.length, S.cards.length + PAGE);
  S.cards = S.cards.concat(next); S.page = Math.ceil(S.cards.length / PAGE); S.more = S.cards.length < S.list.length;
  hydrate(next);
}
function hydrate(arr) {
  const todo = arr.filter(c => c.brief); let i = 0; const q = S.q;
  const work = async () => {
    while (i < todo.length) {
      const b = todo[i++];
      try {
        const d = await dexDetail(b.id); if (S.q !== q) return;
        const ix = S.cards.findIndex(c => c.src === b.src && c.id === b.id); if (ix < 0) continue;
        S.cards[ix] = d;
        const li = S.list.findIndex(c => c.src === b.src && c.id === b.id); if (li >= 0) S.list[li] = d;
        const el = document.querySelector(`.tile[data-k="${CSS.escape(b.src + '|' + b.id)}"]`);
        if (el) el.outerHTML = tileHtml(d);
      } catch { }
    }
    if (S.total && S.q === q) { // rätt setstorlek först, t.ex. "Charizard 4/102"
      const ok = c => !c.brief && String(c.setTotal) === S.total;
      if (S.cards.some(ok) && !S.cards.every(ok)) { S.cards.sort((a, b) => ok(b) - ok(a)); drawResults(); }
    }
  };
  for (let k = 0; k < 6; k++) work();
}

let cur = null; // kortet som visas
async function renderCard(src, id) {
  const cached = S.cards.find(c => c.src === src && c.id === id && !c.brief) || null;
  cur = cached;
  if (cached) drawCard(cached);
  else view.innerHTML = `<button class="back" onclick="history.back()">‹ Tillbaka</button><div class="state"><div class="spin"></div>Hämtar kortet…</div>`;
  try {
    const c = await getCard(src, id);
    if (location.hash !== `#kort/${src}/${encodeURIComponent(id)}`) return;
    cur = c; drawCard(c);
  } catch {
    if (!cached) view.innerHTML = `<button class="back" onclick="history.back()">‹ Tillbaka</button><div class="state"><strong>Kunde inte hämta kortet</strong>Kortdatabasen svarar inte just nu.<div class="more"><button class="btn ghost small" id="retry">Försök igen</button></div></div>`;
    const b = $('#retry'); if (b) b.onclick = () => renderCard(src, id);
  }
}
function drawCard(c, vkey) {
  const vs = variants(c);
  const v = vs.find(x => x.key === vkey) || vs[0];
  const p = priceOf(v); const sek = p ? toSek(p.amount, p.cur) : null;
  const hk = `${c.src}|${c.id}|${v?.key || 'std'}`;
  if (sek != null) recordHist(hk, sek);
  // uppdatera priset i samlingen om kortet finns där
  let touched = false;
  for (const i of col) if (i.src === c.src && i.id === c.id) { const iv = vs.find(x => x.key === i.variant); const ip = priceOf(iv); if (ip) { i.price = ip; i.updated = Date.now(); touched = true; recordHist(itemKey(i), toSek(ip.amount, ip.cur)); } }
  if (touched) { saveCol(); recordTotal(); }
  const owned = col.filter(i => i.src === c.src && i.id === c.id).reduce((a, i) => a + i.qty, 0);
  const tpAlt = v?.cm && v?.tp?.market ? `TCGplayer (USA): ${sekFmt(toSek(v.tp.market, 'USD'))} · ${curFmt(v.tp.market, 'USD')}` : '';
  const ch = v?.cm ? pct(v.cm.trend, v.cm.avg30) : null;
  const hist = histOf(hk);
  const mk = v?.cm ? [['30 d snitt', v.cm.avg30], ['7 d snitt', v.cm.avg7], ['1 d snitt', v.cm.avg1], ['Trend nu', v.cm.trend]].filter(a => a[1]).map(([label, e]) => ({ label, v: toSek(e, 'EUR') })) : [];
  const upd = (c.cm?.updated || c.tp?.updated || '').slice(0, 10).replace(/\//g, '-');
  let qty = 1;

  view.innerHTML = `<button class="back" id="bk">‹ Tillbaka</button>
  <div class="card">
    <div class="pic">${c.imgLarge || c.img ? `<img src="${esc(c.imgLarge || c.img)}" alt="${esc(c.name)}">` : ''}</div>
    <div>
      <h1>${esc(c.name)}</h1>
      <p class="sub">${esc(c.setName || '')}${c.number ? ' · ' + esc(c.number) + (c.setTotal ? '/' + esc(c.setTotal) : '') : ''}${c.rarity ? ' · ' + esc(c.rarity) : ''}</p>
      <div class="value">
        <div class="lbl">Marknadsvärde${p ? ' · ' + esc(p.source) : ''}</div>
        <div class="big">${sekFmt(sek)}</div>
        <div class="alt">${p ? `${curFmt(p.amount, p.cur)} ${chgHtml(ch)}${ch != null ? ' mot 30 dagars snitt' : ''}` : 'Det finns inget pris för det här kortet ännu.'}</div>
        ${tpAlt ? `<div class="alt">${tpAlt}</div>` : ''}
        ${vs.length > 1 ? `<div class="seg" role="group" aria-label="Variant">${vs.map(x => `<button data-v="${x.key}" aria-pressed="${x.key === v.key}">${esc(x.label)}</button>`).join('')}</div>` : ''}
        ${mk.length > 1 || hist.length > 1 ? `
          <div class="seg" role="group" aria-label="Diagram" id="cm">
            ${mk.length > 1 ? `<button data-c="mk" aria-pressed="true">Marknadssnitt</button>` : ''}
            ${hist.length > 1 ? `<button data-c="h" aria-pressed="${mk.length > 1 ? 'false' : 'true'}">Min historik (${hist.length} dagar)</button>` : ''}
          </div>
          <div class="fig" id="fig"></div><div class="figcap" id="cap"></div>` : ''}
      </div>

      <div class="panel">
        <h2>Lägg till i samlingen</h2>
        ${owned ? `<p class="note" style="margin-top:6px">Du har ${owned} st i samlingen.</p>` : ''}
        <div class="add">
          <div class="stepper"><button id="mi" aria-label="Färre">−</button><span id="qn">1</span><button id="pl" aria-label="Fler">+</button></div>
          ${vs.length > 1 ? `<select id="vsel" aria-label="Variant">${vs.map(x => `<option value="${x.key}" ${x.key === v.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>` : ''}
          <button class="btn small" id="add">Lägg till</button>
        </div>
      </div>

      ${v?.cm || c.tp?.variants?.length ? `<div class="panel"><h2>Alla priser</h2>
        <table><thead><tr><th>Källa</th><th class="n">Pris</th><th class="n">I kronor</th></tr></thead><tbody>
        ${v?.cm ? [['Cardmarket trend', v.cm.trend], ['Cardmarket snitt', v.cm.avg], ['Cardmarket lägsta', v.cm.low]].filter(a => a[1]).map(([n, e]) => `<tr><td>${n}</td><td class="n">${curFmt(e, 'EUR')}</td><td class="n">${sekFmt(toSek(e, 'EUR'))}</td></tr>`).join('') : ''}
        ${(c.tp?.variants || []).filter(t => t.market).map(t => `<tr><td>TCGplayer ${esc(t.name)}</td><td class="n">${curFmt(t.market, 'USD')}</td><td class="n">${sekFmt(toSek(t.market, 'USD'))}</td></tr>`).join('')}
        </tbody></table>
        <div class="links">${c.cm?.url ? `<a href="${esc(c.cm.url)}" target="_blank" rel="noopener">Öppna på Cardmarket ↗</a>` : ''}${c.tp?.url ? `<a href="${esc(c.tp.url)}" target="_blank" rel="noopener">Öppna på TCGplayer ↗</a>` : ''}</div>
        <p class="note">Priser från ${c.src === 'dex' ? 'TCGdex' : 'Pokémon TCG API'}${upd ? `, uppdaterade ${esc(upd)}` : ''}. Euro och dollar räknas om till kronor med dagens kurs. Cardmarket skiljer inte på 1st Edition och Unlimited.</p>
      </div>` : ''}
    </div>
  </div>`;

  $('#bk').onclick = () => history.length > 1 ? history.back() : (location.hash = '#sok');
  view.querySelectorAll('[data-v]').forEach(b => b.onclick = () => drawCard(c, b.dataset.v));
  $('#mi').onclick = () => { qty = Math.max(1, qty - 1); $('#qn').textContent = qty; };
  $('#pl').onclick = () => { qty = Math.min(999, qty + 1); $('#qn').textContent = qty; };
  $('#add').onclick = () => { if (!vs.length) { toast('Kortet saknar pris men läggs till ändå'); } const vk = $('#vsel')?.value || v?.key || 'std'; addToCol(c, vk, qty); toast(`${qty} st ${c.name} tillagt`); drawCard(c, v?.key); };

  const showChart = which => {
    const f = $('#fig'); if (!f) return;
    view.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === which)));
    if (which === 'h') { lineChart(f, hist.map(h => ({ label: h.d.slice(5).replace('-', '/'), v: h.sek }))); $('#cap').textContent = 'Värdet varje dag du har tittat på kortet eller uppdaterat samlingen, sparat på den här enheten.'; }
    else { lineChart(f, mk); $('#cap').textContent = 'Cardmarkets snittpris för sålda kort de senaste 30, 7 och 1 dagarna jämfört med trendpriset nu.'; }
  };
  view.querySelectorAll('[data-c]').forEach(b => b.onclick = () => showChart(b.dataset.c));
  if (mk.length > 1) showChart('mk'); else if (hist.length > 1) showChart('h');
}

let sortBy = load('kk.sort', 'value');
function renderCollection() {
  const t = totals(); const th = load(K.total, []);
  const prev = th.length > 1 ? th[th.length - 2] : null;
  const ch = prev ? pct(t.sum, prev.sek) : null;
  const sorted = [...col].sort((a, b) => sortBy === 'name' ? a.name.localeCompare(b.name, 'sv') : sortBy === 'new' ? b.added - a.added : ((itemSek(b) || 0) * b.qty) - ((itemSek(a) || 0) * a.qty));
  const lastUpd = col.length ? Math.min(...col.map(i => i.updated || 0)) : 0;
  view.innerHTML = `<h1>Min samling</h1>
    ${col.length ? `<div class="total">
      <div class="lbl" style="color:var(--mute);font-size:14px">Totalt värde</div>
      <div class="big">${sekFmt(t.sum)}</div>
      <div class="row"><span>${t.cards} kort</span><span>${t.unique} olika</span>${ch != null ? `<span>${chgHtml(ch)} sedan ${esc(prev.d)}</span>` : ''}${t.missing ? `<span>${t.missing} utan pris</span>` : ''}</div>
      ${th.length > 1 ? `<div class="fig" id="tfig"></div>` : ''}
      <div class="tools"><button class="btn small" id="ref">Uppdatera priser</button><button class="btn ghost small" id="many">Skanna flera kort</button><button class="btn ghost small" id="bak">Säkerhetskopia</button></div>
      ${lastUpd ? `<p class="note">Äldsta priset hämtades ${esc(new Date(lastUpd).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }))}.</p>` : ''}
    </div>
    <div class="sortbar"><h2>${col.length} kort</h2>
      <select id="sort" aria-label="Sortera"><option value="value">Högst värde</option><option value="name">Namn</option><option value="new">Senast tillagda</option></select></div>
    <div class="grid">${sorted.map(i => {
      const s = itemSek(i);
      return `<div class="tile"><a href="#kort/${esc(i.src)}/${encodeURIComponent(i.id)}" style="display:block;text-decoration:none">
        <div class="img">${i.img ? `<img src="${esc(i.img)}" alt="${esc(i.name)}" loading="lazy">` : ''}</div>
        <div class="nm">${esc(i.name)}</div>
        <div class="meta">${esc(i.variantLabel)} · ${esc(i.setName || '')}</div>
        <div class="pr ${s == null ? 'none' : ''}">${s == null ? 'Inget pris' : sekFmt(s * i.qty)} ${i.qty > 1 ? `<span class="qty">${i.qty} × ${sekFmt(s)}</span>` : ''}</div></a>
        <div class="add" style="margin-top:6px" data-k="${esc(itemKey(i))}">
          <div class="stepper"><button data-a="-" aria-label="En färre">−</button><span>${i.qty}</span><button data-a="+" aria-label="En till">+</button></div>
        </div></div>`;
    }).join('')}</div>` : `<div class="state"><strong>Samlingen är tom</strong>Skanna korten i rad, eller sök upp ett kort och tryck på Lägg till, så räknas värdet ihop här.<div class="more"><button class="btn" id="many">Skanna flera kort</button></div><div class="more"><a class="btn ghost" href="#sok" style="display:inline-flex;align-items:center;text-decoration:none">Sök kort</a></div>
      <div class="more"><button class="btn ghost small" id="bak">Återställ säkerhetskopia</button></div></div>`}
    <dialog id="dlg"></dialog>`;
  const s = $('#sort'); if (s) { s.value = sortBy; s.onchange = () => { sortBy = s.value; save('kk.sort', sortBy); renderCollection(); }; }
  const tf = $('#tfig'); if (tf) lineChart(tf, th.map(h => ({ label: h.d.slice(5).replace('-', '/'), v: h.sek })));
  const r = $('#ref'); if (r) r.onclick = refreshAll;
  $('#bak').onclick = backupDialog;
  $('#many').onclick = () => openScanner(true);
  view.querySelectorAll('[data-k]').forEach(el => el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const it = col.find(i => itemKey(i) === el.dataset.k); if (!it) return;
    if (b.dataset.a === '+') it.qty++;
    else if (it.qty > 1) it.qty--;
    else { removeItem(it); return; }
    saveCol(); recordTotal(); renderCollection();
  }));
}
function removeItem(it) {
  const idx = col.indexOf(it); col.splice(idx, 1); saveCol(); recordTotal(); renderCollection();
  toastUndo(`${it.name} borttaget`, () => { col.splice(idx, 0, it); saveCol(); recordTotal(); renderCollection(); });
}
function toastUndo(msg, undo) {
  const t = $('#toast'); t.innerHTML = `${esc(msg)} <button style="margin-left:10px;background:none;border:0;font-weight:800;text-decoration:underline;cursor:pointer;color:inherit;pointer-events:auto">Ångra</button>`;
  t.style.pointerEvents = 'auto'; t.classList.add('on'); clearTimeout(toastT);
  t.querySelector('button').onclick = () => { undo(); t.classList.remove('on'); t.style.pointerEvents = ''; };
  toastT = setTimeout(() => { t.classList.remove('on'); t.style.pointerEvents = ''; }, 5000);
}
// Flyttar kort från Pokémon TCG API till TCGdex (samma id i de flesta set)
async function migrateToDex() {
  const old = col.filter(i => i.src === 'ptcg'); if (!old.length) return;
  const h = load(K.hist, {}); let n = 0;
  await Promise.all(old.map(async i => {
    try {
      const d = await dexDetail(i.id);
      if (norm(d.name).trim() !== norm(i.name).trim()) return;
      const ok = itemKey(i); i.src = 'dex'; const nk = itemKey(i);
      if (h[ok]) { h[nk] = h[ok]; delete h[ok]; }
      if (!col.some(x => x !== i && itemKey(x) === nk)) n++; else { const x = col.find(x => x !== i && itemKey(x) === nk); x.qty += i.qty; i.qty = 0; }
    } catch { }
  }));
  col = col.filter(i => i.qty > 0); save(K.hist, h); saveCol();
  return n;
}
async function refreshAll() {
  const b = $('#ref'); if (b) { b.disabled = true; b.textContent = 'Uppdaterar…'; }
  try {
    await migrateToDex();
    const m = await getMany(col);
    let n = 0;
    for (const i of col) {
      const c = m.get(i.src + '|' + i.id); if (!c) continue;
      const p = priceOf(variants(c).find(x => x.key === i.variant));
      if (p) { i.price = p; n++; recordHist(itemKey(i), toSek(p.amount, p.cur)); }
      i.updated = Date.now(); if (c.img) i.img = c.img;
    }
    saveCol(); recordTotal(); toast(`${n} priser uppdaterade`);
  } catch { toast('Kunde inte nå kortdatabasen, försök igen senare'); }
  if (location.hash === '#samling') renderCollection();
}
function backupDialog() {
  const d = $('#dlg');
  const data = JSON.stringify({ app: 'kortkoll', v: 1, collection: col, hist: load(K.hist, {}), total: load(K.total, []) });
  d.innerHTML = `<h2>Säkerhetskopia</h2>
    <p class="note">Samlingen sparas bara i den här webbläsaren. Spara en kopia ibland, eller flytta samlingen till en annan enhet genom att kopiera texten och klistra in den där.</p>
    <textarea id="bt" aria-label="Säkerhetskopia">${esc(data)}</textarea>
    <div class="tools"><button class="btn small" id="cp">Kopiera</button><button class="btn ghost small" id="dl">Ladda ner fil</button><button class="btn ghost small" id="im">Återställ från texten</button><button class="btn ghost small" id="cl">Stäng</button></div>`;
  d.showModal();
  $('#cl').onclick = () => d.close();
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText($('#bt').value); toast('Kopierat'); } catch { $('#bt').select(); toast('Markerat, kopiera manuellt'); } };
  $('#dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = `kortkoll-${today()}.json`; a.click(); };
  $('#im').onclick = () => {
    try {
      const j = JSON.parse($('#bt').value);
      if (!Array.isArray(j.collection)) throw 0;
      col = j.collection.filter(i => i && i.id && i.src && i.qty > 0); saveCol();
      if (j.hist) save(K.hist, j.hist); if (Array.isArray(j.total)) save(K.total, j.total);
      d.close(); toast(`${col.length} kort återställda`); renderCollection();
    } catch { toast('Texten är ingen giltig säkerhetskopia'); }
  };
}

// ---------- Skanna kort med kameran (textigenkänning i telefonen med Tesseract.js) ----------
const abs = p => new URL(p, location.href).href;
let ocr = null, ocrProgress = () => { };
function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function getOcr() {
  if (!window.Tesseract) await loadScript('vendor/tesseract/tesseract.min.js');
  if (!ocr) ocr = await Tesseract.createWorker('eng', 1, {
    workerPath: abs('vendor/tesseract/worker.min.js'), corePath: abs('vendor/tesseract/core'), langPath: abs('vendor/tesseract/lang'),
    logger: m => ocrProgress(m)
  });
  return ocr;
}
const fixDigits = t => t.replace(/(\d)[Oo]|[Oo](?=\d)/g, (m, d) => d ? d + '0' : '0').replace(/(\d)[lI|]|[lI|](?=\d)/g, (m, d) => d ? d + '1' : '1');
function findNumber(text) {
  const t = fixDigits(text);
  const m = t.match(/(?:^|[^0-9])((?:TG|GG|SV|RC)?\d{1,3})\s*[\/|]\s*((?:TG|GG|SV|RC)?\d{2,3})(?![0-9])/i);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? String(parseInt(m[1], 10)) : m[1].toUpperCase();
  const tot = /^\d+$/.test(m[2]) ? String(parseInt(m[2], 10)) : null;
  return { num: n, total: tot, raw: `${m[1]}/${m[2]}` };
}
const STOP = new Set(['basic', 'stage', 'pokemon', 'pokémon', 'evolves', 'from', 'trainer', 'item', 'supporter', 'stadium', 'energy', 'tool', 'put', 'this', 'card', 'onto', 'the', 'and', 'your', 'hp', 'weakness', 'resistance', 'retreat', 'illus', 'nintendo', 'creatures', 'game', 'freak', 'length', 'weight', 'ability', 'rule']);
const norm = t => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ');

// ---------- Live-skanning: kameran är igång och appen går vidare själv när kortet känns igen ----------
function lev(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// Hur väl ett kortnamn finns i den avlästa texten (0–1), tål felstavningar
function nameSim(cardName, ocrText) {
  const cn = norm(cardName).replace(/\s+/g, ' ').trim(); const words = norm(ocrText).split(/\s+/).filter(Boolean);
  if (!cn || !words.length) return 0;
  const n = cn.split(' ').length; let best = 0;
  for (let k = Math.max(1, n - 1); k <= n + 1; k++) for (let i = 0; i + k <= words.length; i++) {
    const w = words.slice(i, i + k).join(' ');
    best = Math.max(best, 1 - lev(cn, w) / Math.max(cn.length, w.length), 1 - lev(cn.replace(/ /g, ''), w.replace(/ /g, '')) / Math.max(cn.length, w.length));
  }
  return best;
}
function cropTo(src, x, y, w, h, targetW) {
  const k = targetW / w; const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), a = d.data; let lo = 255, hi = 0; const L = new Float32Array(a.length / 4);
  for (let i = 0; i < L.length; i++) { const v = 0.299 * a[i * 4] + 0.587 * a[i * 4 + 1] + 0.114 * a[i * 4 + 2]; L[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(1, hi - lo); for (let i = 0; i < L.length; i++) { const v = (L[i] - lo) * 255 / span; a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = v; }
  g.putImageData(d, 0, 0); return c;
}
const qCache = new Map();
async function ptcgFind(q) {
  if (qCache.has(q)) return qCache.get(q);
  const j = await getJSON(`${PTCG}/cards?q=${encodeURIComponent(q)}&pageSize=100&select=id,name,number,rarity,set,images,cardmarket,tcgplayer`, ptcgHeaders());
  const r = (j.data || []).map(fromPtcg); qCache.set(q, r); return r;
}
// Ord i namnraden som kan vara kortets namn, i ordning (etiketten BASIC läses ibland som skräp före namnet)
function nameWords(t) {
  return [...new Set(t.replace(/[^\p{L}'’.\- ]/gu, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP.has(w.toLowerCase()) && lev(w.toLowerCase(), 'basic') > 1 && lev(w.toLowerCase(), 'stage') > 1))].slice(0, 3);
}
const SC = { on: false, batch: null, stream: null, hits: {}, nameOnly: {}, frames: 0, busy: false };
function openScanner(many = false) {
  if ($('#scanner')) return;
  SC.batch = many ? { last: null } : null; if (many) scanned = { items: [], missing: [] };
  const o = document.createElement('div'); o.className = many ? 'scanner many' : 'scanner'; o.id = 'scanner';
  o.innerHTML = `<video id="sv" playsinline muted autoplay></video>
    <div class="guide" id="guide"><i></i><i></i><i></i><i></i></div>
    <div class="stop"><button class="btn ${many ? '' : 'ghost '}small" id="sx">${many ? 'Klar' : 'Stäng'}</button></div>
    ${many ? '<div class="ssum" id="ssum" role="status"></div>' : ''}
    <div class="sbot">${many ? '<div id="slast"></div>' : ''}<p id="sst">Startar kameran…</p><p class="sread" id="srd"></p></div>`;
  document.body.appendChild(o); document.body.style.overflow = 'hidden';
  $('#sx').onclick = many ? finishBatch : closeScanner;
  if (many) drawBatch();
  startScanner();
}
function closeScanner() {
  SC.on = false; SC.batch = null;
  SC.lock?.release?.().catch(() => { }); SC.lock = null;
  if (SC.stream) SC.stream.getTracks().forEach(t => t.stop()); SC.stream = null;
  const o = $('#scanner'); if (o) o.remove(); document.body.style.overflow = '';
}
const sst = (t, r) => { const a = $('#sst'), b = $('#srd'); if (a && t != null) a.textContent = t; if (b && r != null) b.textContent = r; };
async function startScanner() {
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocam');
    SC.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    const v = $('#sv'); if (!v) { SC.stream.getTracks().forEach(t => t.stop()); return; }
    v.srcObject = SC.stream; await v.play().catch(() => { });
    try { const tr = SC.stream.getVideoTracks()[0]; const cap = tr.getCapabilities?.(); if (cap?.focusMode?.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { }
  } catch {
    sst('Kameran gick inte att starta. Tillåt kameran för den här sidan (i Safari: aA-menyn → Webbplatsinställningar → Kamera) och försök igen.', ''); return;
  }
  // Håll skärmen tänd medan en hel hög skannas
  if (SC.batch) navigator.wakeLock?.request('screen').then(l => { if (SC.batch) SC.lock = l; else l.release(); }).catch(() => { });
  sst('Laddar textigenkänningen… (första gången ca 3 MB)', '');
  try { ocrProgress = () => { }; await getOcr(); } catch { sst('Textigenkänningen gick inte att ladda. Kontrollera nätet och försök igen.', ''); return; }
  if (!$('#scanner')) return;
  SC.on = true; SC.hits = {}; SC.nameOnly = {}; SC.frames = 0; SC.lastNum = null;
  sst(SC.batch ? 'Håll första kortet inom ramen' : 'Håll kortet inom ramen', '');
  while (SC.on) {
    try { await scanFrame(); } catch { }
    await new Promise(r => setTimeout(r, 150));
  }
}
// Klipper ut ramens del av videon
function grabCard() {
  const v = $('#sv'), g = $('#guide'); if (!v || !g || !v.videoWidth) return null;
  const vr = v.getBoundingClientRect(), gr = g.getBoundingClientRect();
  const k = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);
  const ox = (vr.width - v.videoWidth * k) / 2, oy = (vr.height - v.videoHeight * k) / 2;
  let x = (gr.left - vr.left - ox) / k, y = (gr.top - vr.top - oy) / k, w = gr.width / k, h = gr.height / k;
  const m = 0.03; x -= w * m; y -= h * m; w *= 1 + 2 * m; h *= 1 + 2 * m;
  x = Math.max(0, x); y = Math.max(0, y); w = Math.min(w, v.videoWidth - x); h = Math.min(h, v.videoHeight - y);
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
  c.getContext('2d').drawImage(v, x, y, w, h, 0, 0, c.width, c.height); return c;
}
async function scanFrame() {
  const card = grabCard(); if (!card) return;
  const W = card.width, H = card.height, w = await getOcr();
  SC.frames++;
  // Kortnumret: nedre kanten, hela bredden (nya kort har det till vänster, äldre till höger)
  await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789/ ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' });
  // Växla mellan nedre vänstra hörnet (nya kort), nedre högra (äldre kort) och hela nederkanten
  const z = [[0, 0.87, 0.55, 0.13, 1400, 0.01], [0.45, 0.87, 0.55, 0.13, 1400, 0.03], [0, 0.84, 1, 0.16, 1600, 0]][SC.frames % 3];
  const dy = [0, 0.015, -0.015][Math.floor(SC.frames / 3) % 3]; // flytta utsnittet lite varje varv, så att en felläsning inte upprepas
  const rn = await w.recognize(cropTo(card, W * z[0], H * (z[1] + dy), W * z[2], H * Math.min(z[3], 1 - z[1] - dy), z[4]));
  if (!SC.on) return;
  let info = findNumber(rn.data.text || ''); const fresh = !!info;
  if (info) SC.lastNum = { info, f: SC.frames }; else if (SC.lastNum && SC.frames - SC.lastNum.f <= 3) info = SC.lastNum.info;
  // Namnet: översta raden, med lite olika höjd varje gång
  await w.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
  const rt = await w.recognize(cropTo(card, 0, H * Math.max(0, z[5] + dy), W * 0.85, H * 0.13, 1400));
  if (!SC.on) return;
  const nameText = (rt.data.text || '').replace(/\n/g, ' ').trim();
  const nws = nameWords(nameText), nw = nws[0] || '';
  sst(null, [nw, info?.raw].filter(Boolean).join(' · '));

  try {
    // 1) Namnet (tål felstavning) i TCGdex, sedan rätt nummer och setstorlek bland korten med det namnet
    // Sök på ordets början, och på biten efter första bokstaven om den är felläst ("firachi")
    for (const part of new Set(nws.flatMap(w => [w.slice(0, 4), w.slice(1, 5)]).filter(x => x.length === 4))) {
      const list = (await dexList(part)).map(dexBrief);
      if (!SC.on) return;
      list.forEach(c => c._s = nameSim(c.name, nameText));
      const top = list.filter(c => c._s >= 0.75).sort((a, b) => b._s - a._s);
      if (top.length) {
        const nm = top[0].name; const same = list.filter(c => c.name === nm);
        if (info) {
          let exact = null;
          for (const c of same.filter(c => sameNum(c.number, info.num)).slice(0, 6)) {
            const d = await dexDetail(c.id);
            if (!info.total || String(d.setTotal) === info.total) { exact = d; break; }
          }
          if (!SC.on) return;
          if (exact && SC.batch) return batchHit(exact, top[0]._s >= 0.85, fresh);
          if (exact) {
            SC.hits[exact.id] = (SC.hits[exact.id] || 0) + 1;
            sst(`Hittade ${exact.name} ${exact.number}/${exact.setTotal || ''}…`, null);
            if (SC.hits[exact.id] >= 2 || top[0]._s >= 0.85) return foundCard(exact, same);
            return;
          }
        }
        SC.nameOnly[nm] = (SC.nameOnly[nm] || 0) + 1;
        if (!info && SC.batch?.last && SC.batch.name === nm) { sst(`${nm} är läst. Lägg fram nästa kort.`, ''); return; }
        if (!info) {
          sst(`Ser ut som ${nm}. Håll så att kortnumret längst ner syns.`, null);
          if (SC.batch) { if (SC.nameOnly[nm] >= 6) sst(`Kan inte läsa numret på ${nm}. Prova bättre ljus, eller ta nästa kort och sök upp det här sedan.`, null); return; }
          if (SC.nameOnly[nm] >= 6) return showNameResults(nm, same, '');
          return;
        }
        if (SC.batch) return batchUnknown(nm, info, nameText, fresh);
        sst(`Ser ut som ${nm} ${info.raw}. Letar…`, null);
        if (SC.nameOnly[nm] >= 2) {
          const p = await ptcgExact(info, nameText);
          if (!SC.on) return;
          if (p) return foundCard(p, [p]);
          return showNameResults(nm, same, `Andra ${nm}-kort som finns i databasen:`, info);
        }
        return;
      }
    }
    // 2) Inget läsbart namn: kortnummer + setstorlek i reservkällan, och namnet måste ändå likna
    if (info?.total) { const p = await ptcgExact(info, nameText); if (!SC.on) return; if (p && SC.batch) return batchHit(p, false, fresh); if (p) { SC.hits[p.id] = (SC.hits[p.id] || 0) + 1; if (SC.hits[p.id] >= 2) return foundCard(p, [p]); return; } }
  } catch { sst('Kortdatabasen svarar inte just nu…', null); return; }
  if (SC.frames > 3 && !(SC.batch?.last && Date.now() - SC.batch.at < 4000)) sst('Håll kortet stilla inom ramen, med bra ljus och utan reflexer', null);
}
async function ptcgExact(info, nameText) {
  if (!info?.total) return null;
  try {
    const cands = await ptcgFind(`number:"${numKey(info.num)}" (set.printedTotal:${info.total} OR set.total:${info.total})`);
    cands.forEach(c => c._s = nameSim(c.name, nameText)); cands.sort((a, b) => b._s - a._s);
    return cands[0] && cands[0]._s >= 0.6 ? cands[0] : null;
  } catch { return null; }
}
function showNameResults(nm, cards, note, info) {
  closeScanner(); navigator.vibrate?.(40);
  const q = `${nm} ${info ? info.raw : ''}`.trim();
  S.scanLinks = info ? {
    title: `${nm} ${info.raw} finns inte i prisdatabasen än`,
    text: 'Kortet är troligen för nytt, eller ett kampanjkort som de gratis kortdatabaserna inte har lagt in ännu. Kolla priset direkt hos marknadsplatserna:',
    urls: [['Cardmarket', `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodeURIComponent(nm)}`], ['TCGplayer', `https://www.tcgplayer.com/search/pokemon/product?q=${encodeURIComponent(q)}`], ['Tradera', `https://www.tradera.com/search?q=${encodeURIComponent(q)}`], ['eBay (sålda)', `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q + ' pokemon')}&LH_Sold=1&LH_Complete=1`]]
  } : null;
  S.q = nm; S.list = cards; S.cards = []; S.total = info?.total || null; S.src = 'dex'; S.loading = false; S.error = null; S.scanErr = '';
  showMore();
  S.scanNote = note || `Skannat: ${nm}. Välj rätt version nedan, eller sök med kortnumret.`;
  if (location.hash && location.hash !== '#sok') location.hash = '#sok'; else renderSearch();
}
function foundCard(card, cands) {
  closeScanner(); navigator.vibrate?.(40);
  S.q = `${card.name} ${card.number}${card.setTotal ? '/' + card.setTotal : ''}`; S.src = card.src; S.total = null;
  S.list = [card, ...cands.filter(c => !(c.src === card.src && c.id === card.id))]; S.cards = []; showMore(); S.scanNote = 'Skannat kort. Fel kort? Välj ett annat nedan.'; S.scanErr = '';
  location.hash = `#kort/${card.src}/${encodeURIComponent(card.id)}`;
}
window.addEventListener('hashchange', () => { if ($('#scanner')) closeScanner(); });

// ---------- Skanna flera kort i rad: varje kort läggs direkt i samlingen och kameran fortsätter ----------
let scanned = { items: [], missing: [] }; // senaste omgången: items [{ card, vkey, qty }], missing ["Jirachi 012/015"]
const rowSek = r => { const p = priceOf(variants(r.card).find(v => v.key === r.vkey)); return p ? toSek(p.amount, p.cur) : null; };
const scannedSum = () => scanned.items.reduce((a, r) => ({ n: a.n + r.qty, sek: a.sek + (rowSek(r) || 0) * r.qty }), { n: 0, sek: 0 });
const cardNo = c => c.number ? c.number + (c.setTotal ? '/' + c.setTotal : '') : '';
function resetReads() { SC.hits = {}; SC.nameOnly = {}; SC.lastNum = null; }
// Lägger till eller tar bort exemplar, både i samlingen och i omgångens lista
function changeRow(r, d) {
  if (d > 0) addToCol(r.card, r.vkey, d); else takeFromCol(r.card, r.vkey, -d);
  r.qty += d; if (r.qty <= 0) scanned.items = scanned.items.filter(x => x !== r);
}
function batchHit(card, sure, fresh) {
  const b = SC.batch, id = card.src + '|' + card.id;
  // Kortet ligger kvar framför kameran: räkna det inte igen. Fler exemplar läggs till med +.
  if (b.last === id) { resetReads(); sst(!scanned.items.some(r => r.card.id === card.id) ? `${card.name} är borttaget. Lägg fram nästa kort.` : `${card.name} är med. Lägg fram nästa kort, eller tryck + om du har fler likadana.`, ''); return; }
  // Samma namn som förra kortet kan vara en felläst siffra, så kräv två nya avläsningar
  const twin = b.name === card.name;
  if (!twin || fresh) SC.hits[id] = (SC.hits[id] || 0) + 1;
  if ((SC.hits[id] || 0) < (sure && !twin ? 1 : 2)) { sst(`Hittade ${card.name} ${cardNo(card)}…`, null); return; }
  const vkey = variants(card)[0]?.key || 'std';
  let r = scanned.items.find(x => x.card.src === card.src && x.card.id === card.id && x.vkey === vkey);
  if (!r) r = { card, vkey, qty: 0 };
  scanned.items = [r, ...scanned.items.filter(x => x !== r)];
  changeRow(r, 1);
  // Numret var felläst nyss: kortet fanns visst
  if (b.miss?.nm === card.name) scanned.missing = scanned.missing.filter(k => k !== b.miss.k);
  b.miss = null;
  recordHist(`${id}|${vkey}`, rowSek(r));
  b.last = id; b.name = card.name; b.at = Date.now(); resetReads();
  navigator.vibrate?.(40);
  const g = $('#guide'); g.classList.remove('ok'); void g.offsetWidth; g.classList.add('ok');
  sst(`${card.name} tillagt. Lägg fram nästa kort.`, ''); drawBatch();
}
// Namnet går att läsa men numret finns inte i TCGdex
async function batchUnknown(nm, info, nameText, fresh) {
  const b = SC.batch, k = `${nm} ${info.raw}`;
  if (scanned.missing.includes(k)) { sst(`${k} finns inte i databasen. Ta nästa kort.`, null); return; }
  sst(`Ser ut som ${k}. Letar…`, null);
  if (!fresh) return; // numret kan vara kvar från förra kortet
  SC.nameOnly[k] = (SC.nameOnly[k] || 0) + 1;
  if (SC.nameOnly[k] < (b.name === nm ? 5 : 3)) return;
  const p = await ptcgExact(info, nameText);
  if (!SC.on) return;
  if (p) return batchHit(p, true, fresh);
  scanned.missing.push(k); b.miss = { k, nm }; b.last = null; b.name = null; b.at = Date.now(); resetReads();
  navigator.vibrate?.([40, 60, 40]); sst(`${k} finns inte i databasen och lades inte till. Ta nästa kort.`, ''); drawBatch();
}
function drawBatch() {
  const s = scannedSum(), el = $('#ssum'); if (!el) return;
  el.innerHTML = `<b>${sekFmt(s.sek)}</b><span>${s.n} kort skannade</span>${scanned.missing.length ? `<span>${scanned.missing.length} hittades inte</span>` : ''}`;
  const r = scanned.items[0], l = $('#slast');
  l.innerHTML = r ? `<div class="srow">${r.card.img ? `<img src="${esc(r.card.img)}" alt="">` : '<i></i>'}
    <div><strong>${esc(r.card.name)}</strong><small>${esc([cardNo(r.card), r.card.setName].filter(Boolean).join(' · '))}</small><em>${rowSek(r) == null ? 'Inget pris' : sekFmt(rowSek(r))}</em></div>
    <div class="stepper"><button data-d="-1" aria-label="Ta bort ett">−</button><span>${r.qty}</span><button data-d="1" aria-label="Lägg till ett till">+</button></div></div>` : '';
  l.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    changeRow(r, +b.dataset.d);
    if (r.qty <= 0) sst(`${r.card.name} borttaget. Lägg fram nästa kort.`, '');
    drawBatch();
  });
}
function finishBatch() {
  closeScanner();
  if (!scanned.items.length && !scanned.missing.length) { route(); return; }
  if (location.hash === '#skannat') route(); else location.hash = '#skannat';
}
function renderScanned() {
  if (!scanned.items.length && !scanned.missing.length) { location.replace('#samling'); return; }
  const s = scannedSum();
  view.innerHTML = `<h1>Skannade kort</h1>
    <div class="total"><div class="lbl" style="color:var(--mute);font-size:14px">Värde på korten du skannade</div>
      <div class="big">${sekFmt(s.sek)}</div>
      <div class="row"><span>${s.n} kort tillagda i samlingen</span><span>Hela samlingen: ${sekFmt(totals().sum)}</span></div>
      <div class="tools"><button class="btn small" id="again">Skanna fler</button><a class="btn ghost small" href="#samling">Visa samlingen</a></div></div>
    ${scanned.missing.length ? `<div class="panel"><h2>Hittades inte</h2><p class="note" style="margin-top:6px">De här korten finns inte i prisdatabasen och lades inte till:</p><ul class="miss">${scanned.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul></div>` : ''}
    <div class="slist">${scanned.items.map((r, i) => {
      const vs = variants(r.card), k = rowSek(r);
      return `<div class="srow" data-i="${i}">${r.card.img ? `<img src="${esc(r.card.img)}" alt="" loading="lazy">` : '<i></i>'}
        <div><strong><a href="#kort/${esc(r.card.src)}/${encodeURIComponent(r.card.id)}">${esc(r.card.name)}</a></strong><small>${esc([cardNo(r.card), r.card.setName].filter(Boolean).join(' · '))}</small><em>${k == null ? 'Inget pris' : sekFmt(k * r.qty)}</em>
        ${vs.length > 1 ? `<select aria-label="Variant av ${esc(r.card.name)}">${vs.map(v => `<option value="${v.key}" ${v.key === r.vkey ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>` : ''}</div>
        <div class="stepper"><button data-d="-1" aria-label="Ta bort ett">−</button><span>${r.qty}</span><button data-d="1" aria-label="Lägg till ett till">+</button></div></div>`;
    }).join('')}</div>`;
  $('#again').onclick = () => openScanner(true);
  view.querySelectorAll('[data-i]').forEach(el => {
    const r = scanned.items[+el.dataset.i];
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { changeRow(r, +b.dataset.d); renderScanned(); });
    const sel = el.querySelector('select');
    if (sel) sel.onchange = () => {
      const q = r.qty; takeFromCol(r.card, r.vkey, q); r.vkey = sel.value; addToCol(r.card, r.vkey, q);
      const same = scanned.items.find(x => x !== r && x.card.id === r.card.id && x.card.src === r.card.src && x.vkey === r.vkey);
      if (same) { r.qty += same.qty; scanned.items = scanned.items.filter(x => x !== same); }
      renderScanned();
    };
  });
}

// ---------- Routning ----------
function route() {
  const h = location.hash || '#sok';
  const tab = h.startsWith('#samling') || h === '#skannat' ? 'samling' : 'sok';
  document.querySelectorAll('.tabs a').forEach(a => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (ro) { ro.disconnect(); ro = null; }
  const m = h.match(/^#kort\/(ptcg|dex)\/(.+)$/);
  if (m) { window.scrollTo(0, 0); renderCard(m[1], decodeURIComponent(m[2])); return; }
  if (h === '#skannat') { window.scrollTo(0, 0); renderScanned(); return; }
  if (tab === 'samling') { window.scrollTo(0, 0); renderCollection(); return; }
  renderSearch();
}
window.addEventListener('scroll', () => { if ((location.hash || '#sok') === '#sok') S.scroll = window.scrollY; }, { passive: true });
window.addEventListener('hashchange', route);

loadRates().then(() => { route(); recordTotal(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadSw = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSw && !reloaded && !$('#scanner')) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => { });
}
})();
