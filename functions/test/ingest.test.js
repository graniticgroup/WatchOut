'use strict';
// Runs the real /ingest handler against an in-memory stand-in for Firestore.
const assert = require('assert');
const Module = require('module');

const store = new Map();
const docRef = path => ({
  id: path.split('/').pop(), path,
  async get() { const d = store.get(path); return { exists: !!d, id: this.id, data: () => d && JSON.parse(JSON.stringify(d)), ref: this }; },
  async set(v, o) { store.set(path, o && o.merge ? { ...(store.get(path) || {}), ...v } : { ...v }); },
  async update(v) { store.set(path, { ...store.get(path), ...v }); }
});
const query = (col, filters = []) => ({
  where(f, op, v) { return query(col, [...filters, [f, op, v]]); },
  async get() {
    const docs = [...store.entries()].filter(([p]) => p.startsWith(col + '/') && p.split('/').length === 2)
      .filter(([, d]) => filters.every(([f, op, v]) => op === '==' ? d[f] === v : op === '>=' ? d[f] >= v : op === 'in' ? v.includes(d[f]) : true))
      .map(([p, d]) => ({ id: p.split('/')[1], data: () => JSON.parse(JSON.stringify(d)), ref: docRef(p) }));
    return { docs };
  }
});
const fakeApp = { initializeApp() {} };
const fakeFs = { getFirestore: () => ({ doc: docRef, collection: c => query(c), getAll: (...refs) => Promise.all(refs.map(r => r.get())) }), FieldValue: { serverTimestamp: () => 'TS' } };
let handler;
const fakeHttps = { onRequest: (opts, h) => (handler = h) };
const fakeParams = { defineSecret: () => ({ value: () => 'secret' }) };
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'firebase-admin/app') return fakeApp;
  if (req === 'firebase-admin/firestore') return fakeFs;
  if (req === 'firebase-functions/v2/https') return fakeHttps;
  if (req === 'firebase-functions/params') return fakeParams;
  return orig.call(this, req, ...rest);
};
const PHOTO = { query: { pages: { 1: { index: 1, imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/x.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:x.jpg',
  extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<a>Someone</a>' } } }] } } } };
global.fetch = async url => ({ json: async () => (url.includes('er-api') ? { rates: { TWD: 4.12 } } : PHOTO) });

require('../index.js');
const call = async (body, key = 'secret') => {
  let code = 200, out;
  await handler({ method: 'POST', body, get: h => (h === 'x-api-key' ? key : '') }, { status(c) { code = c; return this; }, json(o) { out = o; } });
  return { code, out };
};

(async () => {
  assert.strictEqual((await call({}, 'wrong')).code, 401);
  store.set('models/126610LN', { brand: 'Rolex', name: 'Submariner Date', retailHKD: 86600, retailTWD: 371000, photoChecked: true });
  const post = (o) => ({ groupId: '28watcheshk', brand: 'Rolex', model: '126610LN', productionYear: 2023, condition: '99新', accessories: ['盒', '保卡'], authorId: 'u1', postedAt: '2026-11-18T06:00:00Z', ...o });
  const r = await call({
    listings: [
      post({ postId: '1', listingPrice: 108000, text: '出 126610LN HK$108,000 旺角' }),
      post({ postId: '1', listingPrice: 108000 }),                                   // same post again
      post({ groupId: 'rolexwatch', postId: '9', listingPrice: 107000, postedAt: '2026-11-25T06:00:00Z', text: '再出 126610LN' }), // re-post in another group
      post({ postId: '2', listingPrice: '44.5萬', authorId: 'u2', text: '台北面交' }),
      post({ postId: '3', listingPrice: 'PM', authorId: 'u3' }),
      post({ postId: '4', brand: '勞力士', model: '126500 ln', dial: '白面', modelName: 'Daytona', listingPrice: 230000, currency: 'HKD', currencyEvidence: 'text', authorId: 'u4', condition: '全新未戴' })
    ],
    news: [{ title: 'Test news', url: 'https://example.com/a', sourceName: 'Ex' }]
  });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.out.written, 4, JSON.stringify(r.out));
  assert.strictEqual(r.out.duplicates, 1);
  assert.deepStrictEqual(r.out.skipped.map(s => s.reason).sort(), ['already stored', 'no price']);
  assert.strictEqual(r.out.news, 1);
  const tw = store.get('listings/28watcheshk_2');
  assert.strictEqual(tw.currency, 'TWD'); assert.strictEqual(tw.market, 'tw'); assert.strictEqual(tw.priceHKD, Math.round(445000 / 4.12));
  assert.strictEqual(tw.originalPrice, 371000);
  assert.strictEqual(store.get('listings/rolexwatch_9').duplicateOf, '28watcheshk_1');
  const day = store.get('models/126500LN-WHT');
  assert.strictEqual(day.brand, 'Rolex'); assert.strictEqual(day.photoLicense, 'CC BY-SA 4.0'); assert.strictEqual(day.photoCredit, 'Someone');
  assert.strictEqual(store.get('listings/28watcheshk_4').condition, '全新');
  const st = store.get('models/126610LN').stats;
  assert.ok(st.hk.n === 1 && st.tw.n === 1, JSON.stringify(st)); // re-post not counted
  assert.strictEqual(store.get('fxRates/2026-11').hkdToTwd, 4.12);
  assert.ok(!('rawText' in tw) && store.get('listingPrivate/28watcheshk_2').rawText === '台北面交');
  // 126500LN: no dial -> refused; stored-without-dial post re-sent with a dial -> moved
  store.set('models/126500LN-BLK', { brand: 'Rolex', name: 'Cosmograph Daytona 黑面', photoChecked: true });
  store.set('listings/g_old', { model: '126500LN', brand: 'Rolex', productionYear: 2024, priceHKD: 200000, market: 'hk', referenceMonth: '2026-12', duplicateOf: null });
  const r2 = await call({ listings: [
    { groupId: 'g', postId: 'new1', brand: 'Rolex', model: '126500LN', listingPrice: 'HK$200000', authorId: 'z', postedAt: '2026-12-20T06:00:00Z' },
    { groupId: 'g', postId: 'old', brand: 'Rolex', model: '126500LN', dial: '黑面', listingPrice: 'HK$200000', authorId: 'z', postedAt: '2026-12-20T06:00:00Z' } ] });
  assert.deepStrictEqual(r2.out.skipped.map(s => s.reason), ['dial unknown: send dial 黑面 or 白面']);
  assert.strictEqual(r2.out.moved, 1);
  // bare 116610 refused; stored 116610 re-sent as 116610LV moves; 126334G -> 126334-DIA named from the plain model
  store.set('listings/g_bare', { model: '116610', brand: 'Rolex', productionYear: 2015, priceHKD: 90000, market: 'hk', referenceMonth: '2026-12', duplicateOf: null });
  store.set('models/126334', { brand: 'Rolex', name: 'Datejust 41', photoUrl: 'https://x/p.jpg', photoChecked: true });
  const r3 = await call({ listings: [
    { groupId: 'g', postId: 'b2', brand: 'Rolex', model: '116610', listingPrice: 'HK$90000', authorId: 'q', postedAt: '2026-12-20T06:00:00Z' },
    { groupId: 'g', postId: 'bare', brand: 'Rolex', model: '116610LV', listingPrice: 'HK$90000', authorId: 'q', postedAt: '2026-12-20T06:00:00Z' },
    { groupId: 'g', postId: 'd1', brand: 'Rolex', model: '126334G', listingPrice: 'HK$150000', authorId: 'q2', postedAt: '2026-12-20T06:00:00Z' } ] });
  assert.ok(r3.out.skipped[0].reason.startsWith('reference incomplete'), JSON.stringify(r3.out));
  assert.strictEqual(store.get('listings/g_bare').model, '116610LV');
  // pending list for the uploader
  const pend = async key => { let code = 200, out; await handler({ method: 'GET', query: { pending: '1' }, get: h => (h === 'x-api-key' ? key : '') }, { status(c) { code = c; return this; }, json(o) { out = o; } }); return { code, out }; };
  assert.strictEqual((await pend('wrong')).code, 401);
  store.set('listings/g_wait', { model: '126710', brand: 'Rolex', market: 'hk', referenceMonth: '2026-12', duplicateOf: null });
  store.set('listingPrivate/g_wait', { groupId: 'g', postId: 'wait', url: 'https://fb/x' });
  const pl = (await pend('secret')).out;
  assert.ok(pl.count >= 1 && pl.items.every(i => i.groupId && i.postId && i.choices.length), JSON.stringify(pl));
  assert.deepStrictEqual(pl.items.find(i => i.postId === 'wait').choices, ['126710BLRO', '126710BLNR', '126710GRNR']);
  assert.strictEqual(store.get('models/126334-DIA').name, 'Datejust 41 鑽面'); assert.strictEqual(store.get('models/126334-DIA').photoUrl, 'https://x/p.jpg');
  assert.strictEqual(store.get('listings/g_old').model, '126500LN-BLK'); assert.strictEqual(store.get('listings/g_old').dial, '黑面');
  console.log('ingest test passed', JSON.stringify(r.out));
})().catch(e => { console.error(e); process.exit(1); });
