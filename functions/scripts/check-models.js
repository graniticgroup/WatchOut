'use strict';
// Recompute every model's figures and list listings whose model no longer exists (outside the hidden pools).
// Usage: GCLOUD_PROJECT=watchout-84874 node scripts/check-models.js
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'watchout-84874' });
const db = getFirestore();
db.settings({ preferRest: true });   // plain HTTPS: long gRPC streams stall in Cloud Shell
(async () => {
  const models = new Set((await db.collection('models').select().get()).docs.map(d => d.id));
  const ls = await db.collection('listings').select('model', 'market', 'duplicateOf', 'referenceMonth', 'priceHKD', 'condition').get();
  const by = {};
  for (const d of ls.docs) { const x = d.data(); (by[x.model] ||= []).push(x); }
  const orphans = Object.entries(by).filter(([m]) => !models.has(m) && !P.HIDDEN_POOLS.has(m));
  console.log(`listings ${ls.size}, models ${models.size}, orphan models ${orphans.length}`);
  for (const [m, rows] of orphans) console.log('ORPHAN', m, rows.length);
  const since = P.monthsAgo(2), since12 = P.monthsAgo(11);
  let n = 0, w = db.batch(), k = 0;
  for (const id of models) {
    const all = (by[id] || []).filter(d => d.referenceMonth >= since12);
    const stats = {};
    for (const mk of ['hk', 'tw']) {
      const rows = all.filter(d => d.market === mk && !d.duplicateOf), recent = rows.filter(d => d.referenceMonth >= since);
      stats[mk] = { n: rows.length, median: P.median(recent.map(d => d.priceHKD)),
        newMedian: P.median(recent.filter(d => d.condition === '全新').map(d => d.priceHKD)),
        usedMedian: P.median(recent.filter(d => d.condition !== '全新').map(d => d.priceHKD)) };
    }
    w.update(db.doc(`models/${id}`), { stats, statsAt: FieldValue.serverTimestamp() }); n++;
    if (++k === 400) { await w.commit(); w = db.batch(); k = 0; }
  }
  if (k) await w.commit();
  const pools = [...P.HIDDEN_POOLS].map(p => `${p}:${(by[p] || []).length}`).join(' ');
  console.log(`STATS_DONE for ${n} models; hidden pools ${pools}`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
