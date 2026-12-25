'use strict';
// Apply the reference rules in lib/parse.js (canonRef) to every existing model:
// merges spellings of the same reference (5167A-001 -> 5167A, PAM359 -> PAM00359, 126334BLUE -> 126334,
// 126334G -> 126334-DIA, 116520BLK -> 116520-BLK ...) and hides bare / dial-less pools (116610, 116520 ...).
// Dry run:  GCLOUD_PROJECT=watchout-84874 node scripts/normalize-models.js
// Write:    ... node scripts/normalize-models.js --apply
// Hide only (after split-dial has run):  ... node scripts/normalize-models.js --hide
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'watchout-84874' });
const db = getFirestore();
db.settings({ preferRest: true });   // plain HTTPS: long gRPC streams stall in Cloud Shell
const apply = process.argv.includes('--apply'), hideOnly = process.argv.includes('--hide');
const TAG = { DIA: '鑽面', BLK: '黑面', WHT: '白面' };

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

// all = also the black / white pools (116520 ...); run that only after split-dial has moved what it can.
async function hidePools(models, all) {
  const hide = (all ? [...P.HIDDEN_POOLS] : Object.keys(P.AMBIGUOUS_REFS)).filter(id => models[id]);
  for (const id of hide) {
    const n = (await db.collection('listings').where('model', '==', id).count().get()).data().count;
    console.log(`HIDE ${id} (${n} listings kept in the database)`);
    if (apply || hideOnly) await db.doc(`models/${id}`).delete();
  }
}

(async () => {
  const snap = await db.collection('models').get();
  const models = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
  if (hideOnly) { await hidePools(models, true); console.log('HIDE_DONE'); return; }

  // 1) where each model should go
  const plan = {};   // target -> [{ id, dial }]
  for (const [id, m] of Object.entries(models)) {
    const c = P.canonRef(id, m.brand);
    const target = P.splitByDial(c.ref, c.dial);
    if (target !== id) (plan[target] ||= []).push({ id, dial: c.dial });
  }
  const targets = Object.keys(plan).sort();
  let nSrc = 0;
  for (const t of targets) { nSrc += plan[t].length; console.log(`${t}${models[t] ? '' : ' (new)'} <= ${plan[t].map(s => `${s.id}(${(models[s.id].stats?.hk?.n || 0) + (models[s.id].stats?.tw?.n || 0)})`).join(' ')}`); }
  console.log(`PLAN: ${nSrc} models merge into ${targets.length} targets`);
  if (!apply) { await hidePools(models, false); console.log('DRY_RUN_DONE (nothing written)'); return; }

  // 2) create missing targets, move listings, refresh figures, remove the merged models
  let moved = 0, done = 0;
  const one = async t => {
    const srcs = plan[t];
    if (!models[t]) {
      const vm = t.match(/^(.+)-(DIA|BLK|WHT)$/), base = vm && models[vm[1]];
      const big = srcs.map(s => models[s.id]).sort((a, b) => ((b.stats?.hk?.n || 0) + (b.stats?.tw?.n || 0)) - ((a.stats?.hk?.n || 0) + (a.stats?.tw?.n || 0)))[0];
      const from = base || big;
      const brand = /^PAM\d{5}$/.test(t) ? 'Panerai' : (from.brand || big.brand);
      const plainName = String((base && base.name) || big.name || t).replace(/ (鑽面|黑面|白面)$/, '');
      const doc = { ...from, brand, ref: t, name: vm ? `${plainName} ${TAG[vm[2]]}` : (big.name === srcs[0].id ? t : big.name),
        aliases: vm ? [vm[1], TAG[vm[2]]] : (from.aliases || []), retailHKD: vm && vm[2] === 'DIA' ? 0 : (from.retailHKD || 0),
        retailTWD: vm && vm[2] === 'DIA' ? 0 : (from.retailTWD || 0), photoChecked: true, createdAt: FieldValue.serverTimestamp() };
      delete doc.stats; delete doc.statsAt;
      await db.doc(`models/${t}`).set(doc);
      models[t] = doc;
    }
    const tname = models[t].name;
    const ids = srcs.map(s => s.id), dialOf = Object.fromEntries(srcs.map(s => [s.id, s.dial]));
    for (let i = 0; i < ids.length; i += 10) {
      const ls = await db.collection('listings').where('model', 'in', ids.slice(i, i + 10)).get();
      for (let j = 0; j < ls.docs.length; j += 400) {
        const b = db.batch();
        for (const d of ls.docs.slice(j, j + 400)) {
          const x = d.data(), upd = { model: t, modelName: tname, mergedFrom: x.mergedFrom || x.model };
          if (dialOf[x.model]) upd.dial = dialOf[x.model];
          b.update(d.ref, upd);
        }
        await b.commit(); moved += ls.size > j ? Math.min(400, ls.size - j) : 0;
      }
    }
    await refreshStats(t);
    for (const id of ids) { await db.doc(`models/${id}`).delete(); delete models[id]; }
    if (++done % 20 === 0) console.log(`progress ${done}/${targets.length}`);
  };
  // 8 targets at a time; -DIA / -BLK / -WHT targets last, so their plain model already exists to copy the name and photo from.
  const order = [...targets.filter(t => !/-(DIA|BLK|WHT)$/.test(t)), ...targets.filter(t => /-(DIA|BLK|WHT)$/.test(t))];
  for (let i = 0; i < order.length; i += 8) await Promise.all(order.slice(i, i + 8).map(one));
  console.log(`MERGED: ${moved} listings moved, ${nSrc} models removed`);
  await hidePools(models, false);
  console.log('NORMALIZE_DONE');
})().catch(e => { console.error(e); process.exit(1); });
