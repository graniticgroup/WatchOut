// WatchOut front end. Reads Firestore when firebase-config.js is filled in; otherwise shows sample data.
import { firebaseConfig } from './firebase-config.js';

const LIVE = !!(firebaseConfig && firebaseConfig.projectId);
const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- constants ----------
const CONDS = ['全新', '99新', '95新', '9成新', '其他二手'];
const ACCS = ['全套（盒+保卡）', '有保卡', '有盒', '單錶'];
const MONTHS = []; { const t = new Date(); for (let i = 11; i >= 0; i--) { const d = new Date(t.getFullYear(), t.getMonth() - i, 1); MONTHS.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); } }
let FX = 4.10;
const accIdx = a => { a = a || []; const box = a.includes('盒'), card = a.includes('保卡'); return box && card ? 0 : card ? 1 : box ? 2 : 3; };
const slug = id => String(id).replace(/[^A-Za-z0-9]+/g, '-');

let MODELS = [], DATA = [], NEWS = [];
const loaded = new Set();

// ---------- sample data (used when Firebase is not configured) ----------
function demo() {
  MODELS = [
    { id: '126610LN', brand: 'Rolex', zh: '勞力士', name: 'Submariner Date', nick: '黑水鬼', from: 2020, to: 2026, hk: 86600, tw: 371000, p: 1.22, twp: 1.30 },
    { id: '126710BLRO', brand: 'Rolex', zh: '勞力士', name: 'GMT-Master II', nick: '百事圈', from: 2018, to: 2026, hk: 93700, tw: 401000, p: 1.45, twp: 1.55 },
    { id: '126500LN', brand: 'Rolex', zh: '勞力士', name: 'Cosmograph Daytona', nick: '迪通拿', from: 2023, to: 2026, hk: 126300, tw: 540000, p: 1.95, twp: 2.05 },
    { id: '5711-1A', brand: 'Patek Philippe', zh: '百達翡麗', name: 'Nautilus', nick: '鸚鵡螺', from: 2012, to: 2021, hk: 265000, tw: 1130000, p: 3.6, twp: 3.75 },
    { id: '15510ST', brand: 'Audemars Piguet', zh: '愛彼', name: 'Royal Oak', nick: '皇家橡樹', from: 2022, to: 2026, hk: 232000, tw: 990000, p: 1.85, twp: 1.95 },
    { id: '310.30.42.50.01.002', brand: 'Omega', zh: '歐米茄', name: 'Speedmaster Moonwatch', nick: '登月錶', from: 2021, to: 2026, hk: 56900, tw: 243000, p: .78, twp: .84 },
    { id: 'M79030N', brand: 'Tudor', zh: '帝舵', name: 'Black Bay 58', nick: '小黑灣', from: 2018, to: 2026, hk: 31900, tw: 136000, p: .74, twp: .80 }
  ];
  const CF = [1.08, 1, .93, .86, .82], AF = [1, .95, .9, .84];
  let s = 20261213; const r = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  for (const m of MODELS) for (const mk of ['hk', 'tw']) for (let mi = 0; mi < 12; mi++) for (let k = 5 + Math.floor(r() * 5); k > 0; k--) {
    const yr = m.from + Math.floor(r() * (m.to - m.from + 1));
    const ci = r() < .25 ? 0 : 1 + Math.min(3, Math.floor(r() * r() * 4 + (2026 - yr) / 5)), ai = Math.floor(r() * r() * 4);
    const base = mk === 'hk' ? m.hk * m.p : (m.tw / FX) * m.twp;
    const hkd = base * (1 - .012 * (2026 - yr)) * CF[ci] * AF[ai] * (1 + (mi - 6) * (m.p > 1.5 ? .006 : .002)) * (.94 + r() * .12);
    const cur = mk === 'hk' ? 'HKD' : 'TWD', step = cur === 'HKD' ? 500 : 5000, amt = Math.round((cur === 'HKD' ? hkd : hkd * FX) / step) * step;
    DATA.push({ m: m.id, mk, yr, ci, ai, cur, amt, hkd: cur === 'HKD' ? amt : amt / FX, month: MONTHS[mi], mi, inf: r() < .28, jy: (r() - .5) * .5 });
  }
  MODELS.forEach(m => loaded.add(m.id));
  NEWS = [
    { t: '百達翡麗推出新款 Nautilus 5810/1G', d: '5711 停產後，Nautilus 系列在 Watches & Wonders 2026 迎來 41mm 白金藍面新作。', src: 'Avi & Co.', u: 'https://www.aviandco.com/industry-insights-highlights-from-watches-and-wonders-2026' },
    { t: '愛彼首次參展 Watches & Wonders', d: 'AP 2026 年首度加入日內瓦錶展，並發表全新 Neo Frame 跳時系列。', src: "Bob's Watches", u: 'https://www.bobswatches.com/rolex-blog/editorial/watches-and-wonders.html' },
    { t: 'Swatch × 愛彼 Royal POP 正式亮相', d: '繼 MoonSwatch 之後，Swatch 再與高級品牌聯名，今次對象是愛彼 Royal Oak。', src: 'duPont REGISTRY', u: 'https://news.dupontregistry.com/blogs/watches/tagged/tag%20heuer?page=4' },
    { t: '勞力士 2026 年公價上調', d: '勞力士新年起調整多款型號公價，會直接影響二手叫價相對公價的溢價。', src: 'Professional Watches', u: 'https://professionalwatches.com/news/' },
    { t: '2025 年瑞士鐘錶出口跌 1.7%', d: '瑞士鐘錶業聯會公布全年出口約 255 億瑞士法郎，對 2026 年前景審慎。', src: 'Monochrome Watches', u: 'https://monochrome-watches.com/swiss-watch-exports-down-2-percent-to-chf-25-billion-in-2025-mild-contraction-amid-challenging-times' },
    { t: '百達翡麗米蘭大型錶展', d: '第七屆 Watch Art Grand Exhibition 選址米蘭，於 2026 年 10 月舉行。', src: 'Watch Collecting Lifestyle', u: 'https://www.watchcollectinglifestyle.com/home?offset=1770306568829' }
  ];
}

// ---------- Firestore ----------
let fs;
async function live() {
  const { initializeApp } = await import(SDK + 'firebase-app.js');
  const F = await import(SDK + 'firebase-firestore.js');
  const db = F.getFirestore(initializeApp(firebaseConfig));
  fs = { db, F };
  const [ms, ns, fx] = await Promise.all([
    F.getDocs(F.collection(db, 'models')),
    F.getDocs(F.query(F.collection(db, 'news'), F.orderBy('publishedAt', 'desc'), F.limit(6))),
    F.getDoc(F.doc(db, 'fxRates', MONTHS[11]))
  ]);
  if (fx.exists()) FX = fx.data().hkdToTwd || FX;
  MODELS = ms.docs.map(d => { const x = d.data(); return {
    id: d.id, brand: x.brand || '', zh: x.nameZh || '', name: x.name && x.name !== d.id ? x.name : '', nick: (x.aliases || []).join(' / '),
    from: x.yearFrom || 2000, to: x.yearTo || new Date().getFullYear(), hk: x.retailHKD || 0, tw: x.retailTWD || 0,
    photo: x.photoUrl || '', credit: x.photoCredit || '', license: x.photoLicense || '', page: x.photoPage || '', stats: x.stats || null
  }; }).sort((a, b) => ((b.stats?.hk?.n || 0) + (b.stats?.tw?.n || 0)) - ((a.stats?.hk?.n || 0) + (a.stats?.tw?.n || 0)));
  NEWS = ns.docs.map(d => { const x = d.data(); return { t: x.title, d: x.summary, src: x.sourceName, u: x.url }; });
  // Official brand photos (public/photos.json) take priority over the free photos stored in Firestore.
  const OFF = await fetch('photos.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  for (const m of MODELS) { const o = OFF[m.id]; if (o && o.url) Object.assign(m, { photo: o.url, photo2: o.url2 || '', credit: o.credit || ((o.note ? o.note + ' · ' : '') + (o.brand || m.brand) + ' 官方網站'), license: '', page: o.page || '' }); }
}
async function loadModel(id) {
  if (loaded.has(id) || !fs) return;
  const { db, F } = fs;
  const snap = await F.getDocs(F.query(F.collection(db, 'listings'), F.where('model', '==', id), F.where('referenceMonth', '>=', MONTHS[0])));
  for (const d of snap.docs) {
    const x = d.data(); const mi = MONTHS.indexOf(x.referenceMonth);
    if (mi < 0 || x.duplicateOf || !x.priceHKD || !x.market) continue;
    const ci = Math.max(0, CONDS.indexOf(x.condition === '二手' ? '其他二手' : x.condition));
    DATA.push({ m: id, mk: x.market, yr: x.productionYear || null, ci, ai: accIdx(x.accessories), cur: x.currency, amt: x.listingPrice,
      hkd: x.priceHKD, month: x.referenceMonth, mi, inf: x.currencySource !== 'text', jy: (Math.random() - .5) * .5, added: hkDate(x.createdAt) });
  }
  loaded.add(id);
  const m = MODELS.find(x => x.id === id), ys = DATA.filter(d => d.m === id && d.yr).map(d => d.yr);
  if (m && ys.length) { m.from = Math.min(...ys); m.to = Math.max(...ys); }
}

// ---------- state & helpers ----------
const st = { mk: 'hk', cur: 'HKD', model: null, brand: '全部', q: '', cond: new Set([1, 2, 3, 4]), acc: new Set([0, 1, 2, 3]), show: 15, sel: -1 };
const probe = document.createElement('i'); probe.style.display = 'none'; document.body.appendChild(probe);
const css = n => { probe.style.color = `var(${n})`; const m = getComputedStyle(probe).color.match(/\d+/g); return m ? '#' + m.slice(0, 3).map(v => (+v).toString(16).padStart(2, '0')).join('') : '#888888'; };
const mix = (a, b, t) => { const h = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)); const A = h(a), B = h(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const val = h => st.cur === 'HKD' ? h : h * FX;
const fmt = v => (st.cur === 'HKD' ? 'HK$' : 'NT$') + Math.round(v).toLocaleString('en-US');
const short = v => { v = Math.round(v); return (st.cur === 'HKD' ? 'HK$' : 'NT$') + (v >= 1e4 ? (v / 1e4).toFixed(v >= 1e6 ? 0 : 1) + '萬' : v.toLocaleString()); };
const retH = m => st.mk === 'hk' ? m.hk : (m.tw ? m.tw / FX : 0);
const med = a => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
const pct = v => (v >= 0 ? '+' : '') + v.toFixed(0) + '%';
const drawn = m => `<svg viewBox="0 0 100 140" aria-hidden="true"><rect x="34" y="0" width="32" height="40" rx="5" fill="#b9bec3"/><rect x="34" y="100" width="32" height="40" rx="5" fill="#b9bec3"/><circle cx="50" cy="70" r="38" fill="#c9cdd1"/><circle cx="50" cy="70" r="34" fill="#2a2f33"/><circle cx="50" cy="70" r="27" fill="#15181a"/><g stroke="#eee" stroke-linecap="round"><line x1="50" y1="70" x2="50" y2="52" stroke-width="3"/><line x1="50" y1="70" x2="63" y2="76" stroke-width="2.4"/></g><circle cx="50" cy="70" r="2.4" fill="#d8b04a"/></svg>`;
const pic = m => m.photo ? `<img src="${esc(m.photo)}" alt="${esc(m.brand + ' ' + m.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" title="${esc('相片：' + [m.credit, m.license].filter(Boolean).join(' · '))}">` : drawn(m);
function stats(m) {
  if (LIVE && m.stats) { const s = m.stats[st.mk] || {}; const md = val(s.median || 0), r = val(retH(m)); return { md, prem: md && r ? (md / r - 1) * 100 : null, n: s.n || 0 }; }
  const a = DATA.filter(d => d.m === m.id && d.mk === st.mk && d.mi >= 9).map(d => val(d.hkd)), md = med(a), r = val(retH(m));
  return { md, prem: md && r ? (md / r - 1) * 100 : null, n: DATA.filter(d => d.m === m.id && d.mk === st.mk).length };
}

// ---------- home ----------
const match = m => { const q = st.q.trim().toLowerCase(); return !q || [m.brand, m.zh, m.name, m.nick, m.id].join(' ').toLowerCase().includes(q); };
function brands() {
  const BR = ['全部', ...new Set(MODELS.map(m => m.brand))];
  $('brands').innerHTML = BR.map(b => `<button data-b="${esc(b)}" aria-pressed="${b === st.brand}">${esc(b)}</button>`).join('');
}
$('brands').onclick = e => { const b = e.target.closest('button'); if (!b) return; st.brand = b.dataset.b; for (const x of $('brands').children) x.setAttribute('aria-pressed', x === b); grid(); };
function grid() {
  let list = MODELS.filter(m => (st.brand === '全部' || m.brand === st.brand) && match(m));
  const top = !st.q.trim() && st.brand === '全部';
  if (top) list = list.slice(0, 10); // front page: the 10 models with the most listings
  $('ghd').textContent = st.q.trim() ? `搜尋結果（${list.length}）` : top ? '熱門型號 · 叫價最多的 10 款' : st.brand;
  $('empty').hidden = list.length > 0;
  $('grid').innerHTML = list.map(m => { const x = stats(m); return `<a class="card" href="#m-${slug(m.id)}"><div class="ph">${pic(m)}</div><div class="cb"><div class="b">${esc(m.brand)} ${esc(m.zh)}</div><h3>${esc([m.name, m.id].filter(Boolean).join(' '))}</h3><div class="pr"><b>${x.md ? short(x.md) : '—'}</b>${x.prem == null ? '' : `<span class="${x.prem >= 0 ? 'up' : 'dn'}">${pct(x.prem)} 對公價</span>`}</div><div class="note">${st.mk === 'hk' ? '香港' : '台灣'} · 近 3 個月中位叫價 · ${x.n} 個叫價</div></div></a>`; }).join('');
}
function sug() {
  const q = st.q.trim(), list = q ? MODELS.filter(match).slice(0, 6) : [];
  $('sug').hidden = !list.length; st.sel = -1;
  $('sug').innerHTML = list.map(m => `<button data-id="${esc(m.id)}">${pic(m)}<span>${esc([m.brand, m.name, m.id].filter(Boolean).join(' '))}<small>${esc([m.zh, m.nick].filter(Boolean).join(' · '))}</small></span></button>`).join('');
}
$('q').oninput = e => { st.q = e.target.value; grid(); sug(); };
$('q').onkeydown = e => {
  const b = [...$('sug').querySelectorAll('button')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!b.length) return; st.sel = (st.sel + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length; b.forEach((x, i) => x.classList.toggle('on', i === st.sel)); }
  else if (e.key === 'Enter') { const t = b[st.sel < 0 ? 0 : st.sel]; if (t) location.hash = 'm-' + slug(t.dataset.id); }
  else if (e.key === 'Escape') $('sug').hidden = true;
};
$('sug').onclick = e => { const b = e.target.closest('button'); if (b) location.hash = 'm-' + slug(b.dataset.id); };
document.addEventListener('click', e => { if (!e.target.closest('.sbox')) $('sug').hidden = true; });
const news = () => { $('news').innerHTML = NEWS.map(n => `<a href="${esc(n.u)}" target="_blank" rel="noopener"><h3>${esc(n.t)}</h3><p>${esc(n.d)}</p><div class="src">${esc(n.src)} ↗</div></a>`).join('') || '<p class="note">暫時未有新聞。</p>'; };

// ---------- model page ----------
const chipRow = (el, label, arr, set, off = 0) => {
  el.innerHTML = `<span class="lab">${label}</span>` + arr.map((t, j) => { const i = j + off; return `<button data-i="${i}" aria-pressed="${set.has(i)}">${t}</button>`; }).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i; set.has(i) && [...set].filter(x => x >= off).length > 1 ? set.delete(i) : set.add(i); b.setAttribute('aria-pressed', set.has(i)); model(); };
};
chipRow($('fCond'), '二手', CONDS.slice(1), st.cond, 1); chipRow($('fAcc'), '配件', ACCS, st.acc);
$('more').onclick = () => { st.show += 20; table(); };
const charts = [];
function model() {
  const m = MODELS.find(x => x.id === st.model); if (!m) return;
  const d = DATA.filter(x => x.mk === st.mk && x.m === m.id && (x.ci === 0 || st.cond.has(x.ci)) && st.acc.has(x.ai));
  $('mph').innerHTML = pic(m) + (m.photo2 ? pic({ ...m, photo: m.photo2 }) : ''); $('mph').classList.toggle('two', !!m.photo2);
  $('mt').textContent = `${m.brand} ${m.name || m.id}`;
  $('ms').textContent = [m.id, [m.zh, m.nick].filter(Boolean).join(' '), `${st.mk === 'hk' ? '香港' : '台灣'}市場`, `${d.length} 個叫價`].filter(Boolean).join(' · ');
  $('credit').innerHTML = m.photo ? `相片：${m.page ? `<a href="${esc(m.page)}" target="_blank" rel="noopener">${esc(m.credit)}</a>` : esc(m.credit)}${m.license ? '（' + esc(m.license) + '）' : ''}` : (LIVE ? '' : '示範數據：全部叫價均為模擬。');
  const ret = val(retH(m)), NEW = d.filter(x => x.ci === 0), USED = d.filter(x => x.ci > 0);
  const k3 = a => { const v = med(a.filter(x => x.mi >= 9).map(x => val(x.hkd))); return v ? [short(v), ret ? pct((v / ret - 1) * 100) : '', v >= ret ? 'up' : 'dn'] : ['—', '', '']; };
  const [a0, p0, c0] = k3(NEW), [a1, p1, c1] = k3(USED);
  const sub = (p, c, a) => `<span class="${c}">${p ? p + ' 對公價' : a === '—' ? '近 3 個月未有叫價' : ''}</span>`;
  $('kpis').innerHTML = `<div><span class="note">全新 · 近 3 個月中位</span><b>${a0}</b>${sub(p0, c0, a0)}</div><div><span class="note">二手 · 近 3 個月中位</span><b>${a1}</b>${sub(p1, c1, a1)}</div><div><span class="note">公價</span><b>${ret ? short(ret) : '—'}</b></div><div><span class="note">叫價數量（12 個月）</span><b>${d.length}</b><span class="note">全新 ${NEW.length} · 二手 ${USED.length}</span></div>`;
  const acc = css('--acc'), lo = mix(css('--panel'), acc, .2), ink = css('--ink'), mute = css('--mute'), line = css('--line');
  $('y0').textContent = m.from; $('y1').textContent = m.to; $('gbar').style.background = `linear-gradient(90deg,${lo},${acc})`;
  // X axis = reference month, Y axis = price. Show from the first month with data (at least the last 3 months).
  const first = d.length ? Math.min(...d.map(x => x.mi)) : 9, x0 = Math.min(first, 9);
  const ys = d.map(x => val(x.hkd)).concat(ret ? [ret] : []), ymin = ys.length ? Math.min(...ys) * .95 : 0, ymax = ys.length ? Math.max(...ys) * 1.03 : 1;
  [NEW, USED].forEach((set, i) => {
    $('n' + i).textContent = `${set.length} 個叫價`;
    const pts = set.map(x => ({ x: x.mi + x.jy * 1.2, y: Math.round(val(x.hkd)), o: x }));
    // Trend: median asking price of each month that has listings
    const trend = []; for (let mi = x0; mi <= 11; mi++) { const a = set.filter(x => x.mi === mi).map(x => val(x.hkd)); if (a.length) trend.push({ x: mi, y: Math.round(med(a)), n: a.length }); }
    const ds = [{ type: 'scatter', data: pts, pointRadius: 5, pointHoverRadius: 8, pointBackgroundColor: pts.map(p => mix(lo, acc, p.o.yr ? (p.o.yr - m.from) / Math.max(1, m.to - m.from) : .5)), pointBorderColor: 'rgba(255,255,255,.75)', pointBorderWidth: 1, order: 2 },
      { type: 'line', data: trend, borderColor: ink, backgroundColor: ink, borderWidth: 3, pointRadius: 4, pointHoverRadius: 6, tension: 0, order: 1, trend: true }];
    if (ret) ds.push({ type: 'line', data: [{ x: x0 - .5, y: ret }, { x: 11.5, y: ret }], borderColor: ink, borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0, order: 3 });
    const opt = { responsive: true, maintainAspectRatio: false, animation: matchMedia('(prefers-reduced-motion:reduce)').matches ? false : { duration: 300 },
      plugins: { legend: { display: false }, tooltip: { filter: t => t.datasetIndex < 2, displayColors: false, padding: 10, bodyFont: { size: 14, family: '"Noto Sans TC", system-ui, sans-serif' },
        callbacks: { title: () => '', label: c => { if (c.datasetIndex === 1) return [`${MONTHS[c.raw.x]} 中位數：${fmt(c.raw.y)}`, `${c.raw.n} 個叫價`]; const o = c.raw.o; return [`價錢：${fmt(c.raw.y)}`, `製造年份：${o.yr || '未註明'}`, `狀態：${CONDS[o.ci]}`, `配件：${ACCS[o.ai]}`, ...(o.added ? [`新增日期：${o.added}`] : [])]; } } } },
      scales: { x: { type: 'linear', min: x0 - .5, max: 11.5, afterBuildTicks: ax => { ax.ticks = MONTHS.map((_, j) => ({ value: j })).filter(t => t.value >= x0); }, title: { display: true, text: '參考月份', color: mute }, ticks: { color: mute, callback: v => MONTHS[v] || '', maxRotation: 0, autoSkip: true }, grid: { color: line } },
        y: { type: 'linear', suggestedMin: ymin, suggestedMax: ymax, title: { display: true, text: '叫價 (' + st.cur + ')', color: mute }, ticks: { color: mute, callback: v => short(v), maxTicksLimit: 7 }, grid: { color: line } } } };
    const box = $('cv' + i).parentNode; box.querySelector('p')?.remove();
    if (charts[i]) { charts[i].destroy(); charts[i] = null; }
    if (!window.Chart) { box.insertAdjacentHTML('beforeend', '<p>圖表程式庫未能載入。</p>'); return; }
    charts[i] = new Chart($('cv' + i), { data: { datasets: ds }, options: opt });
    if (!pts.length) box.insertAdjacentHTML('beforeend', '<p>暫時未有叫價</p>');
  });
  table();
}
// Firestore Timestamp -> date the listing was added, in Hong Kong time (YYYY-MM-DD)
function hkDate(t) { const ms = t && (t.toMillis ? t.toMillis() : t.seconds * 1000); return ms ? new Date(ms + 8 * 3600e3).toISOString().slice(0, 10) : ''; }
function table() {
  const m = MODELS.find(x => x.id === st.model);
  const all = DATA.filter(x => x.mk === st.mk && x.m === m.id && (x.ci === 0 || st.cond.has(x.ci)) && st.acc.has(x.ai)).sort((a, b) => b.mi - a.mi || String(b.added || '').localeCompare(String(a.added || '')) || b.hkd - a.hkd);
  $('lcount').textContent = `共 ${all.length} 個叫價（已剔除重覆帖文）`;
  $('tb').innerHTML = all.slice(0, st.show).map(x => `<tr><td>${esc(x.month)}</td><td>${esc(x.added || '—')}</td><td>${esc(x.yr || '—')}</td><td>${CONDS[x.ci]}</td><td>${ACCS[x.ai]}</td><td class="n">${retH(m) ? fmt(val(retH(m))) : '—'}</td><td class="n">${fmt(val(x.hkd))}</td><td>${x.cur !== st.cur ? `<span class="tag fx">原價 ${x.cur === 'HKD' ? 'HK$' : 'NT$'}${Number(x.amt).toLocaleString()}</span>` : ''}${x.inf ? '<span class="tag">貨幣推斷</span>' : ''}</td></tr>`).join('');
  $('more').hidden = all.length <= st.show;
}

// ---------- routing & toggles ----------
async function route() {
  const h = location.hash.slice(1), m = MODELS.find(x => 'm-' + slug(x.id) === h);
  $('home').hidden = !!m; $('model').hidden = !m;
  if (m) {
    if (st.model !== m.id) { st.model = m.id; st.show = 15; }
    if (!loaded.has(m.id)) { $('mt').textContent = '載入中…'; try { await loadModel(m.id); } catch (e) { console.error(e); $('ms').textContent = '載入失敗：' + e.message; return; } }
    model(); scrollTo(0, 0);
  } else grid();
}
const refresh = () => $('model').hidden ? grid() : model();
const setMk = mk => { st.mk = mk; document.documentElement.dataset.m = mk; $('m-hk').setAttribute('aria-pressed', mk === 'hk'); $('m-tw').setAttribute('aria-pressed', mk === 'tw'); refresh(); };
$('m-hk').onclick = () => setMk('hk'); $('m-tw').onclick = () => setMk('tw');
for (const c of ['HKD', 'TWD']) $('c-' + c).onclick = () => { st.cur = c; $('c-HKD').setAttribute('aria-pressed', c === 'HKD'); $('c-TWD').setAttribute('aria-pressed', c === 'TWD'); refresh(); };
addEventListener('hashchange', route);
new MutationObserver(() => { if (!$('model').hidden) model(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ---------- start ----------
(async () => {
  try { if (LIVE) await live(); else demo(); }
  catch (e) { console.error(e); demo(); $('mode').textContent = '未能連接資料庫，暫時顯示示範數據。'; }
  if (!$('mode').textContent) $('mode').textContent = LIVE ? `資料來源：Facebook 錶友群組 · 匯率 1 HKD = ${FX.toFixed(2)} TWD` : '示範數據：價格為模擬數字。';
  brands(); news(); route();
})();
