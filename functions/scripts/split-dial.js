'use strict';
// Split one model into black-dial and white-dial models (see DIAL_MODELS in lib/parse.js).
// Report only:  GCLOUD_PROJECT=watchout-84874 node scripts/split-dial.js 116500LN
// Write:        ... node scripts/split-dial.js --apply 116500LN [listingId=黑面|白面 ...]
// Dial comes from: the listing's dial field, then the post text, then any listingId=dial given on the command line.
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const rest = args.filter(a => a !== '--apply');
const ref = rest[0];
const manual = Object.fromEntries(rest.slice(1).map(a => a.split('=')));
const targets = P.DIAL_MODELS[ref];
if (!targets) { console.error('no dial split defined for', ref); process.exit(1); }

async function refreshStats(id) {
  const since = P.monthsAgo(2), since12 = P.monthsAgo(11);
  const all = await db.collection('listings').where('model', '==', id).where('referenceMonth', '>=', since12).get();
  const stats = {};
  for (const mk of ['hk', 'tw']) {
    const rows = all.docs.map(d => d.data()).filter(d => d.market === mk && !d.duplicateOf);
    const recent = rows.filter(d => d.referenceMonth >= since);
    stats[mk] = { n: rows.length, median: P.median(recent.map(d => d.priceHKD)),
      newMedian: P.median(recent.filter(d => d.condition === '全新').map(d => d.priceHKD)),
      usedMedian: P.median(recent.filter(d => d.condition !== '全新').map(d => d.priceHKD)) };
  }
  await db.doc(`models/${id}`).set({ stats, statsAt: FieldValue.serverTimestamp() }, { merge: true });
  return stats;
}

(async () => {
  const base = (await db.doc(`models/${ref}`).get()).data() || {};
  const snap = await db.collection('listings').where('model', '==', ref).get();
  const moves = { '黑面': [], '白面': [] }, unknown = [], from = { field: 0, text: 0, manual: 0 };
  for (const d of snap.docs) {
    const x = d.data();
    let dial = x.dial === '黑面' || x.dial === '白面' ? x.dial : null, how = 'field';
    if (!dial) { const pv = (await db.doc(`listingPrivate/${d.id}`).get()).data() || {}; dial = P.dialFromText(pv.rawText); how = 'text'; if (!dial) { dial = manual[d.id] || null; how = 'manual'; if (!dial) unknown.push({ id: d.id, url: pv.url || '', text: String(pv.rawText || '').replace(/\s+/g, ' ').slice(0, 60) }); } }
    if (dial) { moves[dial].push({ ref: d.ref, dial }); from[how]++; }
  }
  console.log(`${snap.size} listings in ${ref}: 黑面 ${moves['黑面'].length}, 白面 ${moves['白面'].length}, unknown ${unknown.length}; decided by`, JSON.stringify(from));
  for (const u of unknown) console.log('UNKNOWN', u.id, u.url, '|', u.text);
  if (!apply) { console.log('REPORT_DONE (nothing written)'); return; }
  for (const [dial, id] of Object.entries(targets)) {
    await db.doc(`models/${id}`).set({ brand: base.brand || '', name: `${base.name || ref} ${dial}`, nameZh: base.nameZh || '', aliases: [...(base.aliases || []), ref, dial], ref, dial,
      retailHKD: base.retailHKD || 0, retailTWD: base.retailTWD || 0, yearFrom: base.yearFrom || null, yearTo: base.yearTo || null, photoChecked: true }, { merge: true });
    const list = moves[dial];
    for (let i = 0; i < list.length; i += 400) { const b = db.batch(); for (const m of list.slice(i, i + 400)) b.update(m.ref, { model: id, modelName: `${base.name || ref} ${dial}`, dial }); await b.commit(); }
    console.log(id, JSON.stringify(await refreshStats(id)));
  }
  if (unknown.length) console.log(ref, 'keeps', unknown.length, 'listings with unknown dial', JSON.stringify(await refreshStats(ref)));
  else { await db.doc(`models/${ref}`).delete(); console.log('removed model', ref); }
  console.log('SPLIT_DONE');
})().catch(e => { console.error(e); process.exit(1); });
