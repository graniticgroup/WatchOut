'use strict';
const assert = require('assert');
const P = require('../lib/parse');

// currency inference
const inf = o => P.inferCurrency({ fx: 4.1, ...o });
assert.deepStrictEqual(inf({ text: '出 126610LN 2023 全套 HK$108,000 旺角交收' }), { currency: 'HKD', market: 'hk', source: 'text' });
assert.deepStrictEqual(inf({ text: '126610LN 2023 99新 NT$445,000' }), { currency: 'TWD', market: 'tw', source: 'text' });
assert.strictEqual(inf({ text: '黑水鬼 2023 台北面交 44.5萬', price: 445000 }).currency, 'TWD');
assert.strictEqual(inf({ text: '水鬼 2023 尖沙咀交收', price: 108000 }).currency, 'HKD');
assert.strictEqual(inf({ text: '有意 call 9123 4567 / +852 9123 4567', price: 108000 }).market, 'hk');
assert.strictEqual(inf({ text: '0912-345-678', price: 445000 }).market, 'tw');
// no text clue → price vs retail (Sub retail ≈ HK$86,600)
assert.deepStrictEqual(inf({ text: '126610LN 2023', price: 108000, refHKD: 86600 }), { currency: 'HKD', market: 'hk', source: 'price' });
assert.deepStrictEqual(inf({ text: '126610LN 2023', price: 445000, refHKD: 86600 }), { currency: 'TWD', market: 'tw', source: 'price' });
assert.strictEqual(inf({ text: '126610LN', price: 200000, refHKD: 0 }).currency, null);
assert.strictEqual(inf({ text: '126610LN', price: 108000, currency: 'HKD', currencyEvidence: 'text' }).source, 'text');

// parsing
assert.strictEqual(P.parsePrice('44.5萬'), 445000);
assert.strictEqual(P.parsePrice('HK$108,000'), 108000);
assert.strictEqual(P.parsePrice('108k'), 108000);
assert.strictEqual(P.parsePrice('PM'), null);
assert.strictEqual(P.normBrand('勞力士'), 'Rolex');
assert.strictEqual(P.normRef('5711/1A'), '5711-1A');
assert.strictEqual(P.normCondition('全新未戴'), '全新');
assert.strictEqual(P.normCondition('99新'), '99新');
assert.strictEqual(P.normCondition('近全新'), '99新');
assert.deepStrictEqual(P.normAccessories('全套'), ['盒', '保卡']);
assert.deepStrictEqual(P.normAccessories([], '淨錶'), ['單錶']);

// re-post detection
const a = { authorHash: 'x', model: '126610LN', productionYear: 2023, priceHKD: 108000, postedAt: '2026-11-01' };
assert.ok(P.isRepost(a, { ...a, priceHKD: 106000, postedAt: '2026-11-20' }));
assert.ok(!P.isRepost(a, { ...a, priceHKD: 100000 }));
assert.ok(!P.isRepost(a, { ...a, postedAt: '2026-12-20' }));
assert.ok(!P.isRepost(a, { ...a, authorHash: 'y' }));
assert.strictEqual(P.monthOf('2026-11-30T20:00:00Z'), '2026-12'); // 04:00 HK time on 1 Dec
assert.deepStrictEqual(P.canonRef('116500BLK'), { ref: '116500LN', dial: '黑面', dia: false });
assert.deepStrictEqual(P.canonRef('116500 wht'), { ref: '116500LN', dial: '白面', dia: false });
assert.deepStrictEqual(P.canonRef('116500W'), { ref: '116500LN', dial: '白面', dia: false });
assert.deepStrictEqual(P.canonRef('116500'), { ref: '116500LN', dial: null, dia: false });
assert.deepStrictEqual(P.canonRef('126610LN'), { ref: '126610LN', dial: null, dia: false });
assert.deepStrictEqual(P.canonRef('5711/1A'), { ref: '5711-1A', dial: null, dia: false });
assert.strictEqual(P.dialFromText('116500LN 白面 2019 全套'), '白面');
assert.strictEqual(P.dialFromText('Daytona 熊貓 99新'), '白面');
assert.strictEqual(P.dialFromText('Daytona 黑熊貓'), '黑面');
assert.strictEqual(P.dialFromText('116500 black dial'), '黑面');
assert.strictEqual(P.dialFromText('116500LN 2019'), null);
assert.strictEqual(P.dialFromText('黑面 白面 都有'), null);
assert.strictEqual(P.splitByDial('116500LN', '黑面'), '116500LN-BLK');
assert.strictEqual(P.splitByDial('116500LN', null), '116500LN');
assert.strictEqual(P.splitByDial('126610LN', '黑面'), '126610LN');
assert.deepStrictEqual(P.canonRef('126500BLK'), { ref: '126500LN', dial: '黑面', dia: false });
assert.deepStrictEqual(P.canonRef('126500 W'), { ref: '126500LN', dial: '白面', dia: false });
assert.deepStrictEqual(P.canonRef('126500'), { ref: '126500LN', dial: null, dia: false });
assert.strictEqual(P.splitByDial('126500LN', '白面'), '126500LN-WHT');
assert.strictEqual(P.splitByDial('126500LN', '黑面'), '126500LN-BLK');
const C = (r, b) => P.canonRef(r, b).ref;
assert.strictEqual(C('5167A-001', 'Patek Philippe'), '5167A'); assert.strictEqual(C('5167-1A-001', '百達翡麗'), '5167-1A');
assert.strictEqual(C('5267-200', 'Patek Philippe'), '5267-200A'); assert.strictEqual(C('5269-200R-001', 'Patek Philippe'), '5269-200R');
assert.strictEqual(C('PAM359', 'Panerai'), 'PAM00359'); assert.strictEqual(C('00359', '沛納海'), 'PAM00359');
assert.strictEqual(C('21030422001001', 'Omega'), '210.30.42.20.01.001'); assert.strictEqual(C('M79830RB-0010', 'Tudor'), '79830RB');
assert.strictEqual(C('126334G', 'Rolex'), '126334-DIA'); assert.strictEqual(C('126334BLUE', 'Rolex'), '126334');
assert.strictEqual(C('116613GLB', 'Rolex'), '116613LB-DIA'); assert.strictEqual(C('126711', 'Rolex'), '126711CHNR');
assert.strictEqual(C('𝟏𝟏𝟔𝟔𝟏𝟎', 'Rolex'), '116610'); assert.ok(P.AMBIGUOUS_REFS['116610']);
assert.strictEqual(C('15500OR', 'Rolex'), '15500OR'); assert.strictEqual(C('14060M', 'Rolex'), '14060M');
assert.deepStrictEqual(P.canonRef('116520WHT', 'Rolex'), { ref: '116520', dial: '白面', dia: false });
assert.strictEqual(P.splitByDial('216570', '黑面'), '216570-BLK');
console.log('all parse tests passed');
