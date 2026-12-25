'use strict';
// Apply a list of listing corrections from Muse (scripts/corrections/*.json), matched by postId.
//   update : brand / model / price   (model goes through canonRef; a listing already in a more precise model such as -BLK / -DIA keeps it)
//   archive: moved to listingsArchive (restorable), removed from listings
//   year   : productionYear + accessories
//   dial   : only when the listing has no dial yet; moves it out of a black/white pool
// Dry run: GCLOUD_PROJECT=watchout-84874 node scripts/apply-corrections.js scripts/corrections/muse-2026-12-25.json      Write: ... --apply
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'watchout-84874' });
const db = getFirestore();
db.settings({ preferRest: true });   // plain HTTPS: long gRPC streams stall in Cloud Shell
const apply = process.argv.includes('--apply');
const ops = require(require('path').resolve(process.argv.find(a => a.endsWith('.json'))));
const MODEL_NAMES = { '209429': 'Happy Diamonds', '278477': 'Happy Diamonds' };   // B3 collection names

async function refresh(id) {
  const m = db.doc(`models/${id}`); if (!(await m.get()).exists) return;
  const since = P.monthsAgo(2), since12 = P.monthsAgo(11);
  const all = (await db.collection('listings').where('model', '==', id).where('referenceMonth', '>=', since12).get()).docs.map(d => d.data());
  const stats = {};
  for (const mk of ['hk', 'tw']) {
    const r = all.filter(d => d.market === mk && !d.duplicateOf), rec = r.filter(d => d.referenceMonth >= since);
    stats[mk] = { n: r.length, median: P.median(rec.map(d => d.priceHKD)), newMedian: P.median(rec.filter(d => d.condition === '全新').map(d => d.priceHKD)),
      usedMedian: P.median(rec.filter(d => d.condition !== '全新').map(d => d.priceHKD)) };
  }
  await m.set({ stats, statsAt: FieldValue.serverTimestamp() }, { merge: true });
}

(async () => {
  // postId -> listing ids, through listingPrivate
  const pids = [...new Set(ops.map(o => String(o.pid)))], idsOf = {};
  for (let i = 0; i < pids.length; i += 30) {
    const s = await db.collection('listingPrivate').where('postId', 'in', pids.slice(i, i + 30)).select('postId').get();
    for (const d of s.docs) (idsOf[d.data().postId] ||= []).push(d.id);
  }
  const models = new Set((await db.collection('models').select().get()).docs.map(d => d.id));
  const tally = {}, notFound = [], touched = new Set(), newModels = new Map(), writes = [];
  const t = k => (tally[k] = (tally[k] || 0) + 1);
  for (const o of ops) {
    const ids = idsOf[String(o.pid)] || [];
    if (!ids.length) { notFound.push(`${o.src}:${o.pid}`); t(`${o.src} ${o.op} not found`); continue; }
    for (const id of ids) {
      const ref = db.doc(`listings/${id}`), snap = await ref.get();
      if (!snap.exists) { t(`${o.src} ${o.op} gone`); continue; }
      const x = snap.data(), u = {};
      if (o.op === 'archive') { writes.push(['archive', ref, x, o.reason]); touched.add(x.model); t(`${o.src} archive`); continue; }
      if (o.op === 'year') {
        if (x.productionYear !== o.year) u.productionYear = o.year;
        const acc = P.normAccessories(o.acc); if (JSON.stringify(acc) !== JSON.stringify(x.accessories)) u.accessories = acc;
      }
      if (o.op === 'dial') {
        if (x.dial) { t(`${o.src} dial kept (already ${x.dial})`); continue; }
        u.dial = o.dial; const m2 = P.splitByDial(x.model, o.dial); if (m2 !== x.model) u.model = m2;
      }
      if (o.op === 'update') {
        const brand = o.brand ? P.normBrand(o.brand) : x.brand;
        if (brand !== x.brand) u.brand = brand;
        if (o.model) {
          const c = P.canonRef(o.model, brand), dial = c.dial || x.dial || null, target = P.splitByDial(c.ref, dial);
          const refines = String(x.model).startsWith(target + '-');
          if (target !== x.model && !refines) { u.model = target; if (c.dial && !x.dial) u.dial = c.dial; }
        }
        if (o.price && x.listingPrice && Number(o.price) !== Number(x.listingPrice)) { u.listingPrice = Number(o.price); u.priceHKD = Math.round(x.priceHKD * Number(o.price) / Number(x.listingPrice)); }
      }
      if (!Object.keys(u).length) { t(`${o.src} ${o.op} no change`); continue; }
      if (u.model) { touched.add(x.model); touched.add(u.model); if (!models.has(u.model) && !P.HIDDEN_POOLS.has(u.model)) newModels.set(u.model, u.brand || x.brand); u.mergedFrom = x.mergedFrom || x.model; }
      else if (u.priceHKD) touched.add(x.model);
      writes.push(['update', ref, u]); t(`${o.src} ${o.op} change${u.model ? ' (model ' + x.model + '→' + u.model + ')' : ''}`.replace(/\(model .*\)/, '(moves model)'));
    }
  }
  console.log(JSON.stringify(tally, null, 1));
  console.log(`new models needed: ${newModels.size} ${[...newModels.keys()].slice(0, 30).join(' ')}`);
  console.log(`not found (${notFound.length}): ${notFound.slice(0, 15).join(' ')}`);
  if (!apply) { console.log('DRY_RUN_DONE'); process.exit(0); }
  for (const [id, brand] of newModels) {
    const fam = brand === 'Rolex' ? P.rolexFamily(id) : null;
    await db.doc(`models/${id}`).set({ brand, name: fam || id, ref: id, aliases: [], nameZh: '', retailHKD: 0, retailTWD: 0, photoChecked: true, createdAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  for (const w of writes) {
    if (w[0] === 'archive') { await db.doc(`listingsArchive/${w[1].id}`).set({ ...w[2], archivedReason: w[3], archivedAt: FieldValue.serverTimestamp(), archivedBy: 'muse-2026-12-25' }); await w[1].delete(); }
    else await w[1].update(w[2]);
  }
  for (const [id, name] of Object.entries(MODEL_NAMES)) if (models.has(id)) await db.doc(`models/${id}`).update({ name });
  let k = 0; for (const id of touched) { await refresh(id); if (++k % 10 === 0) console.log(`refreshed ${k}/${touched.size}`); }
  console.log(`APPLY_DONE: ${writes.length} writes, ${newModels.size} models created, ${touched.size} models refreshed`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
