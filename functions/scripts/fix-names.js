'use strict';
// Fix wrong brands and collection names on models (and the brand / name copied onto their listings).
// Rolex: name from the reference (P.rolexFamily). Others: the table below (checked by reference pattern).
// Dry run: GCLOUD_PROJECT=watchout-84874 node scripts/fix-names.js     Write: ... --apply
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const P = require('../lib/parse');
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'watchout-84874' });
const db = getFirestore();
db.settings({ preferRest: true });   // plain HTTPS: long gRPC streams stall in Cloud Shell
const apply = process.argv.includes('--apply');
// id -> [brand, name]; name null = show the reference
const FIX = {
  '00423': ['Panerai', 'Luminor'], 'PAM00661': ['Panerai', null], 'PAM01074': ['Panerai', null], 'PAM02683': ['Panerai', null], 'PAM02973': ['Panerai', null],
  '15500OR': ['Audemars Piguet', 'Royal Oak'], '26401': ['Audemars Piguet', 'Royal Oak Offshore'], '26401PO': ['Audemars Piguet', 'Royal Oak Offshore'],
  '26574OR': ['Audemars Piguet', 'Royal Oak'], '67650ST': ['Audemars Piguet', 'Royal Oak'], '26470ST': ['Audemars Piguet', 'Royal Oak Offshore'],
  '15210': ['Audemars Piguet', 'Code 11.59'], '15210OR': ['Audemars Piguet', 'Code 11.59'],
  '4300V-120R': ['Vacheron Constantin', 'Overseas'], '4500V-110A': ['Vacheron Constantin', 'Overseas'], '4500V-110R': ['Vacheron Constantin', 'Overseas'],
  '4520V-210R': ['Vacheron Constantin', 'Overseas'], '5500V-110A': ['Vacheron Constantin', 'Overseas'], '7930V-210T': ['Vacheron Constantin', null],
  'Q1368420': ['Jaeger-LeCoultre', null], 'Q1538420': ['Jaeger-LeCoultre', null], 'Q3468121': ['Jaeger-LeCoultre', null], 'Q3918420': ['Jaeger-LeCoultre', null],
  '79190': ['Tudor', null], '79280': ['Tudor', null], '79310N': ['Tudor', null], '79830RB': ['Tudor', 'Black Bay GMT'], '91210N': ['Tudor', null],
  '209429': ['Chopard', null], '278477': ['Chopard', null], '304.33.44.52.03.001': ['Omega', 'Speedmaster'], '3610-38': ['Zenith', null],
  '418.NX.1107.RX': ['Hublot', 'Big Bang'], '418.OX.5108.RX': ['Hublot', 'Big Bang'], '642.NX.0170.RX': ['Hublot', null], '821.OM.0180.RX': ['Hublot', null],
  '911.JX.0102.RW': ['Hublot', null], '485.SV.2210.RX': ['Hublot', null], '50535': ['Rolex', null], '7006T-000G': ['Rolex', null], '7340-1R': ['Patek Philippe', null],
  'IW516201': ['IWC', null], 'L26734783': ['Longines', 'Master Collection'], 'L29194516': ['Longines', 'Master Collection'], 'L37904062': ['Longines', 'HydroConquest'],
  'WSBB0049': ['Cartier', 'Ballon Bleu'], 'WSSA0071': ['Cartier', 'Santos']
};
const TAGRE = / (鑽面|黑面|白面)$/;
(async () => {
  const snap = await db.collection('models').get();
  const changes = [];
  for (const d of snap.docs) {
    const x = d.data(), id = d.id, tag = (String(x.name || '').match(TAGRE) || [, ''])[1] || ({ DIA: '鑽面', BLK: '黑面', WHT: '白面' }[(id.match(/-(DIA|BLK|WHT)$/) || [])[1]] || '');
    let brand = x.brand, name = x.name;
    if (FIX[id]) { brand = FIX[id][0]; name = FIX[id][1] || id; }
    else if (x.brand === 'Rolex') { const f = P.rolexFamily(id), cur = String(x.name || '').replace(TAGRE, ''); if (f && !cur.startsWith(f)) name = f + (tag ? ' ' + tag : ''); }
    if (brand !== x.brand || name !== x.name) changes.push({ id, ref: d.ref, from: `${x.brand} / ${x.name}`, brand, name });
  }
  for (const c of changes) console.log(`${c.id}: ${c.from}  ->  ${c.brand} / ${c.name}`);
  console.log(`${changes.length} models to fix`);
  if (!apply) { console.log('DRY_RUN_DONE'); return; }
  let nl = 0;
  for (const c of changes) {
    await c.ref.update({ brand: c.brand, name: c.name });
    const ls = await db.collection('listings').where('model', '==', c.id).get();
    for (let i = 0; i < ls.docs.length; i += 400) { const b = db.batch(); for (const d of ls.docs.slice(i, i + 400)) b.update(d.ref, { brand: c.brand, modelName: c.name }); await b.commit(); }
    nl += ls.size;
  }
  console.log(`FIX_DONE: ${changes.length} models, ${nl} listings updated`);
})().catch(e => { console.error(e); process.exit(1); });
