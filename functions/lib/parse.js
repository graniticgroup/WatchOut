// Pure helpers: no Firebase imports, so they can be unit-tested with plain Node.
'use strict';
const crypto = require('crypto');

const sha = (s, n = 16) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, n);

const BRANDS = {
  rolex: 'Rolex', '勞力士': 'Rolex', '劳力士': 'Rolex',
  'patek philippe': 'Patek Philippe', patek: 'Patek Philippe', pp: 'Patek Philippe', '百達翡麗': 'Patek Philippe', '百达翡丽': 'Patek Philippe',
  'audemars piguet': 'Audemars Piguet', ap: 'Audemars Piguet', '愛彼': 'Audemars Piguet', '爱彼': 'Audemars Piguet',
  omega: 'Omega', '歐米茄': 'Omega', '欧米茄': 'Omega', tudor: 'Tudor', '帝舵': 'Tudor',
  cartier: 'Cartier', '卡地亞': 'Cartier', 'vacheron constantin': 'Vacheron Constantin', vc: 'Vacheron Constantin', '江詩丹頓': 'Vacheron Constantin',
  'richard mille': 'Richard Mille', rm: 'Richard Mille', iwc: 'IWC', '萬國': 'IWC', panerai: 'Panerai', '沛納海': 'Panerai',
  'grand seiko': 'Grand Seiko', gs: 'Grand Seiko', seiko: 'Seiko', '精工': 'Seiko', breitling: 'Breitling', '百年靈': 'Breitling',
  'tag heuer': 'TAG Heuer', '泰格豪雅': 'TAG Heuer', hublot: 'Hublot', '宇舶': 'Hublot', 'jaeger-lecoultre': 'Jaeger-LeCoultre', jlc: 'Jaeger-LeCoultre', '積家': 'Jaeger-LeCoultre'
};
const normBrand = b => { const k = String(b || '').trim().toLowerCase(); return BRANDS[k] || String(b || '').trim(); };
// Reference numbers become document IDs: upper-case, no spaces, "/" kept as "-". NFKC turns fancy digits (𝟏𝟏𝟔) into plain ones.
const normRef = r => String(r || '').normalize('NFKC').toUpperCase().replace(/\s+/g, '').replace(/[\/\\#?]+/g, '-').replace(/^-+|-+$/g, '');

// ---- Rolex reference rules (checked against rolex.com and dealer reference lists, Dec 2026) ----
// Letters that are part of the official reference (bezel / gem codes).
const RX_OFFICIAL = ['BLNR', 'BLRO', 'GRNR', 'CHNR', 'VTNR', 'CHNT', 'SABR', 'SACI', 'SATS', 'TBR', 'RBR', 'BBR', 'LN', 'LV', 'LB', 'DB', 'GV', 'SA'];
// Letters posters add for a diamond / gem-set dial: kept as a separate "<ref>-DIA" model (鑽面).
const RX_DIAMOND = new Set(['G', 'NG', 'A', 'MOP', 'PAVE', 'GBK', 'D', 'DIA']);
// Dial colours / nicknames posters add after the digits: dropped. Other letters are left alone.
const RX_COLOUR = new Set(['BLK', 'BLACK', 'WHT', 'WHITE', 'W', 'BLUE', 'GREY', 'GRAY', 'GREEN', 'GRN', 'RED', 'SLV', 'SILVER', 'CHO', 'CHOC', 'PINK', 'MINT', 'PALM', 'WIM', 'EIM', 'SUN', 'ZER', 'ZI', 'OLD', 'SOLD', 'PAUL', 'FULL', 'MET', 'METE', 'YML', 'PN', 'PNM', 'GMT', 'J', 'K', 'T', 'NJ', 'COKE', 'LM', 'HLRO', 'VNTR']);
// Spellings that mean one specific official reference.
const REF_ALIASES = {
  '116500': '116500LN', '126500': '126500LN', '12671BLNR': '126710BLNR', '126710VTNR': '126720VTNR', '126720BLRO': '126720VTNR', '126720': '126720VTNR',
  '114060LN': '114060', '124060LN': '124060', '16610LN': '16610', '116509LN': '116509',
  '116515': '116515LN', '126515': '126515LN', '126518': '126518LN', '126519': '126519LN',
  '116619': '116619LB', '116659': '116659SABR', '116713': '116713LN', '116713GRNR': '116713LN', '116718': '116718LN',
  '126711': '126711CHNR', '126713': '126713GRNR', '126715': '126715CHNR', '126718': '126718GRNR', '126719': '126719BLRO', '126719BLNR': '126719BLRO',
  '126610LB': '126610', '126589': '126589RBR',
  // Patek: same reference written short / long
  '5267-200': '5267-200A', '5267A': '5267-200A', '5268R-200R': '5268-200R', '5269R': '5269-200R', '1200A': '7300-1200A',
  // AP: zero typed for the letter O
  '264700R': '26470OR'
};
// Bare numbers that match more than one official reference: not stored until the uploader sends the full one.
const AMBIGUOUS_REFS = {
  '116610': ['116610LN', '116610LV'], '126610': ['126610LN', '126610LV'],
  '116613': ['116613LB', '116613LN'], '126613': ['126613LB', '126613LN'],
  '116618': ['116618LB', '116618LN'], '126618': ['126618LB', '126618LN'],
  '116710': ['116710BLNR', '116710LN'], '126710': ['126710BLRO', '126710BLNR', '126710GRNR']
};
const COLOUR_DIAL = s => /^(BLK|BLACK)$/.test(s) ? '黑面' : /^(WHT|WHITE|W)$/.test(s) ? '白面' : null;
// -> { ref, dial, dia }  dial = 白面 / 黑面 when a colour suffix said so; dia = true for a diamond-dial suffix
function canonRef(raw, brand) {
  let r = normRef(raw), dial = null, dia = false;
  const b = normBrand(brand || '');
  if (b === 'Patek Philippe') r = r.replace(/-0\d{2}$/, '');
  else if (b === 'Omega') { const d = r.replace(/\./g, ''); if (/^\d{14}$/.test(d)) r = d.replace(/^(\d{3})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})$/, '$1.$2.$3.$4.$5.$6'); }
  else if (b === 'Tudor') r = r.replace(/^M(?=\d{5})/, '').replace(/(?<=^\d{5}[A-Z]*)-\d{4}$/, '');
  if (b === 'Panerai' || /^PAM\d/.test(r)) { const m = r.match(/^(?:PAM)?0*(\d{1,5})$/); if (m) r = 'PAM' + m[1].padStart(5, '0'); }
  const m = (b === 'Rolex' || !b) && r.match(/^(\d{4,6})([A-Z]*)$/);
  if (m) {
    const [, num, suf] = m;
    let off = RX_OFFICIAL.find(o => suf === o) || '', rest = off ? '' : suf;
    if (!off) { off = RX_OFFICIAL.find(o => suf.endsWith(o) && suf !== o) || ''; rest = off ? suf.slice(0, -off.length) : suf; }
    if (!off) { const o = RX_OFFICIAL.find(o => suf.startsWith(o) && RX_DIAMOND.has(suf.slice(o.length))); if (o) { off = o; rest = suf.slice(o.length); } }
    if (/^(G|N)LB$/.test(suf)) { off = 'LB'; rest = 'G'; }
    if (rest && RX_DIAMOND.has(rest)) { dia = true; r = num + off; }
    else if (!rest || RX_COLOUR.has(rest)) { dial = rest ? COLOUR_DIAL(rest) : null; r = num + off; }
  }
  r = REF_ALIASES[r] || r;
  if (dia) r += '-DIA';
  return { ref: r, dial, dia };
}
// Dial colour from the post text: 黑面 / 白面 / null. "熊貓 / panda" is the white-dial Daytona; "黑熊貓 / 反熊貓" the black.
function dialFromText(t) {
  const s = String(t || '');
  const black = /黑熊貓|反熊貓|reverse\s*panda|黑面|黑盤|黑色面|黑錶面|黑底|黑色錶盤|black\s*dial|\bblack\b|\bblk\b/i.test(s);
  const white = /(?<![黑反])熊貓|(?<!reverse\s?)panda|白面|白盤|白色面|白錶面|白底|白色錶盤|white\s*dial|\bwhite\b|\bwht\b|polar|北極/i.test(s);
  return black && !white ? '黑面' : white && !black ? '白面' : null;
}
// Models sold in two dials that WatchOut lists separately: reference -> { 黑面: id, 白面: id }
const DIAL_MODELS = Object.fromEntries(['116500LN', '126500LN', '116520', '216570', '226570']
  .map(r => [r, { '黑面': r + '-BLK', '白面': r + '-WHT' }]));
// Not stored without a known dial / full reference: the uploader must send 黑面 / 白面, or e.g. 116610LV.
const DIAL_REQUIRED = new Set(Object.keys(DIAL_MODELS));
const HIDDEN_POOLS = new Set([...DIAL_REQUIRED, ...Object.keys(AMBIGUOUS_REFS)]);
function splitByDial(ref, dial) { const d = DIAL_MODELS[ref]; return d && d[dial] ? d[dial] : ref; }

// Rolex reference -> collection name, so a wrong name from a post ("268622 Daytona") is not used.
const RX_FAMILY = [
  [/^(16550|16570|216570|226570)$/, 'Explorer II'],
  [/^(1165\d\d|1265\d\d|165[12]\d)$/, 'Cosmograph Daytona'],
  [/^(14060|114060|124060|5512|5513)$/, 'Submariner'],
  [/^(16610|16613|16618|16800|16803|1166(10|13|18|19)|1266(10|13|18|19))$/, 'Submariner Date'],
  [/^(116660|126660|136660|126067)$/, 'Deepsea'],
  [/^(16600|16660|116600|126600|126603)$/, 'Sea-Dweller'],
  [/^(16750|16753|16758|16700)$/, 'GMT-Master'],
  [/^(1167\d\d|1267\d\d|167\d\d)$/, 'GMT-Master II'],
  [/^(11668\d|126680|126688)$/, 'Yacht-Master II'],
  [/^(1166(21|22|55|58|59)|1266(21|22|55|59)|2266(27|58|59)|2686(21|22|55)|1686\d\d|1696\d\d|1662\d)$/, 'Yacht-Master'],
  [/^(14270|114270|124270|124273|214270|224270)$/, 'Explorer'],
  [/^(3269\d\d|3262\d\d|3261\d\d|3369\d\d|3362\d\d)$/, 'Sky-Dweller'],
  [/^116400$/, 'Milgauss'], [/^(116900|126900|14000|14010|114210)$/, 'Air-King'],
  [/^(1272\d\d|1273\d\d)$/, 'Land-Dweller'], [/^525\d\d$/, 'Perpetual 1908'],
  [/^(18\d\d\d|118\d\d\d|128\d\d\d|218\d\d\d|228\d\d\d)$/, 'Day-Date'],
  [/^(114200|114300|116000|115200|115234|124200|124300|126000|134300|176\d\d\d|177\d\d\d|276200|277\d\d\d|126003|134303|67480|67483|76094|15000|15053|15200|15505)$/, 'Oyster Perpetual'],
  [/^(1781\d\d|1782\d\d|1783\d\d|2782\d\d|2783\d\d|2785\d\d|68\d\d\d|78\d\d\d)$/, 'Datejust 31'],
  [/^(1791\d\d|1793\d\d|2791\d\d|2793\d\d|2794\d\d|69\d\d\d|79173|79174|79178)$/, 'Lady-Datejust'],
  [/^(16[0-2]\d\d|1161\d\d|1162\d\d|1163\d\d|1262\d\d|1263\d\d|1183\d\d)$/, 'Datejust']
];
function rolexFamily(ref) {
  const m = String(ref).match(/^(\d{5,6})/); if (!m) return null;
  for (const [re, f] of RX_FAMILY) if (re.test(m[1])) return f;
  return null;
}

// Condition → one of 全新 / 99新 / 95新 / 9成新 / 二手 (other used)
function normCondition(c, text = '') {
  const s = `${c || ''} ${text}`;
  if (/99|近全新|幾近全新|極新|极新|mint/i.test(c || '')) return '99新';
  if (/全新|未戴|未使用|未配戴|brand\s*new|\bBNIB\b|\bunworn\b/i.test(c || '') || (!c && /(?<!近)全新|未戴|未使用/.test(text))) return '全新';
  if (/99|近全新|極新|极新|mint/i.test(s)) return '99新';
  if (/9[5-8]|95新|九五/i.test(s)) return '95新';
  if (/9成|九成|90%|8成|八成/i.test(s)) return '9成新';
  return '二手';
}

// Accessories → array of 盒 / 保卡 / 說明書 / 錶節 / 單錶
function normAccessories(a, text = '') {
  const s = (Array.isArray(a) ? a.join(' ') : String(a || '')) + ' ' + text;
  if (/全套|full\s*set|盒證齊全|盒卡齊/i.test(s)) return ['盒', '保卡'];
  const out = [];
  if (/盒|box/i.test(s)) out.push('盒');
  if (/保卡|保證卡|保证卡|卡|warranty|card|paper/i.test(s)) out.push('保卡');
  if (/說明書|说明书|manual|booklet/i.test(s)) out.push('說明書');
  if (/錶節|表节|錶粒|link/i.test(s)) out.push('錶節');
  return out.length ? out : ['單錶'];
}

// "44.5萬" / "108k" / "HK$108,000" / 108000 → number
function parsePrice(p) {
  if (typeof p === 'number') return p > 0 ? p : null;
  const s = String(p || '').replace(/[,，\s]/g, '');
  const m = s.match(/(\d+(?:\.\d+)?)(萬|万|w|k|千)?/i);
  if (!m) return null;
  let v = parseFloat(m[1]);
  const u = (m[2] || '').toLowerCase();
  if (u === '萬' || u === '万' || u === 'w') v *= 1e4; else if (u === 'k' || u === '千') v *= 1e3;
  return v > 0 ? Math.round(v) : null;
}

const HK_PLACES = /香港|港島|九龍|新界|旺角|尖沙咀|尖東|中環|上環|金鐘|灣仔|銅鑼灣|北角|鰂魚涌|觀塘|九龍灣|荃灣|葵涌|沙田|大圍|元朗|屯門|將軍澳|太子|深水埗|油麻地|佐敦|紅磡|上水|粉嶺|大埔|東涌|西環|鴨脷洲|港鐵|MTR/;
const TW_PLACES = /台灣|臺灣|台北|臺北|新北|桃園|新竹|台中|臺中|台南|臺南|高雄|基隆|嘉義|彰化|屏東|宜蘭|花蓮|捷運|超商|7-11取貨|全家取貨/;
const HKD_TXT = /HK\$|HKD|港幣|港币|港紙|港元|蚊/i;
const TWD_TXT = /NT\$|NTD|TWD|台幣|臺幣|新台幣|新臺幣/i;

/**
 * Decide currency + market for one post.
 * ref: a reference price for the model in HKD (retail or recent median), or 0 if unknown.
 * Returns {currency, market, source} where source is text | location | price | null.
 */
function inferCurrency({ currency, currencyEvidence = '', text = '', location = '', phone = '', price, refHKD = 0, fx = 4.1 }) {
  const where = `${location} ${phone} ${text}`;
  const hkLoc = HK_PLACES.test(where) || /\+?852[\s-]?\d{4}/.test(where);
  const twLoc = TW_PLACES.test(where) || /\+?886[\s-]?\d|09\d{2}[\s-]?\d{3}[\s-]?\d{3}/.test(where);
  const locMarket = hkLoc && !twLoc ? 'hk' : twLoc && !hkLoc ? 'tw' : null;

  let cur = null, source = null;
  const c = String(currency || '').toUpperCase();
  const tH = HKD_TXT.test(text), tT = TWD_TXT.test(text);
  if (tH && !tT) { cur = 'HKD'; source = 'text'; }
  else if (tT && !tH) { cur = 'TWD'; source = 'text'; }
  else if ((c === 'HKD' || c === 'TWD') && /text|symbol|explicit/i.test(String(currencyEvidence))) { cur = c; source = 'text'; }
  if (!cur && locMarket) { cur = locMarket === 'hk' ? 'HKD' : 'TWD'; source = 'location'; }
  if (!cur && price && refHKD) {
    const dH = Math.abs(Math.log(price / refHKD)), dT = Math.abs(Math.log(price / (refHKD * fx)));
    if (Math.abs(dH - dT) > 0.4) { cur = dH < dT ? 'HKD' : 'TWD'; source = 'price'; }
  }
  if (!cur && (c === 'HKD' || c === 'TWD')) { cur = c; source = 'price'; } // Muse's own guess, weakest evidence
  if (!cur) return { currency: null, market: null, source: null };
  return { currency: cur, market: locMarket || (cur === 'HKD' ? 'hk' : 'tw'), source };
}

// Same seller re-posting the same watch: same model + year, price within 3%, within 30 days.
function isRepost(a, b) {
  if (a.authorHash !== b.authorHash || a.model !== b.model) return false;
  if ((a.productionYear || 0) !== (b.productionYear || 0)) return false;
  if (Math.abs(a.priceHKD - b.priceHKD) / Math.max(a.priceHKD, b.priceHKD) > 0.03) return false;
  return Math.abs(new Date(a.postedAt) - new Date(b.postedAt)) <= 30 * 864e5;
}

const median = a => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
const monthOf = d => { const t = new Date(new Date(d).getTime() + 8 * 36e5); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; }; // HK/TW time
const monthsAgo = (n, now = new Date()) => monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 15)));

module.exports = { sha, normBrand, normRef, canonRef, rolexFamily, dialFromText, splitByDial, DIAL_MODELS, DIAL_REQUIRED, AMBIGUOUS_REFS, HIDDEN_POOLS, normCondition, normAccessories, parsePrice, inferCurrency, isRepost, median, monthOf, monthsAgo };
