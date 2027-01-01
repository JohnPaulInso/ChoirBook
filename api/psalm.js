// (2026-07-13) Vercel serverless proxy for Sulugoon Bisaya & Universalis PH English daily Psalms; prev: browser-only fetch
function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#x2010;|&#8211;|&ndash;/gi, '-')
    .replace(/&rsquo;|&#8217;/gi, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSulugoon(html, dateStr) {
  const feastM = html.match(/class=["'][^"']*liturgical-title-main[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i);
  const feast = feastM ? stripTags(feastM[1]) : '';
  const [y, m, d] = dateStr.split('-');
  const schedRe = new RegExp(`href=["']([^"']*/readings/${y}/${m}/${d}/([^/"'?#]+)/?)["'][^>]*>([\\s\\S]*?)<\\/a>`, 'gi');
  const schedules = [];
  let sm;
  while ((sm = schedRe.exec(html))) {
    const slug = sm[2];
    if (slug && !schedules.some((x) => x.slug.toLowerCase() === slug.toLowerCase())) {
      schedules.push({ slug, label: stripTags(sm[3]) || slug });
    }
  }
  const salmoStart = html.search(/<h[23][^>]*class=["'][^"']*reading-title[^"']*["'][^>]*>\s*SALMO\s+RESPONSORYO/i);
  if (salmoStart < 0) return { feast, citation: '', response: '', altResponse: '', schedules };
  const after = html.slice(salmoStart + 20);
  const nextH = after.search(/<h[23][^>]*class=["'][^"']*reading-title/i);
  const sec = nextH > 0 ? after.slice(0, nextH) : after.slice(0, 4000);
  const citM = sec.match(/class=["'][^"']*reading-citation[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
  const citation = citM ? stripTags(citM[1]) : '';
  const resps = [...sec.matchAll(/class=["'][^"']*psalm-response[^"']*["'][^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => stripTags(m[1]))
    .filter(Boolean);
  const uniq = [...new Set(resps)];
  return { feast, citation, response: uniq[0] || '', altResponse: uniq[1] || '', schedules };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const dateStr = String((req.query && req.query.date) || '').trim();
  const lang = String((req.query && req.query.lang) || 'bisaya').toLowerCase() === 'english' ? 'english' : 'bisaya';
  const sched = String((req.query && req.query.sched) || '').replace(/[^a-zA-Z0-9_-]/g, '');

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return res.status(400).json({ error: 'Invalid date format (expected YYYY-MM-DD)' });
  }

  try {
    if (lang === 'english') {
      const ymd = dateStr.replace(/-/g, '');
      const r = await fetch(`https://universalis.com/Philippines/${ymd}/jsonpmass.js`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      if (!r.ok) return res.status(r.status).json({ error: 'English Psalm not available for ' + dateStr });
      const raw = await r.text();
      const jsonStr = raw.replace(/^\s*universalisCallback\s*\(\s*/, '').replace(/\s*\)\s*;?\s*$/, '');
      const data = JSON.parse(jsonStr);
      const ps = data && data.Mass_Ps;
      if (!ps || !ps.text) return res.status(404).json({ error: 'No English Responsorial Psalm found' });
      const italicM = ps.text.match(/<i[^>]*>([\s\S]*?)<\/i>/i);
      const response = stripTags(italicM ? italicM[1] : ps.text);
      const feast = stripTags(data.day || '');
      const citation = stripTags(ps.source || '');
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      return res.status(200).json({
        date: dateStr, lang: 'english', schedule: '', schedules: [],
        feast, citation, response, altResponse: '',
        originalResponse: response, isEdited: false,
        source: 'PH Lectionary (Universalis)', savedAt: Date.now()
      });
    }

    const [y, m, d] = dateStr.split('-');
    const url = `https://sulugoon.com/readings/${y}/${m}/${d}/` + (sched ? `${encodeURIComponent(sched)}/` : '');
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return res.status(r.status).json({ error: 'Sulugoon has no reading yet for ' + dateStr });
    const html = await r.text();
    let parsed = parseSulugoon(html, dateStr);
    let activeSched = sched;
    const allScheds = parsed.schedules || [];
    if (!parsed.response && !sched && allScheds.length > 0) {
      const dayOpt = allScheds.find((x) => /^day$/i.test(x.slug)) || allScheds[allScheds.length - 1];
      activeSched = dayOpt.slug;
      const r2 = await fetch(`https://sulugoon.com/readings/${y}/${m}/${d}/${encodeURIComponent(activeSched)}/`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      if (r2.ok) parsed = parseSulugoon(await r2.text(), dateStr);
    }
    if (!parsed.response) return res.status(404).json({ error: 'Responsorial Psalm not found for ' + dateStr });
    res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json({
      date: dateStr, lang: 'bisaya', schedule: activeSched, schedules: allScheds,
      feast: parsed.feast, citation: parsed.citation,
      response: parsed.response, altResponse: parsed.altResponse || '',
      originalResponse: parsed.response, isEdited: false,
      source: 'Sulugoon (Bisaya)', savedAt: Date.now()
    });
  } catch (err) {
    return res.status(502).json({ error: err && err.message ? err.message : 'Upstream fetch failed' });
  }
};
