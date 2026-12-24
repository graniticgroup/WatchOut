'use strict';
// Split one model into black-dial and white-dial models (see DIAL_MODELS in lib/parse.js).
// Report only:  GCLOUD_PROJECT=watchout-84874 node scripts/split-dial.js 116500LN
// Write:        ... node scripts/split-dial.js --apply 116500LN [listingId=黑面|白面 ...]
// Dial comes from: the listing's dial field, then the post text, then another post of the same watch (re-posts),
// then any listingId=dial given on the command line (the id of the first post of that watch, as listed under UNKNOWN).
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
  const moves = { '黑面': [], '白面': [] }, unknown = [], from = { field: 0, text: 0, group: 0, manual: 0 };
  // 1) each listing on its own: dial field, then post text
  const info = {};
  for (const d of snap.docs) {
    const x = d.data();
    let dial = x.dial === '黑面' || x.dial === '白面' ? x.dial : null, how = 'field', url = '', text = '';
    const pv = (await db.doc(`listingPrivate/${d.id}`).get()).data() || {}; url = pv.url || ''; text = String(pv.rawText || '');
    if (!dial) { dial = P.dialFromText(text); how = 'text'; }
    info[d.id] = { ref: d.ref, dup: x.duplicateOf || null, dial, how: dial ? how : null, url, text };
  }
  // 2) a listing and its re-posts are the same watch: share the dial within the group
  const root = id => { let r = id, n = 0; while (info[r] && info[r].dup && info[info[r].dup] && n++ < 10) r = info[r].dup; return r; };
  const groups = {}; for (const id of Object.keys(info)) (groups[root(id)] ||= []).push(id);
  for (const [g, ids] of Object.entries(groups)) {
    const known = [...new Set(ids.map(i => info[i].dial).filter(Boolean))];
    const dial = known.length === 1 ? known[0] : (manual[g] || null);
    for (const i of ids) { if (!info[i].dial && dial) { info[i].dial = dial; info[i].how = known.length === 1 ? 'group' : 'manual'; } }
    if (!dial && known.length !== 1) unknown.push({ id: g, n: ids.length, url: info[g].url, text: info[g].text.replace(/\s+/g, ' ').slice(0, 60) });
  }
  for (const [id, x] of Object.entries(info)) if (x.dial === '黑面' || x.dial === '白面') { moves[x.dial].push({ ref: x.ref, dial: x.dial }); from[x.how]++; }
  console.log(`${snap.size} listings in ${ref}: 黑面 ${moves['黑面'].length}, 白面 ${moves['白面'].length}, unknown ${unknown.length}; decided by`, JSON.stringify(from));
  for (const u of unknown) console.log('UNKNOWN', u.id, u.n, u.url, '|', u.text);
  require('fs').writeFileSync(process.env.HOME + '/unknown-dial.json', JSON.stringify(unknown.map(u => [u.id, u.url])));
  if (!apply) { console.log('REPORT_DONE (nothing written)'); return; }
  for (const [dial, id] of Object.entries(targets)) {
    await db.doc(`models/${id}`).set({ brand: base.brand || '', name: `${base.name || ref} ${dial}`, nameZh: base.nameZh || '', aliases: [...(base.aliases || []), ref, dial], ref, dial,
      retailHKD: base.retailHKD || 0, retailTWD: base.retailTWD || 0, yearFrom: base.yearFrom || null, yearTo: base.yearTo || null, photoChecked: true }, { merge: true });
    const list = moves[dial];
    for (let i = 0; i < list.length; i += 400) { const b = db.batch(); for (const m of list.slice(i, i + 400)) b.update(m.ref, { model: id, modelName: `${base.name || ref} ${dial}`, dial }); await b.commit(); }
    console.log(id, JSON.stringify(await refreshStats(id)));
  }
  if (unknown.length) console.log(ref, 'keeps', unknown.reduce((a, u) => a + u.n, 0), 'listings with unknown dial', JSON.stringify(await refreshStats(ref)));
  else { await db.doc(`models/${ref}`).delete(); console.log('removed model', ref); }
  console.log('SPLIT_DONE');
})().catch(e => { console.error(e); process.exit(1); });
