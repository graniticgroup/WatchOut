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
// Reference numbers become document IDs: upper-case, no spaces, "/" kept as "-".
const normRef = r => String(r || '').toUpperCase().replace(/\s+/g, '').replace(/[\/\\#?]+/g, '-').replace(/^-+|-+$/g, '');
// Same watch written different ways: dial colour added to the reference, or the bezel code left off.
const REF_ALIASES = { '116500': '116500LN', '116500W': '116500LN', '116500WHT': '116500LN', '116500BLK': '116500LN',
  '126500': '126500LN', '126500W': '126500LN', '126500WHT': '126500LN', '126500BLK': '126500LN' };
const DIAL_SUFFIX = /(BLACK|WHITE|BLK|WHT)$/;
// -> { ref, dial }  dial is 白面 / 黑面 when the suffix said so, else null
// Dial colour from the post text: 黑面 / 白面 / null. "熊貓 / panda" is the white-dial Daytona; "黑熊貓 / 反熊貓" the black.
function dialFromText(t) {
  const s = String(t || '');
  const black = /黑熊貓|反熊貓|reverse\s*panda|黑面|黑盤|黑色面|黑錶面|黑底|黑色錶盤|black\s*dial|\bblack\b|\bblk\b/i.test(s);
  const white = /(?<![黑反])熊貓|(?<!reverse\s?)panda|白面|白盤|白色面|白錶面|白底|白色錶盤|white\s*dial|\bwhite\b|\bwht\b/i.test(s);
  return black && !white ? '黑面' : white && !black ? '白面' : null;
}
// Models sold in two dials that WatchOut lists separately: reference -> { 黑面: id, 白面: id }
const DIAL_MODELS = {
  '116500LN': { '黑面': '116500LN-BLK', '白面': '116500LN-WHT' },
  '126500LN': { '黑面': '126500LN-BLK', '白面': '126500LN-WHT' }
};
// For these, a listing without a known dial is not stored (the uploader must send 黑面 or 白面).
const DIAL_REQUIRED = new Set(['116500LN', '126500LN']);
function splitByDial(ref, dial) { const d = DIAL_MODELS[ref]; return d && d[dial] ? d[dial] : ref; }
function canonRef(raw) {
  let r = normRef(raw), dial = null;
  const m = r.match(DIAL_SUFFIX);
  if (m && /\d{5,}[A-Z]*$/.test(r.slice(0, -m[1].length))) { dial = /^(BLACK|BLK)$/.test(m[1]) ? '黑面' : '白面'; r = r.slice(0, -m[1].length); }
  if (r === '116500W' || r === '126500W') dial = '白面';
  return { ref: REF_ALIASES[r] || r, dial };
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

module.exports = { sha, normBrand, normRef, canonRef, dialFromText, splitByDial, DIAL_MODELS, DIAL_REQUIRED, normCondition, normAccessories, parsePrice, inferCurrency, isRepost, median, monthOf, monthsAgo };
