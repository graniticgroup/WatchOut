'use strict';
// One-off: create the starter model list (with Wikimedia photos) and the 24 source groups.
// Run from the functions folder:  node scripts/seed-models.js
// Needs: gcloud auth application-default login   (or GOOGLE_APPLICATION_CREDENTIALS)
//        and GCLOUD_PROJECT=<your-project-id>
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { findPhoto } = require('../lib/photo');
initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();

// Retail (公價) figures are placeholders: check them against each brand's HK and TW price lists and edit in the Firebase console.
const MODELS = [
  { ref: '126610LN', brand: 'Rolex', name: 'Submariner Date', nameZh: '勞力士', aliases: ['黑水鬼', '水鬼', 'Sub'], retailHKD: 86600, retailTWD: 371000 },
  { ref: '126710BLRO', brand: 'Rolex', name: 'GMT-Master II', nameZh: '勞力士', aliases: ['百事圈', 'Pepsi', '可樂圈'], retailHKD: 93700, retailTWD: 401000 },
  { ref: '126500LN', brand: 'Rolex', name: 'Cosmograph Daytona', nameZh: '勞力士', aliases: ['迪通拿', '地通拿', 'Daytona'], retailHKD: 126300, retailTWD: 540000 },
  { ref: '5711-1A', brand: 'Patek Philippe', name: 'Nautilus', nameZh: '百達翡麗', aliases: ['鸚鵡螺', '5711'], retailHKD: 265000, retailTWD: 1130000 },
  { ref: '15510ST', brand: 'Audemars Piguet', name: 'Royal Oak', nameZh: '愛彼', aliases: ['皇家橡樹', 'RO'], retailHKD: 232000, retailTWD: 990000 },
  { ref: '310.30.42.50.01.002', brand: 'Omega', name: 'Speedmaster Moonwatch', nameZh: '歐米茄', aliases: ['登月錶', '超霸', 'Speedy'], retailHKD: 56900, retailTWD: 243000 },
  { ref: 'M79030N', brand: 'Tudor', name: 'Black Bay 58', nameZh: '帝舵', aliases: ['小黑灣', 'BB58'], retailHKD: 31900, retailTWD: 136000 }
];
const GROUPS = ['248915835316144', '1632686386984077', '1611906775764741', '286533725764419', '226931408511608', '28watcheshk', 'rolexwatch', 'queenemperor',
  '1616941891728993', '318298428706978', '1266280243454394', '406023837293538', '959361470748551', '3260684747561008', '426447542048486', 'TDSGEWACTHMAN',
  '1028370963862353', '443258619448414', '182980581890169', '1435907956665588', 'hkwatch', '661277397317969', '822300341597527', '735420266660867'];

(async () => {
  for (const m of MODELS) {
    const photo = await findPhoto(m.brand, m.name, m.ref);
    await db.doc(`models/${m.ref}`).set({ ...m, ...(photo || {}), photoChecked: true }, { merge: true });
    console.log(m.ref, photo ? `photo: ${photo.photoLicense} by ${photo.photoCredit}` : 'no free photo found (add photoUrl by hand)');
  }
  for (const g of GROUPS) await db.doc(`groups/${g}`).set({ groupId: g, url: `https://www.facebook.com/groups/${g}` }, { merge: true });
  console.log(`seeded ${MODELS.length} models and ${GROUPS.length} groups`);
})();
