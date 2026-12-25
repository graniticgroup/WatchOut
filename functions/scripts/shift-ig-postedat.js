'use strict';
// Muse handover 2026-12-25 (E1): the first Instagram scrape (uploaded 2026-12-17 HK time) has postedAt 16 hours early.
// Adds 16 h to postedAt, recomputes referenceMonth, marks each listing so it is never shifted twice, refreshes affected models.
// Dry run: GCLOUD_PROJECT=watchout-84874 node scripts/shift-ig-postedat.js     Write: ... --apply
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'watchout-84874' });
const db = getFirestore();
const apply = process.argv.includes('--apply');
const FROM = new Date('2026-12-16T16:00:00Z'), TO = new Date('2026-12-17T16:00:00Z'), SHIFT = 16 * 3600e3;
(async () => {
  const snap = await db.collection('listings').where('createdAt', '>=', Timestamp.fromDate(FROM)).where('createdAt', '<', Timestamp.fromDate(TO)).get();
  const rows = snap.docs.filter(d => d.id.startsWith('instagram') && !d.data().postedAtShiftH);
  let monthChanged = 0; const models = new Set(); const upd = [];
  for (const d of rows) {
    const x = d.data(), t = new Date(new Date(x.postedAt).getTime() + SHIFT), rm = P.monthOf(t);
    if (rm !== x.referenceMonth) { monthChanged++; models.add(x.model); }
    upd.push([d.ref, { postedAt: t.toISOString(), referenceMonth: rm, postedAtShiftH: 16 }]);
  }
  console.log(`instagram listings from 2026-12-17: ${rows.length} to shift; reference month changes for ${monthChanged} (models ${models.size})`);
  if (!apply) { console.log('DRY_RUN_DONE'); return; }
  for (let i = 0; i < upd.length; i += 400) { const b = db.batch(); for (const [r, u] of upd.slice(i, i + 400)) b.update(r, u); await b.commit(); }
  const since = P.monthsAgo(2), since12 = P.monthsAgo(11);
  for (const id of models) {
    const all = await db.collection('listings').where('model', '==', id).where('referenceMonth', '>=', since12).get();
    const stats = {};
    for (const mk of ['hk', 'tw']) {
      const r = all.docs.map(d => d.data()).filter(d => d.market === mk && !d.duplicateOf), rec = r.filter(d => d.referenceMonth >= since);
      stats[mk] = { n: r.length, median: P.median(rec.map(d => d.priceHKD)), newMedian: P.median(rec.filter(d => d.condition === '全新').map(d => d.priceHKD)),
        usedMedian: P.median(rec.filter(d => d.condition !== '全新').map(d => d.priceHKD)) };
    }
    const m = db.doc(`models/${id}`); if ((await m.get()).exists) await m.set({ stats, statsAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  console.log(`SHIFT_DONE: ${upd.length} listings, ${models.size} models refreshed`);
})().catch(e => { console.error(e); process.exit(1); });
