/**
 * Leads de Clickframes.
 * Meta: marcas DTC (suplementos, skincare, belleza, wellness y algo de digital)
 * con al menos 20 anuncios activos.
 * X: gente que habla de drama ads, AI ads o que está buscando editor.
 *
 *   npm run leads
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "data", "leads");
const CSV_PATH = path.join(OUT_DIR, "clickframes-leads.csv");
const MD_PATH = path.join(OUT_DIR, "clickframes-leads.md");
const MIN_ACTIVE_ADS = 20;
const MAX_PAGES = 36;
const MAX_BRAND_LOOKUPS = 24;
const MAX_PROFILES = 20;

const AD_QUERIES = [
  { query: "collagen supplement", country: "US", vertical: "suplementos" },
  { query: "magnesium supplement", country: "US", vertical: "suplementos" },
  { query: "creatine gummies", country: "US", vertical: "suplementos" },
  { query: "protein powder", country: "US", vertical: "suplementos" },
  { query: "gut health", country: "US", vertical: "wellness" },
  { query: "sleep gummies", country: "US", vertical: "wellness" },
  { query: "mushroom coffee", country: "US", vertical: "wellness" },
  { query: "skincare serum", country: "US", vertical: "skincare" },
  { query: "acne treatment", country: "US", vertical: "skincare" },
  { query: "hair growth serum", country: "US", vertical: "belleza" },
  { query: "anti-aging cream", country: "US", vertical: "belleza" },
  { query: "teeth whitening", country: "US", vertical: "belleza" },
  { query: "colageno", country: "MX", vertical: "suplementos" },
  { query: "online coaching", country: "US", vertical: "digital" },
];

const X_QUERIES = [
  { query: 'site:x.com "drama ads"', tag: "drama ads" },
  { query: 'site:x.com "drama ad" (ai OR meta OR tiktok OR editor)', tag: "drama ads" },
  { query: 'site:x.com "looking for" ("AI editor" OR "AI editors" OR "an AI editor")', tag: "busca editor AI" },
  { query: 'site:x.com "looking for" ("video editor" OR "ugc editor" OR "ads editor")', tag: "busca editor" },
  { query: 'site:x.com ("AI ads" OR "AI video ads" OR "AI UGC") ("looking for" OR editor OR hiring OR need)', tag: "AI ads" },
  { query: 'site:x.com ("need an editor" OR "need a video editor" OR "hiring an editor") (ads OR ugc OR creative OR creatives)', tag: "busca editor" },
];

const NOT_HANDLES = new Set([
  "home", "search", "explore", "share", "intent", "i", "hashtag", "settings", "privacy",
  "login", "signup", "compose", "messages", "notifications", "jobs", "topics", "photo",
  "status", "download", "about", "account", "features", "help", "support", "admin",
  "official", "shopify", "meta", "facebook", "instagram", "tiktok", "youtube", "google",
  "twitter", "x", "elonmusk", "clickframes",
]);

const SKIP_DOMAINS = [
  "facebook.com", "instagram.com", "fb.com", "fb.me", "tiktok.com", "youtube.com",
  "youtu.be", "google.com", "meta.com", "twitter.com", "x.com", "linktr.ee",
  "amzn.to", "amazon.com", "bit.ly", "tinyurl.com", "wa.me", "whatsapp.com",
  "apple.com", "play.google.com", "apps.apple.com", "messenger.com",
];

const BLOCK = /\b(onlyfans|crypto|nft|forex|casino|sportsbook|airdrop|web3)\b/i;
const PHYSICAL = new Set(["suplementos", "skincare", "belleza", "wellness"]);

function loadEnvLocal() {
  const file = path.join(ROOT, ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function api(pathname, params, attempt = 0) {
  const url = new URL(`https://api.scrapecreators.com${pathname}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, { headers: { "x-api-key": process.env.SCRAPECREATORS_API_KEY } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 429 && attempt < 2) {
    await sleep(1500 * (attempt + 1));
    return api(pathname, params, attempt + 1);
  }
  if (response.status === 404) return { results: [], success: false, credits_remaining: data.credits_remaining };
  if (!response.ok) {
    const error = new Error(`${pathname} ${response.status}: ${data.message || data.error || response.statusText}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function emailsIn(text) {
  if (!text) return [];
  const found = String(text).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  return [...new Set(found.map((item) => item.toLowerCase()))].filter(
    (email) => !/example\.com|email\.com|domain\.com|sentry\.|wixpress|schema\.org|noreply|no-reply|donotreply|png$|jpg$/.test(email),
  );
}

function domainOf(value) {
  if (!value) return "";
  const raw = /^https?:/i.test(value) ? value : `https://${value}`;
  try {
    const host = new URL(raw).hostname.replace(/^www\./, "").toLowerCase();
    if (!host.includes(".") || SKIP_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return "";
    return host;
  } catch {
    return "";
  }
}

function handlesFromUrl(value) {
  if (!value) return [];
  const matches = String(value).match(/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}/gi) || [];
  const handles = [];
  for (const match of matches) {
    const handle = new URL(match).pathname.split("/").filter(Boolean)[0] || "";
    if (/^[A-Za-z0-9_]{1,15}$/.test(handle) && !NOT_HANDLES.has(handle.toLowerCase())) handles.push(handle);
  }
  return handles;
}

function mentionsFrom(text) {
  const found = [];
  const re = /(^|[^A-Za-z0-9._%+-])@([A-Za-z0-9_]{1,15})\b/g;
  let match;
  while ((match = re.exec(String(text || "")))) {
    const handle = match[2];
    if (!NOT_HANDLES.has(handle.toLowerCase())) found.push(handle);
  }
  return found;
}

function aligned(a, b) {
  if (!a || !b || a.length < 5 || b.length < 5) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

function bestBrandHandle(results, brand, domain) {
  const scored = [];
  const brandKey = loose(brand);
  const domainKey = loose(String(domain).split(".")[0]);
  for (const result of results || []) {
    const text = `${result.title || ""} ${result.description || ""} ${result.url || ""}`;
    for (const handle of [...handlesFromUrl(result.url), ...mentionsFrom(text)]) {
      const handleKey = loose(handle);
      let score = 0;
      if (aligned(handleKey, domainKey)) score = 3;
      else if (aligned(handleKey, brandKey)) score = 2;
      if (score) scored.push({ handle, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.handle || "";
}

function loose(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function relatedToBrand(handle, name, bio, brand, domain) {
  const handleKey = loose(handle);
  const nameKey = loose(name);
  const brandKey = loose(brand);
  const domainKey = loose(String(domain).split(".")[0]);
  if (brandKey.length >= 4 && (handleKey.includes(brandKey) || nameKey.includes(brandKey))) return true;
  if (domainKey.length >= 5 && (handleKey.includes(domainKey) || nameKey.includes(domainKey))) return true;
  if (bio && domain && bio.toLowerCase().includes(domain.toLowerCase())) return true;
  return false;
}

function websiteFromLegacy(legacy) {
  const urls = [...(legacy.entities?.url?.urls || []), ...(legacy.entities?.description?.urls || [])];
  for (const item of urls) {
    const expanded = item.expanded_url || "";
    if (expanded && !/twitter\.com|x\.com|t\.co/i.test(expanded)) return expanded;
  }
  return "";
}

function adLibraryUrl(pageId) {
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${pageId}&search_type=page&media_type=all`;
}

function emptyLead(partial) {
  return {
    creator: "",
    platform: "",
    profile_url: "",
    followers: "",
    recent_views: "",
    fit_score: 1,
    contact_path: "",
    public_email: "",
    twitter: "",
    website: "",
    location: "",
    source: "",
    notes: "",
    segment: "",
    vertical: "",
    active_ads: "",
    ...partial,
  };
}

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function main() {
  loadEnvLocal();
  if (!process.env.SCRAPECREATORS_API_KEY) {
    console.error("Falta SCRAPECREATORS_API_KEY en .env.local.");
    process.exit(1);
  }

  const pages = new Map();
  for (const search of AD_QUERIES) {
    console.log(`Meta: ${search.query} (${search.country})`);
    const data = await api("/v1/facebook/adLibrary/search/ads", {
      query: search.query,
      country: search.country,
      status: "ACTIVE",
      media_type: "ALL",
      sort_by: "relevancy_monthly_grouped",
      search_type: "keyword_unordered",
      ad_type: "all",
      trim: true,
    });
    console.log(`  créditos ${data.credits_remaining} · resultados ${data.searchResultsCount ?? "?"}`);
    for (const ad of data.searchResults || []) {
      const snap = ad.snapshot || {};
      const domain = domainOf(snap.link_url) || domainOf(snap.caption) || domainOf((snap.extra_links || [])[0]);
      const name = ad.page_name || snap.page_name || "";
      if (!ad.page_id || !domain || !name || BLOCK.test(`${name} ${snap.body?.text || ""}`)) continue;
      const current = pages.get(ad.page_id) || {
        id: ad.page_id,
        name,
        domain,
        likes: Number(snap.page_like_count || 0),
        vertical: search.vertical,
        hits: 0,
      };
      current.hits += 1;
      current.likes = Math.max(current.likes, Number(snap.page_like_count || 0));
      if (PHYSICAL.has(search.vertical)) current.vertical = search.vertical;
      pages.set(ad.page_id, current);
    }
    await sleep(120);
  }

  const ranked = [...pages.values()]
    .filter((page) => page.likes >= 5)
    .sort((a, b) => {
      const band = (likes) => (likes >= 40 && likes <= 1500000 ? 0 : likes < 40 ? 1 : 2);
      return band(a.likes) - band(b.likes) || b.hits - a.hits;
    })
    .slice(0, MAX_PAGES);
  console.log(`Páginas únicas con tienda: ${pages.size}. Voy a contar anuncios de ${ranked.length}.`);

  const counted = await mapPool(ranked, 3, async (page) => {
    try {
      const data = await api("/v1/facebook/adLibrary/company/ads", {
        pageId: page.id,
        status: "ACTIVE",
        country: "ALL",
        trim: true,
      });
      const ads = data.results || [];
      const texts = ads.flatMap((ad) => {
        const snap = ad.snapshot || {};
        return [snap.body?.text, snap.caption, snap.link_url, snap.title, ...(snap.extra_links || []), ...(snap.extra_texts || [])];
      });
      const blob = texts.filter(Boolean).join("\n");
      const active = Number(data.searchResultsCount || ads.length);
      console.log(`  ${page.name}: ${active} anuncios activos`);
      return {
        ...page,
        active,
        email: emailsIn(blob)[0] || "",
        handles: [...new Set(texts.flatMap((text) => handlesFromUrl(text)))],
      };
    } catch (error) {
      console.warn(`  ${page.name}: ${error.message}`);
      return null;
    }
  });

  const qualified = counted
    .filter((page) => page && page.active >= MIN_ACTIVE_ADS)
    .sort((a, b) => b.active - a.active);
  const seenDomains = new Set();
  const brands = [];
  for (const page of qualified) {
    if (seenDomains.has(page.domain)) continue;
    seenDomains.add(page.domain);
    brands.push(page);
  }
  console.log(`Marcas con ${MIN_ACTIVE_ADS}+ anuncios activos: ${brands.length}`);

  const leads = [];
  const seen = new Set();

  function remember(lead) {
    const twitterKey = lead.twitter ? `tw:${lead.twitter.toLowerCase()}` : "";
    const emailKey = lead.public_email ? `em:${lead.public_email.toLowerCase()}` : "";
    const domainKey = lead.website ? `web:${domainOf(lead.website) || lead.website}` : "";
    if (twitterKey && seen.has(twitterKey)) return;
    if (emailKey && seen.has(emailKey)) return;
    if (!twitterKey && !emailKey && domainKey && seen.has(domainKey)) return;
    if (twitterKey) seen.add(twitterKey);
    if (emailKey) seen.add(emailKey);
    if (domainKey) seen.add(domainKey);
    leads.push(lead);
  }

  const lookups = brands.slice(0, MAX_BRAND_LOOKUPS);
  for (const brand of lookups) {
    let twitter = brand.handles[0] || "";
    let email = brand.email || "";
    if (!twitter) {
      const stem = brand.domain.split(".")[0];
      console.log(`X de marca: ${brand.name}`);
      try {
        const data = await api("/v1/google/search", { query: `site:x.com ${stem}`, region: "US" });
        twitter = bestBrandHandle(data.results, brand.name, brand.domain);
        if (!email) email = (data.results || []).flatMap((result) => emailsIn(`${result.title} ${result.description}`))[0] || "";
      } catch (error) {
        console.warn(`  google ${brand.name}: ${error.message}`);
      }
      await sleep(120);
    }

    let profileUrl = twitter ? `https://x.com/${twitter}` : adLibraryUrl(brand.id);
    let followers = "";
    let location = "";
    let bio = "";
    if (twitter) {
      try {
        const data = await api("/v1/twitter/profile", { handle: twitter, cache_max_age: "7d" });
        const legacy = data.legacy || {};
        const handle = legacy.screen_name || twitter;
        bio = legacy.description || "";
        followers = Number(legacy.followers_count || 0);
        location = legacy.location || "";
        if (!relatedToBrand(handle, legacy.name, bio, brand.name, brand.domain)) {
          twitter = "";
          profileUrl = adLibraryUrl(brand.id);
          followers = "";
          location = "";
          bio = "";
        } else {
          twitter = handle;
          profileUrl = `https://x.com/${handle}`;
          email = email || emailsIn(bio)[0] || "";
        }
      } catch (error) {
        console.warn(`  @${twitter}: ${error.message}`);
      }
    }

    const physical = PHYSICAL.has(brand.vertical);
    const fit = brand.active >= 30 && physical ? 5 : brand.active >= 20 && physical ? 4 : 3;
    const contact = email || (twitter ? `https://x.com/${twitter}` : `https://${brand.domain}`);
    remember(emptyLead({
      creator: brand.name,
      platform: twitter ? "twitter" : email ? "email" : "meta ads",
      profile_url: profileUrl,
      followers,
      fit_score: fit,
      contact_path: contact,
      public_email: email,
      twitter,
      website: `https://${brand.domain}`,
      location,
      source: "meta-ad-library",
      segment: "dtc-meta",
      vertical: brand.vertical,
      active_ads: brand.active,
      notes: `${brand.active} anuncios activos en Meta · ${brand.vertical}${bio ? ` · ${bio.slice(0, 140)}` : ""}`,
    }));
  }

  const xCandidates = new Map();
  for (const search of X_QUERIES) {
    console.log(`X: ${search.query}`);
    const data = await api("/v1/google/search", { query: search.query, region: "US", date_posted: "last-year" });
    for (const result of data.results || []) {
      const text = `${result.title || ""}\n${result.description || ""}`;
      if (BLOCK.test(text)) continue;
      for (const handle of handlesFromUrl(result.url)) {
        const current = xCandidates.get(handle.toLowerCase()) || { handle, text: "", tag: search.tag };
        current.text = `${current.text}\n${text}`.trim();
        current.tag = current.tag || search.tag;
        xCandidates.set(handle.toLowerCase(), current);
      }
    }
    await sleep(120);
  }

  const xQueue = [...xCandidates.values()].slice(0, MAX_PROFILES);
  console.log(`Perfiles de X por intención: ${xQueue.length}`);
  const people = await mapPool(xQueue, 3, async (candidate) => {
    try {
      const data = await api("/v1/twitter/profile", { handle: candidate.handle, cache_max_age: "7d" });
      const legacy = data.legacy || {};
      const handle = legacy.screen_name || candidate.handle;
      const bio = legacy.description || "";
      const blob = `${legacy.name || ""}\n${bio}\n${candidate.text}`;
      const buyer = /\b(ads?|ad creatives?|e-?com|ecommerce|ugc|creative|editor|dtc|d2c|shopify|meta|founder|roas|media buyer|brand)\b/i;
      const intent = /drama ads?|ai editor|ai ads|ai ugc|ai video ads/i;
      if (BLOCK.test(blob) || !buyer.test(blob) || !intent.test(`${candidate.tag}\n${candidate.text}\n${bio}`)) return null;
      if (/\b(jobs?|career|resume|cv|internship)\b/i.test(bio) && !/\b(ads?|ugc|creative)\b/i.test(bio)) return null;
      const email = emailsIn(bio)[0] || "";
      const followers = Number(legacy.followers_count || 0);
      let fit = candidate.tag === "drama ads" || candidate.tag === "busca editor AI" ? 5 : 4;
      if (followers > 250000) fit -= 1;
      if (followers > 0 && followers < 50) fit -= 1;
      return emptyLead({
        creator: legacy.name || handle,
        platform: "twitter",
        profile_url: `https://x.com/${handle}`,
        followers,
        fit_score: Math.max(1, fit),
        contact_path: email || `https://x.com/${handle}`,
        public_email: email,
        twitter: handle,
        website: websiteFromLegacy(legacy),
        location: legacy.location || "",
        source: `x:${candidate.tag}`,
        segment: "x-intent",
        vertical: candidate.tag,
        notes: `${candidate.tag}. ${bio.slice(0, 160)}`,
      });
    } catch (error) {
      console.warn(`  @${candidate.handle}: ${error.message}`);
      return null;
    }
  });
  for (const lead of people) if (lead && lead.fit_score >= 3) remember(lead);

  leads.sort((a, b) => b.fit_score - a.fit_score || Number(b.active_ads || 0) - Number(a.active_ads || 0));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  writeCsv(leads);
  writeReport(leads);
  const ready = leads.filter((lead) => lead.public_email || lead.twitter);
  console.log(`Leads: ${leads.length}. Con correo o X: ${ready.length}.`);
  console.log(CSV_PATH);
}

function writeCsv(rows) {
  const headers = [
    "creator", "segment", "vertical", "active_ads", "platform", "profile_url", "followers",
    "fit_score", "contact_path", "public_email", "twitter", "website", "location", "source", "notes",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) lines.push(headers.map((header) => csvCell(row[header])).join(","));
  fs.writeFileSync(CSV_PATH, `${lines.join("\n")}\n`);
}

function writeReport(leads) {
  const ready = leads.filter((lead) => lead.public_email || lead.twitter);
  const brands = leads.filter((lead) => lead.segment === "dtc-meta");
  const lines = [
    "# Leads Clickframes",
    "",
    "Marcas DTC con al menos 20 anuncios activos en Meta, más gente en X que ya pide drama ads, AI ads o un editor.",
    "",
    `Marcas: ${brands.length}. Con correo o X: ${ready.length}. Total: ${leads.length}.`,
    "",
    "| Creador | Segmento | Anuncios | Fit | Contacto | Notas |",
    "|---|---|---:|---:|---|---|",
  ];
  for (const lead of leads.slice(0, 50)) {
    const contact = lead.public_email || (lead.twitter ? `@${lead.twitter}` : lead.website);
    lines.push(`| ${String(lead.creator).replaceAll("|", "/")} | ${lead.vertical} | ${lead.active_ads || "—"} | ${lead.fit_score} | ${contact} | ${String(lead.notes).replaceAll("|", "/").slice(0, 180)} |`);
  }
  lines.push(
    "",
    "## Mensaje para una marca que ya pauta",
    "Vi que tienen decenas de anuncios activos. Armé un demo de cómo sacar el siguiente anuncio de drama pegando solo la página del producto, sin editor y en unos 10 minutos. ¿Se lo paso?",
    "",
    "## Mensaje para quien busca editor o AI ads",
    "Vi que estás buscando editor / probando AI ads. El demo enseña un anuncio de drama listo para Meta a partir de la URL del producto, sin montar un equipo de edición. ¿Te lo mando?",
    "",
  );
  fs.writeFileSync(MD_PATH, lines.join("\n"));
}

main().catch((error) => {
  if (error.status === 401 || error.status === 403) console.error("La clave de ScrapeCreators fue rechazada.");
  else console.error(error.message || error);
  process.exit(1);
});
