// Removes a model's summary doc so the site stops showing it. Its listings stay in the database.
// Usage: node scripts/hide-model.js [--apply] MODEL
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const args = process.argv.slice(2), apply = args[0] === '--apply', id = apply ? args[1] : args[0];
initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'watchout-84874' });
const db = getFirestore();
(async () => {
  const m = await db.doc(`models/${id}`).get();
  const n = (await db.collection('listings').where('model', '==', id).count().get()).data().count;
  console.log(`${id}: model doc ${m.exists ? 'exists' : 'missing'}, ${n} listings kept`);
  if (apply && m.exists) { await db.doc(`models/${id}`).delete(); console.log('HIDE_DONE'); }
})().catch(e => { console.error(e); process.exit(1); });
