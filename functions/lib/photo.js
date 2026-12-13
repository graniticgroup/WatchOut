'use strict';
const UA = 'WatchOut/1.0 (watch price tracker)';
// Model photo from Wikimedia Commons (free licences only) ----------
async function findPhoto(brand, name, ref) {
  const queries = [`${brand} ${ref}`, `${brand} ${name}`];
  for (const q of queries) {
    const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=12'
      + '&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=800&gsrsearch=' + encodeURIComponent(q + ' filetype:bitmap');
    try {
      const j = await (await fetch(u, { headers: { 'User-Agent': UA } })).json();
      const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => a.index - b.index);
      for (const p of pages) {
        const ii = p.imageinfo && p.imageinfo[0]; if (!ii || !/jpeg|png|webp/.test(ii.mime)) continue;
        const md = ii.extmetadata || {};
        const lic = (md.LicenseShortName && md.LicenseShortName.value) || '';
        if (!/^(CC|Public domain|PD)/i.test(lic) || /NonFree|fair use/i.test(lic)) continue;
        const artist = ((md.Artist && md.Artist.value) || '').replace(/<[^>]+>/g, '').trim();
        return { photoUrl: ii.thumburl || ii.url, photoCredit: artist || 'Wikimedia Commons', photoLicense: lic, photoPage: ii.descriptionurl };
      }
    } catch (e) { console.warn('photo lookup failed', q, e.message); }
  }
  return null;
}

module.exports = { findPhoto };
