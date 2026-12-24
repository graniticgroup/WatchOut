'use strict';
// Merge listings filed under variant references into one model, e.g. 116500BLK -> 116500LN.
// Dry run (shows what would change):  GCLOUD_PROJECT=watchout-84874 node scripts/merge-models.js 116500LN 116500BLK 116500WHT 116500W 116500
// Write the changes:                   ... node scripts/merge-models.js --apply 116500LN 116500BLK ...
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const [target, ...sources] = args.filter(a => a !== '--apply');
if (!target || !sources.length) { console.error('usage: merge-models.js [--apply] TARGET SOURCE...'); process.exit(1); }

(async () => {
  const tdoc = await db.doc(`models/${target}`).get();
  if (!tdoc.exists) throw new Error(`target model ${target} not found`);
  const tname = tdoc.data().name;
  const snap = await db.collection('listings').where('model', 'in', sources).get();
  const by = {}; for (const d of snap.docs) by[d.data().model] = (by[d.data().model] || 0) + 1;
  console.log(`${snap.size} listings to move into ${target}:`, JSON.stringify(by));
  const years = [];
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + 400)) {
      const x = d.data(), dial = P.canonRef(x.model).dial || x.dial || null;
      if (x.productionYear) years.push(x.productionYear);
      batch.update(d.ref, { model: target, modelName: tname, dial, mergedFrom: x.model });
    }
    if (apply) await batch.commit();
  }
  const upd = {};
  const t = tdoc.data();
  if (years.length) { const lo = Math.min(...years), hi = Math.max(...years); if (!t.yearFrom || lo < t.yearFrom) upd.yearFrom = lo; if (!t.yearTo || hi > t.yearTo) upd.yearTo = hi; }
  // Recompute the front-page figures for the merged model (same rules as the ingest function).
  if (apply) {
    if (Object.keys(upd).length) await db.doc(`models/${target}`).update(upd);
    const since = P.monthsAgo(2), since12 = P.monthsAgo(11);
    const all = await db.collection('listings').where('model', '==', target).where('referenceMonth', '>=', since12).get();
    const stats = {};
    for (const mk of ['hk', 'tw']) {
      const rows = all.docs.map(d => d.data()).filter(d => d.market === mk && !d.duplicateOf);
      const recent = rows.filter(d => d.referenceMonth >= since);
      stats[mk] = { n: rows.length, median: P.median(recent.map(d => d.priceHKD)),
        newMedian: P.median(recent.filter(d => d.condition === '全新').map(d => d.priceHKD)),
        usedMedian: P.median(recent.filter(d => d.condition !== '全新').map(d => d.priceHKD)) };
    }
    await db.doc(`models/${target}`).update({ stats, statsAt: FieldValue.serverTimestamp() });
    for (const s of sources) await db.doc(`models/${s}`).delete();
    console.log('stats', JSON.stringify(stats));
    console.log(`MERGE_DONE: moved ${snap.size} listings, removed models ${sources.join(', ')}`);
  } else {
    console.log('DRY_RUN_DONE (nothing written). Year range update:', JSON.stringify(upd));
  }
})().catch(e => { console.error(e); process.exit(1); });
