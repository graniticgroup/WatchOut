'use strict';
// WatchOut backend: one HTTPS endpoint that Muse calls every day.
//   POST /ingest   header  x-api-key: <INGEST_KEY>
//   body { listings: [...], news: [...] }   (format in MUSE_PROMPT.md)
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const P = require('./lib/parse');
const { findPhoto } = require('./lib/photo');

initializeApp();
const db = getFirestore();
const INGEST_KEY = defineSecret('INGEST_KEY');

// ---------- exchange rate (1 HKD → TWD), cached per month ----------
const fxCache = {};
async function fxFor(month) {
  if (fxCache[month]) return fxCache[month];
  const ref = db.doc(`fxRates/${month}`);
  const snap = await ref.get();
  if (snap.exists) return (fxCache[month] = snap.data().hkdToTwd);
  let rate = 4.1;
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/HKD');
    const j = await r.json();
    if (j && j.rates && j.rates.TWD) rate = j.rates.TWD;
  } catch (e) { console.warn('fx fetch failed, using 4.1', e.message); }
  // Only lock in the rate for the current month; past months keep whatever was stored first.
  await ref.set({ hkdToTwd: rate, fetchedAt: FieldValue.serverTimestamp() }, { merge: true });
  return (fxCache[month] = rate);
}

async function ensureModel(id, brand, name, year) {
  const ref = db.doc(`models/${id}`);
  const snap = await ref.get();
  if (snap.exists) {
    const d = snap.data(), upd = {};
    if (year && (!d.yearFrom || year < d.yearFrom)) upd.yearFrom = year;
    if (year && (!d.yearTo || year > d.yearTo)) upd.yearTo = year;
    if (!d.photoUrl && !d.photoChecked) Object.assign(upd, (await findPhoto(d.brand, d.name, id)) || {}, { photoChecked: true });
    if (Object.keys(upd).length) await ref.update(upd);
    return { ...d, ...upd };
  }
  // A diamond-dial (-DIA) or black / white (-BLK / -WHT) model takes its name and photo from the plain reference.
  const vm = id.match(/^(.+)-(DIA|BLK|WHT)$/), tag = vm && { DIA: '鑽面', BLK: '黑面', WHT: '白面' }[vm[2]];
  const base = vm ? ((await db.doc(`models/${vm[1]}`).get()).data() || null) : null;
  const photo = base && base.photoUrl ? { photoUrl: base.photoUrl, photoCredit: base.photoCredit || '', photoLicense: base.photoLicense || '', photoPage: base.photoPage || '' }
    : ((await findPhoto(brand, name, id)) || {});
  const fam = brand === 'Rolex' ? P.rolexFamily(id) : null;
  const keep = n => n && fam && String(n).startsWith(fam) ? n : null;   // "Datejust 41" is more precise than "Datejust"
  const doc = { brand, name: tag ? `${(base && base.name) || keep(name) || fam || name || vm[1]} ${tag}` : (keep(name) || fam || name || id), ref: id, aliases: vm ? [vm[1], tag] : [], nameZh: '',
    retailHKD: 0, retailTWD: 0, yearFrom: year || null, yearTo: year || null, ...photo, photoChecked: true, createdAt: FieldValue.serverTimestamp() };
  await ref.set(doc);
  return doc;
}

// ---------- per-model summary used by the front page cards ----------
async function refreshStats(id) {
  const since = P.monthsAgo(2), since12 = P.monthsAgo(11);
  const snap = await db.collection('listings').where('model', '==', id).where('referenceMonth', '>=', since12).get();
  const stats = {};
  for (const mk of ['hk', 'tw']) {
    const rows = snap.docs.map(d => d.data()).filter(d => d.market === mk && !d.duplicateOf);
    const recent = rows.filter(d => d.referenceMonth >= since);
    stats[mk] = {
      n: rows.length,
      median: P.median(recent.map(d => d.priceHKD)),
      newMedian: P.median(recent.filter(d => d.condition === '全新').map(d => d.priceHKD)),
      usedMedian: P.median(recent.filter(d => d.condition !== '全新').map(d => d.priceHKD))
    };
  }
  await db.doc(`models/${id}`).update({ stats, statsAt: FieldValue.serverTimestamp() });
}

// ---------- one post ----------
async function ingestListing(x) {
  const groupId = String(x.groupId || '').replace(/[^\w.-]/g, '');
  const postId = String(x.postId || '').replace(/[^\w.-]/g, '');
  if (!groupId || !postId) return { skip: 'missing groupId/postId' };
  const id = `${groupId}_${postId}`;
  const ref = db.doc(`listings/${id}`);
  const brand = P.normBrand(x.brand), cr = P.canonRef(x.model, brand);
  const dial = cr.dial || (x.dial ? P.dialFromText(x.dial) || String(x.dial).slice(0, 20) : null) || P.dialFromText(x.text);
  const model = P.splitByDial(cr.ref, dial);
  const existing = await ref.get();
  if (existing.exists) {
    // A post first stored without a dial or full reference (a hidden pool such as 126500LN or 116610),
    // now re-sent with one: move it to the right model.
    const e = existing.data();
    const digits = String(e.model).match(/^\d+/);
    if (P.HIDDEN_POOLS.has(e.model) && model !== e.model && !P.HIDDEN_POOLS.has(model) && digits && model.startsWith(digits[0])) {
      const m = await ensureModel(model, brand || e.brand, x.modelName, e.productionYear);
      await ref.update({ model, modelName: m.name, dial });
      return { ok: true, model, moved: true };
    }
    return { skip: 'already stored' };
  }
  if (P.DIAL_REQUIRED.has(model)) return { skip: 'dial unknown: send dial 黑面 or 白面' };
  if (P.AMBIGUOUS_REFS[model]) return { skip: `reference incomplete: send one of ${P.AMBIGUOUS_REFS[model].join(' / ')}` };
  const price = P.parsePrice(x.listingPrice);
  if (!brand || !model) return { skip: 'no brand/model' };
  if (!price) return { skip: 'no price' };
  const postedAt = x.postedAt ? new Date(x.postedAt) : new Date();
  if (isNaN(postedAt)) return { skip: 'bad postedAt' };
  const referenceMonth = P.monthOf(postedAt);
  const year = parseInt(x.productionYear, 10) || null;
  const text = String(x.text || '').slice(0, 4000);

  const m = await ensureModel(model, brand, x.modelName, year);
  const fx = await fxFor(referenceMonth);
  const refHKD = m.retailHKD || (m.stats && (m.stats.hk.median || m.stats.tw.median)) || 0;
  const cur = P.inferCurrency({ currency: x.currency, currencyEvidence: x.currencyEvidence, text, location: x.location, phone: x.phone, price, refHKD, fx });
  if (!cur.currency) return { skip: 'currency unknown' };

  const priceHKD = cur.currency === 'HKD' ? price : Math.round(price / fx);
  const doc = {
    brand, model, modelName: m.name,
    productionYear: year,
    condition: P.normCondition(x.condition, text),
    accessories: P.normAccessories(x.accessories, text),
    dial: dial || null,
    originalPrice: cur.market === 'hk' ? (m.retailHKD || P.parsePrice(x.originalPrice) || null) : (m.retailTWD || P.parsePrice(x.originalPrice) || null),
    listingPrice: price, currency: cur.currency, currencySource: cur.source, market: cur.market,
    priceHKD, priceTWD: cur.currency === 'TWD' ? price : Math.round(price * fx), fxRate: fx,
    referenceMonth, postedAt: postedAt.toISOString(),
    authorHash: P.sha(x.authorId || x.authorName || 'unknown'),
    duplicateOf: null,
    createdAt: FieldValue.serverTimestamp()
  };

  // Re-post check against the same seller's posts for this model.
  const same = await db.collection('listings').where('authorHash', '==', doc.authorHash).where('model', '==', model).get();
  const hit = same.docs.find(d => !d.data().duplicateOf && P.isRepost(doc, d.data()));
  if (hit) {
    if (new Date(hit.data().postedAt) <= postedAt) doc.duplicateOf = hit.id;
    else await hit.ref.update({ duplicateOf: id }); // the new one is older: it becomes the original
  }
  await ref.set(doc);
  // Post text, link and seller details stay in a collection the website cannot read.
  await db.doc(`listingPrivate/${id}`).set({ groupId, postId, url: String(x.postUrl || ''), authorName: String(x.authorName || ''), rawText: text,
    location: String(x.location || ''), createdAt: FieldValue.serverTimestamp() });
  return { ok: true, model, duplicate: !!doc.duplicateOf };
}

async function ingestNews(n) {
  if (!n || !n.url || !n.title) return false;
  await db.doc(`news/${P.sha(n.url, 20)}`).set({
    title: String(n.title).slice(0, 200), summary: String(n.summary || '').slice(0, 400),
    sourceName: String(n.sourceName || ''), url: String(n.url), publishedAt: n.publishedAt || new Date().toISOString(),
    createdAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return true;
}

// ---------- maintenance jobs ----------
function statsOf(rows) {
  const since = P.monthsAgo(2), since12 = P.monthsAgo(11), stats = {};
  for (const mk of ['hk', 'tw']) {
    const r = rows.filter(d => d.market === mk && !d.duplicateOf && d.referenceMonth >= since12), rec = r.filter(d => d.referenceMonth >= since);
    stats[mk] = { n: r.length, median: P.median(rec.map(d => d.priceHKD)), newMedian: P.median(rec.filter(d => d.condition === '全新').map(d => d.priceHKD)),
      usedMedian: P.median(rec.filter(d => d.condition !== '全新').map(d => d.priceHKD)) };
  }
  return stats;
}
async function adminRefreshAll() {
  const models = (await db.collection('models').select().get()).docs.map(d => d.id);
  const ls = await db.collection('listings').select('model', 'market', 'duplicateOf', 'referenceMonth', 'priceHKD', 'condition').get();
  const by = {}; for (const d of ls.docs) { const x = d.data(); (by[x.model] ||= []).push(x); }
  let w = db.batch(), k = 0;
  for (const id of models) { w.update(db.doc(`models/${id}`), { stats: statsOf(by[id] || []), statsAt: FieldValue.serverTimestamp() }); if (++k % 400 === 0) { await w.commit(); w = db.batch(); } }
  await w.commit();
  return { ok: true, models: models.length, listings: ls.size };
}
// Muse handover 2026-12-25: first Instagram scrape (uploaded 2026-12-17 HK) has postedAt 16 h early.
async function adminShiftIg(apply) {
  const FROM = new Date('2026-12-16T16:00:00Z'), TO = new Date('2026-12-17T16:00:00Z'), SHIFT = 16 * 3600e3;
  const s = await db.collection('listings').orderBy('__name__').startAt('instagram').endBefore('instagrao').select('createdAt', 'postedAt', 'referenceMonth', 'model', 'postedAtShiftH').get();
  const rows = s.docs.filter(d => { const c = d.data().createdAt; const t = c && c.toDate ? c.toDate() : null; return t && t >= FROM && t < TO && !d.data().postedAtShiftH; });
  let monthChanged = 0; const upd = [];
  for (const d of rows) {
    const x = d.data(), t = new Date(new Date(x.postedAt).getTime() + SHIFT), rm = P.monthOf(t);
    if (rm !== x.referenceMonth) monthChanged++;
    upd.push([d.ref, { postedAt: t.toISOString(), referenceMonth: rm, postedAtShiftH: 16 }]);
  }
  if (apply) for (let i = 0; i < upd.length; i += 400) { const b = db.batch(); for (const [r, u] of upd.slice(i, i + 400)) b.update(r, u); await b.commit(); }
  return { ok: true, instagramListings: s.size, toShift: rows.length, monthChanged, applied: !!apply };
}

exports.ingest = onRequest({ region: 'asia-east2', secrets: [INGEST_KEY], timeoutSeconds: 300, memory: '512MiB', cors: false }, async (req, res) => {
  // GET ?pending=1 (with x-api-key): posts waiting for a dial colour or a full reference, for the uploader to re-check.
  if (req.method === 'GET' && req.query && req.query.pending) {
    if (req.get('x-api-key') !== INGEST_KEY.value()) return res.status(401).json({ error: 'bad key' });
    const pools = [...P.HIDDEN_POOLS], out = [];
    for (let i = 0; i < pools.length; i += 10) {
      const snap = await db.collection('listings').where('model', 'in', pools.slice(i, i + 10)).get();
      for (const d of snap.docs) out.push({ id: d.id, ...d.data() });
    }
    const priv = out.length ? await db.getAll(...out.map(x => db.doc(`listingPrivate/${x.id}`))) : [];
    const items = out.map((x, i) => {
      const p = priv[i].exists ? priv[i].data() : {}, cut = x.id.lastIndexOf('_');
      const choices = P.AMBIGUOUS_REFS[x.model] || ['黑面', '白面'];
      return { groupId: p.groupId || x.id.slice(0, cut), postId: p.postId || x.id.slice(cut + 1), currentModel: x.model,
        send: P.AMBIGUOUS_REFS[x.model] ? 'model' : 'dial', choices, sameWatchAs: x.duplicateOf || null, postUrl: p.url || '' };
    }).sort((a, b) => a.currentModel.localeCompare(b.currentModel) || a.groupId.localeCompare(b.groupId));
    return res.json({ count: items.length, items });
  }
  // POST ?admin=shift-ig | refresh-all (with x-api-key): maintenance jobs that need fast database access.
  if (req.method === 'POST' && req.query && req.query.admin) {
    if (req.get('x-api-key') !== INGEST_KEY.value()) return res.status(401).json({ error: 'bad key' });
    if (req.query.admin === 'shift-ig') return res.json(await adminShiftIg(req.query.apply === '1'));
    if (req.query.admin === 'refresh-all') return res.json(await adminRefreshAll());
    return res.status(400).json({ error: 'unknown admin job' });
  }
  if (req.method === 'GET') return res.json({ ok: true, service: 'WatchOut ingest' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (req.get('x-api-key') !== INGEST_KEY.value()) return res.status(401).json({ error: 'bad key' });
  const body = req.body || {};
  const listings = Array.isArray(body.listings) ? body.listings.slice(0, 500) : [];
  const news = Array.isArray(body.news) ? body.news.slice(0, 20) : [];
  const out = { written: 0, duplicates: 0, skipped: [], news: 0 };
  const touched = new Set();
  for (const x of listings) {
    try {
      const r = await ingestListing(x);
      if (r.ok) { if (r.moved) out.moved = (out.moved || 0) + 1; else out.written++; if (r.duplicate) out.duplicates++; touched.add(r.model); }
      else out.skipped.push({ postId: x.postId, reason: r.skip });
    } catch (e) { console.error(e); out.skipped.push({ postId: x.postId, reason: 'error: ' + e.message }); }
  }
  for (const n of news) if (await ingestNews(n)) out.news++;
  for (const id of touched) await refreshStats(id);
  res.json(out);
});
