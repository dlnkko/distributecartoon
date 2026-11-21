/**
 * 100 dueños en X (Higgsfield, AI ads, videos con IA) y
 * 1000 anunciantes de Meta con Instagram, URL de la biblioteca y un contacto público.
 *
 *   node scripts/leads/bulk-leads.mjs
 */
import dns from "node:dns/promises";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const ROOT = process.cwd();
const OUT = path.join(ROOT, "data", "leads");
const DOWNLOADS = path.join(process.env.USERPROFILE || ROOT, "Downloads");
const STATE_PATH = path.join(OUT, "bulk-state.json");
const META_PATH = path.join(DOWNLOADS, "meta-advertisers.csv");
const X_PATH = path.join(DOWNLOADS, "twitter-owners.csv");
const TARGET_META = 1000;
const TARGET_X = 100;

const PRODUCTS = [
  ["collagen", "suplementos"], ["magnesium", "suplementos"], ["creatine", "suplementos"],
  ["protein powder", "suplementos"], ["ashwagandha", "suplementos"], ["probiotic", "wellness"],
  ["omega 3", "suplementos"], ["greens powder", "wellness"], ["berberine", "suplementos"],
  ["turmeric", "suplementos"], ["biotin", "belleza"], ["melatonin", "wellness"],
  ["electrolytes", "wellness"], ["pre workout", "suplementos"], ["sea moss", "suplementos"],
  ["shilajit", "suplementos"], ["lions mane", "suplementos"], ["mushroom coffee", "wellness"],
  ["matcha", "wellness"], ["vitamin d", "suplementos"], ["multivitamin", "suplementos"],
  ["colostrum", "suplementos"], ["nmn supplement", "suplementos"], ["sleep gummies", "wellness"],
  ["gut health", "wellness"], ["cortisol supplement", "wellness"], ["menopause", "wellness"],
  ["acne serum", "skincare"], ["retinol", "skincare"], ["vitamin c serum", "skincare"],
  ["hyaluronic acid", "skincare"], ["niacinamide", "skincare"], ["peptide serum", "skincare"],
  ["sunscreen", "skincare"], ["eye cream", "skincare"], ["anti aging cream", "skincare"],
  ["dark spot serum", "skincare"], ["hair growth", "belleza"], ["hair oil", "belleza"],
  ["teeth whitening", "belleza"], ["lash serum", "belleza"], ["brow serum", "belleza"],
  ["deodorant", "belleza"], ["body oil", "belleza"], ["perfume", "belleza"],
  ["scalp serum", "belleza"], ["beard oil", "belleza"], ["tanning drops", "belleza"],
  ["red light therapy", "wellness"], ["massage gun", "wellness"], ["collagen cream", "skincare"],
  ["mushroom gummies", "suplementos"], ["magnesium glycinate", "suplementos"],
  ["creatine gummies", "suplementos"], ["apple cider gummies", "wellness"],
  ["protein bar", "wellness"], ["bone broth", "wellness"], ["chlorophyll", "wellness"],
  ["colageno", "suplementos"], ["suero facial", "skincare"], ["cuidado capilar", "belleza"],
  ["whitening strips", "belleza"], ["posture corrector", "wellness"], ["blue light glasses", "wellness"],
  ["prenatal vitamin", "wellness"], ["testosterone supplement", "suplementos"],
  ["fiber supplement", "wellness"], ["keto gummies", "wellness"], ["hydration powder", "wellness"],
  ["face moisturizer", "skincare"], ["lip oil", "belleza"], ["self tanner", "belleza"],
  ["castor oil", "belleza"], ["rosemary oil hair", "belleza"], ["gut gummies", "wellness"],
  ["collagen peptides", "suplementos"], ["whey protein", "suplementos"], ["hair vitamins", "belleza"],
  ["under eye patches", "skincare"], ["sheet mask", "skincare"], ["face oil", "skincare"],
  ["body lotion", "belleza"], ["lip plumper", "belleza"], ["dry shampoo", "belleza"],
  ["teeth powder", "belleza"], ["whitening pen", "belleza"], ["magnesium oil", "wellness"],
  ["electrolyte packets", "wellness"], ["protein coffee", "wellness"], ["superfood powder", "wellness"],
  ["sleep patches", "wellness"], ["red light mask", "wellness"], ["gua sha", "belleza"],
  ["neck cream", "skincare"], ["mens skincare", "skincare"], ["beard growth", "belleza"],
  ["nail strengthener", "belleza"], ["hand cream", "belleza"], ["stretch mark cream", "belleza"],
  ["weight gummies", "wellness"], ["saffron supplement", "suplementos"], ["omega gummies", "suplementos"],
  ["womens probiotic", "wellness"], ["creatine monohydrate", "suplementos"], ["collagen drink", "suplementos"],
  ["skin barrier cream", "skincare"], ["vitamin c powder", "suplementos"], ["detox tea", "wellness"],
  ["shampoo", "belleza"], ["hair mask", "belleza"], ["scalp massager", "belleza"],
  ["crema facial", "skincare"], ["aceite de romero", "belleza"], ["blanqueador dental", "belleza"],
  ["colageno hidrolizado", "suplementos"], ["suero vitamina c", "skincare"], ["perfume oil", "belleza"],
];

const COUNTRIES = ["US", "GB", "CA", "AU", "IE", "NZ", "DE", "NL", "MX", "FR", "ES", "IT", "SE", "BR"];

const X_QUERIES = [
  'site:x.com higgsfield (slow OR expensive OR "too slow" OR unusable OR disappointed OR "not worth" OR waste OR broken OR laggy)',
  'site:x.com higgsfield ("my brand" OR "our brand" OR "my store" OR "my ads" OR "our ads" OR shopify OR founder OR dtc OR ecom)',
  'site:x.com higgsfield (creatives OR ugc OR "product video" OR "ad creative" OR "video ads")',
  'site:x.com "AI ads" ("my brand" OR "our brand" OR "my store" OR "our store" OR shopify OR "my product")',
  'site:x.com "AI video ads" (founder OR owner OR shopify OR dtc OR "my brand" OR "our brand")',
  'site:x.com "AI UGC" ("my brand" OR "our brand" OR shopify OR store OR founder OR "my product")',
  'site:x.com "AI videos" ("for my brand" OR "for our brand" OR "my product" OR "our product" OR shopify)',
  'site:x.com ("need AI" OR "need faster") ("AI ads" OR "AI videos" OR "AI video")',
  'site:x.com higgsfield (skincare OR supplement OR beauty OR shopify OR "my company")',
  'site:x.com "using AI" (ads OR creatives) (shopify OR "my brand" OR "our store" OR founder)',
  'site:x.com "videos con ia" (marca OR tienda OR anuncios OR producto OR negocio)',
  'site:x.com higgsfield (lento OR caro OR marca OR tienda OR anuncios)',
  'site:x.com "make AI ads" ("my brand" OR "our brand" OR shopify OR store OR product)',
  'site:x.com "AI creatives" (shopify OR founder OR "my brand" OR "dtc" OR "our ads")',
  'site:x.com "higgsfield" ("switched from" OR "instead of" OR alternative OR cancel)',
  'site:x.com "ad creatives" ("AI video" OR higgsfield) (brand OR store OR founder OR shopify)',
  'site:x.com "cancel" higgsfield (founder OR brand OR ecom OR shopify OR ads)',
  'site:x.com "AI UGC" ("my brand" OR "our ads" OR "for my" OR supplement OR skincare)',
  'site:x.com "higgsfield" ("my store" OR "our store" OR "my product" OR "product page")',
  'site:x.com "founder" ("AI ads" OR "AI UGC" OR "AI video ads") (ecom OR dtc OR shopify OR supplement OR skincare)',
  'site:x.com "co-founder" ("AI ads" OR higgsfield OR "AI UGC") (brand OR store OR shopify)',
  'site:twitter.com higgsfield (founder OR "my brand" OR shopify OR ecom) (ads OR slow OR cancel)',
  'site:x.com "drama ads" (founder OR brand OR shopify OR ecom OR "my product")',
  'site:x.com "AI videos" (founder OR "my brand") (shopify OR supplement OR skincare OR beauty)',
  'site:x.com "ecom founder" ("AI ads" OR "AI UGC" OR higgsfield OR "AI video ads")',
  'site:x.com "dtc" (founder OR owner) ("AI ads" OR higgsfield OR "AI UGC")',
  'site:x.com "shopify store" ("AI ads" OR "AI UGC" OR "AI videos") (founder OR "my brand")',
  'site:x.com "skincare" founder ("AI ads" OR "AI UGC" OR higgsfield)',
  'site:x.com "supplement brand" (founder OR owner) ("AI ads" OR "AI UGC")',
  'site:x.com "my Shopify" ("AI ads" OR "AI video" OR higgsfield)',
];

const SKIP_DOMAINS = [
  "facebook.com", "instagram.com", "fb.com", "fb.me", "tiktok.com", "youtube.com", "youtu.be",
  "google.com", "meta.com", "twitter.com", "x.com", "linktr.ee", "amazon.com", "amzn.to",
  "bit.ly", "tinyurl.com", "wa.me", "whatsapp.com", "apple.com", "walmart.com", "target.com",
  "sephora.com", "ulta.com", "etsy.com", "ebay.com", "wikipedia.org", "reddit.com",
];

const NOT_HANDLES = new Set([
  "home", "search", "explore", "share", "intent", "i", "hashtag", "settings", "privacy",
  "login", "signup", "compose", "messages", "notifications", "jobs", "photo", "status",
  "shopify", "meta", "facebook", "instagram", "tiktok", "youtube", "google", "twitter",
  "x", "higgsfield", "clickframes",
]);

const BAD_EMAIL = /noreply|no-reply|donotreply|sentry|wixpress|example\.com|email\.com|godaddy|cloudflare|schema\.org|squarespace|privacy@|abuse@|webmaster@|wordpress|jquery|wix\.com|png$|jpg$|shopify\.com|myshopify\.com/i;
const OWNER = /\b(founder|co-?founder|ceo|owner|i own|my brand|our brand|brand owner)\b/i;
const VENDOR = /\b(agency|we help|i help|for brands|ugc creator|ai filmmaker|newsletter|investor|\bvc\b|venture|general partner|building higgsfield|creator of higgsfield|makeugc|saas|waitlist|creative strategist|journalist|editor at)\b/i;
const BLOCK = /\b(onlyfans|crypto|nft|forex|casino|sportsbook|airdrop)\b/i;
const DRAMA = /reelshort|dramabox|netshort|shortnivo|vibeshort|dramawave|shortmax|shorttv|saros-tv|kalostv|goodshort|flextv|sereal|dramapop|snackshort|honeytoon|shortbox|mydramawave|reelife|shortical|hot dramas|short drama/i;
const RETAIL = /^(ulta|ultabeauty|foxtv|amazon|nike|sephora|target|walmart|wholefoods|priceline|pricelineau|dmdeutschland|instagram|shopify|meta|facebook|youtube|tiktok|google|higgsfield|costco|bootsuk|superdrug|cvs|walgreens|nordstrom|iherb|gnc|allblacks|spacenk|mecca|cultbeauty|lookfantastic|credobeauty|vitaminshoppe|hollandandbarrett|sprouts|kroger)$/;
const REJECT_X = new Set([
  "higgsfield", "higgsfield_ai", "alexmashrabov", "codentropy", "gadzhiiman", "georgesttock",
  "calixavelarde", "maxescu", "thepharmwriter", "yiqiw_", "salifsibane16", "obie", "kylebigley",
  "zakaria_airak", "harryguiness", "justinemoore", "harrystebbings",
]);
const SEED_OWNERS = [
  ["DTC Prophet", "dtcprophet", "9352", "5", "se queja de Higgsfield", "Dueño de una marca ecom familiar de 8 cifras", "Higgsfield funciona, pero corre mal y usa tácticas de suscripción scam. Lo está cancelando."],
  ["Enes Kırca", "MEnesKirca", "7070", "5", "se queja de Higgsfield", "Co-founder de 5+ marcas DTC. Más de $3M al año en pauta.", "Pide cancelar Higgsfield."],
  ["Andrew Cerami", "TheAndrewCerami", "3421", "5", "habla de AI UGC para su health brand", "Escala una health brand de 8 cifras. Más de $100M generados en ecom.", "Pregunta quién hace más de $3M al mes con AI ads."],
  ["Matt Orlić", "MattOrlic", "7465", "5", "necesita producción de AI UGC para su marca", "Co-founder de Qure Skincare. La marca llegó a $90M al año.", "Describe el sistema de AI UGC ads y busca quien produzca creativos para la marca."],
  ["Milan van Essen", "ecommilan", "2630", "5", "está buscando quien haga AI UGC", "Fundador ecom. Varias marcas de 7 cifras.", "Busca un creador de AI UGC para un talking-head de una marca de suplementos."],
  ["Jack", "consalvio", "4940", "5", "dice que el AI UGC actual no le sirve", "7 años en ecom. Fundador de Conzuri.", "Dice que el AI UGC es una pérdida de tiempo y de créditos."],
  ["Chris", "everestchris6", "26644", "5", "ya genera AI UGC para su marca", "Fundador.", "Armó un sistema que genera contenido de AI UGC para su marca todo el día."],
  ["Daniel", "thedanielokon", "11839", "4", "dueño de marcas de health y habla de AI ads", "Co-founder de ACTIV. Tiene marcas propias de 8 cifras en health y wellness.", "Habla de marcas que ya corren AI ads y drama ads."],
  ["Ac Hampton", "HamptonAc_", "5085", "4", "fundador ecom hablando de AI ads", "E-com founder. Dueño de su tienda.", "Habla de que el flujo de AI ads deja creativos genéricos."],
  ["Sam Posthuma", "samposthuma", "5320", "4", "fundador que habla de AI ads para su marca", "Fundador de varias marcas.", "Dice que los AI ads no le sirven y habla de su marca."],
  ["Dante Timpano", "TimpanoDante", "6452", "4", "dueño de marca hablando de AI video ads", "Brand owner. Invierte y escala marcas.", "Habla de las marcas que usan AI video ads."],
  ["Steven Borrelli", "stevenborrelli", "10522", "4", "fundador de Cuts Clothing hablando de AI ads", "CEO y fundador de Cuts Clothing.", "Comenta el uso de AI ads en apparel."],
];

function loadEnv() {
  for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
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
  if (response.status === 429 && attempt < 3) {
    await sleep(1500 * (attempt + 1));
    return api(pathname, params, attempt + 1);
  }
  if (response.status === 404) return { results: [], searchResults: [], success: false };
  if (!response.ok) {
    const error = new Error(`${pathname} ${response.status}: ${data.message || data.error || response.statusText}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function emailsIn(text) {
  const normalized = String(text || "").replace(/\s*(?:\[|\()\s*at\s*(?:\]|\))\s*/gi, "@");
  const found = normalized.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}/gi) || [];
  return [...new Set(found.map((item) => item.toLowerCase()))].filter((email) => {
    const domain = email.split("@")[1] || "";
    if (!/^[a-z0-9.-]+\.[a-z]{2,12}$/.test(domain)) return false;
    if (/\.(css|js|mjs|json|map|svg|png|jpe?g|webp|gif|woff2?|html|php)$/i.test(domain)) return false;
    if (BAD_EMAIL.test(email)) return false;
    if (domain.split(".").some((part) => part.length > 32 || part.includes("--"))) return false;
    return email.length < 80;
  });
}

function parentDomain(host) {
  const parts = String(host || "").replace(/^www\./, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const lastTwo = parts.slice(-2).join(".");
  if (["co.uk", "com.au", "com.mx", "co.nz", "com.br", "co.za", "com.es"].includes(lastTwo)) return parts.slice(-3).join(".");
  return lastTwo;
}

function brandStem(domain) {
  const host = String(domain || "").replace(/^https?:\/\//, "").split("/")[0];
  return loose(parentDomain(host).split(".")[0]);
}

function pickEmail(emails, domain, extraStem = "") {
  const parent = parentDomain(String(domain || "").replace(/^https?:\/\//, "").split("/")[0]);
  const stems = [brandStem(domain), loose(extraStem)].filter((stem) => stem.length >= 4);
  const onBrand = emails.filter((email) => {
    const host = email.split("@")[1] || "";
    const label = loose(host.split(".")[0]);
    if (parent && (host === parent || host.endsWith(`.${parent}`))) return true;
    return stems.some((stem) => loose(host).includes(stem) || stem.includes(label));
  });
  return onBrand.find((email) => /^(hello|hi|support|info|contact|team|press|care|help|founder|partners|sales|customerservice|service)@/i.test(email)) || onBrand[0] || "";
}

const JUNK_HOST = /app\.link|onelink\.me|bit\.ly|amazon\.|facebook\.|instagram\.|linktr\.ee|shop\.app|tiktok\.com|google\.|youtube\.|walmart\.|target\.com|ebay\./i;

function mailHost(domain) {
  const host = parentDomain(domain);
  if (!host || JUNK_HOST.test(host) || JUNK_HOST.test(domain)) return "";
  return host;
}

function domainOf(value) {
  if (!value) return "";
  const raw = /^https?:/i.test(value) ? value : `https://${value}`;
  try {
    const host = new URL(raw).hostname.replace(/^www\./, "").toLowerCase();
    if (!host.includes(".")) return "";
    if (SKIP_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return "";
    return host;
  } catch {
    return "";
  }
}

function loose(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function mentions(text) {
  const found = [];
  const re = /(^|[^A-Za-z0-9._%+-])@([A-Za-z0-9_.]{2,30})\b/g;
  let match;
  while ((match = re.exec(String(text || "")))) {
    const handle = match[2].replace(/\.$/, "");
    if (!NOT_HANDLES.has(handle.toLowerCase())) found.push(handle);
  }
  return found;
}

function handlesFromUrl(value) {
  const matches = String(value || "").match(/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\b/gi) || [];
  return matches
    .map((match) => new URL(match).pathname.split("/").filter(Boolean)[0])
    .filter((handle) => handle && !NOT_HANDLES.has(handle.toLowerCase()));
}

function adLibraryUrl(pageId) {
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=ALL&view_all_page_id=${pageId}&search_type=page&media_type=all`;
}

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function writeCsv(file, headers, rows) {
  const lines = [headers.join(",")];
  for (const row of rows) lines.push(headers.map((header) => csvCell(row[header])).join(","));
  fs.writeFileSync(file, `${lines.join("\n")}\n`);
}

function loadState() {
  if (!fs.existsSync(STATE_PATH)) return { pages: {}, enriched: {}, xDone: false, xRows: [] };
  return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
}

function saveState(state) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state));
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

function field(node, name, depth = 0) {
  if (!node || depth > 6) return "";
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = field(item, name, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof node !== "object") return "";
  if (typeof node[name] === "string" && node[name]) return node[name];
  for (const value of Object.values(node)) {
    if (value && typeof value === "object") {
      const found = field(value, name, depth + 1);
      if (found) return found;
    }
  }
  return "";
}

function socialFromHtml(html, domain, host) {
  const stem = brandStem(domain);
  const skip = new Set(["p", "reel", "reels", "stories", "explore", "accounts", "about", "legal", "developer", "privacy", "share", "popular", "tv", "direct", "home"]);
  const handles = [];
  const re = new RegExp(`(?:^|[^a-z0-9])(?:https?:\\/\\/)?(?:www\\.)?${host}\\.[a-z.]+\\/(?:_u\\/)?([A-Za-z0-9._]{2,30})`, "gi");
  let match;
  while ((match = re.exec(html))) {
    const handle = match[1].replace(/\.$/, "");
    const key = handle.toLowerCase();
    if (skip.has(key) || key.includes("..") || NOT_HANDLES.has(key)) continue;
    handles.push(handle);
  }
  const unique = [...new Set(handles)];
  const aligned = unique.find((handle) => {
    const key = loose(handle);
    return key.length >= 4 && stem.length >= 4 && (key.includes(stem) || stem.includes(key));
  });
  return aligned || "";
}

function requestHtml(url, redirects = 0) {
  return new Promise((resolve) => {
    const finish = (html) => resolve(String(html || "").slice(0, 250000));
    try {
      const target = new URL(url);
      dns.resolve4(target.hostname).then((addresses) => {
        const req = https.request(
          {
            host: addresses[0],
            servername: target.hostname,
            method: "GET",
            path: `${target.pathname}${target.search}` || "/",
            headers: {
              host: target.hostname,
              "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
              accept: "text/html",
            },
            timeout: 12000,
          },
          (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 4) {
              res.resume();
              resolve(requestHtml(new URL(res.headers.location, url).href, redirects + 1));
              return;
            }
            if (res.statusCode >= 400) {
              res.resume();
              finish("");
              return;
            }
            const chunks = [];
            let size = 0;
            res.on("data", (chunk) => {
              if (size > 250000) return;
              chunks.push(chunk);
              size += chunk.length;
            });
            res.on("end", () => finish(Buffer.concat(chunks).toString("utf8")));
          },
        );
        req.on("error", () => finish(""));
        req.on("timeout", () => req.destroy());
        req.end();
      }).catch(() => finish(""));
    } catch {
      finish("");
    }
  });
}

async function readSite(domain) {
  const html = await requestHtml(`https://${domain}`);
  return {
    email: pickEmail(emailsIn(html), domain),
    instagram: socialFromHtml(html, domain, "instagram"),
    twitter: socialFromHtml(html, domain, "(?:twitter|x)"),
  };
}

function pickIg(results, page) {
  const list = results || [];
  const exact = list.find((item) => String(item.page_id) === String(page.id) && item.ig_username);
  if (exact) return exact.ig_username;
  const stem = brandStem(page.domain);
  const name = loose(page.name);
  if (name.length < 4 || stem.length < 4) return "";
  const aligned = list
    .filter((item) => item.ig_username && loose(item.name) === name)
    .filter((item) => {
      const ig = loose(item.ig_username);
      return ig.length >= 4 && (ig.includes(stem) || stem.includes(ig) || ig.includes(name) || name.includes(ig));
    })
    .sort((a, b) => Number(b.ig_verification || 0) - Number(a.ig_verification || 0) || Number(b.ig_followers || 0) - Number(a.ig_followers || 0));
  return aligned[0]?.ig_username || "";
}

function founderHandle(bio, ownIg) {
  const match = String(bio || "").match(/(?:founder|co-?founder|ceo|owner|founded by|created by|our founder)[^@\n]{0,60}@([A-Za-z0-9_.]{2,30})/i);
  if (!match) return "";
  const handle = match[1].replace(/\.$/, "");
  const key = loose(handle);
  if (key === loose(ownIg) || RETAIL.test(key) || NOT_HANDLES.has(key)) return "";
  return handle;
}

function validContact(row) {
  if (!row?.instagram || !row.contact) return false;
  if (row.contact_type === "email") {
    const domain = String(row.website || "").replace(/^https?:\/\//, "").split("/")[0];
    const picked = pickEmail(emailsIn(row.contact), mailHost(domain) || domain, row.instagram || row.creator);
    return picked.toLowerCase() === row.contact.toLowerCase();
  }
  const handle = String(row.founder_or_team || row.contact).replace(/^@/, "");
  const key = loose(handle);
  return handle.length >= 3 && !RETAIL.test(key) && key !== loose(row.instagram);
}

async function linkContact(url) {
  const routes = [
    [/linktr\.ee/i, "/v1/linktree"],
    [/komi\.io/i, "/v1/komi"],
    [/pillar\.io/i, "/v1/pillar"],
    [/linkbio\.co/i, "/v1/linkbio"],
    [/linkme\.bio/i, "/v1/linkme"],
  ];
  const route = routes.find(([pattern]) => pattern.test(url));
  if (!route) return { email: "", handle: "" };
  try {
    const data = await api(route[1], { url });
    const text = JSON.stringify(data);
    const email = emailsIn(text)[0] || "";
    const handle = handlesFromUrl(text)[0] || "";
    return { email, handle };
  } catch {
    return { email: "", handle: "" };
  }
}

async function harvest(state) {
  const jobs = [];
  for (const country of COUNTRIES) {
    for (const [query, vertical] of PRODUCTS) jobs.push({ query, vertical, country });
  }
  let pending = jobs.filter((job) => !state.pages[`q:${job.country}:${job.query}`]);
  console.log(`Búsquedas de Meta pendientes: ${pending.length}. Páginas ya guardadas: ${Object.keys(state.pages).filter((key) => key.startsWith("p:")).length}`);
  while (pending.length && uniqueDomains(state) < 4200) {
    const batch = pending.splice(0, 6);
    await mapPool(batch, 6, async (job) => {
      try {
        const data = await api("/v1/facebook/adLibrary/search/ads", {
          query: job.query,
          country: job.country,
          status: "ACTIVE",
          media_type: "ALL",
          sort_by: "relevancy_monthly_grouped",
          search_type: "keyword_unordered",
          ad_type: "all",
          trim: true,
        });
        for (const ad of data.searchResults || []) {
          const snap = ad.snapshot || {};
          const domain = domainOf(snap.link_url) || domainOf(snap.caption) || domainOf((snap.extra_links || [])[0]);
          const likes = Number(snap.page_like_count || 0);
          if (!ad.page_id || !domain || !ad.page_name || likes < 15 || likes > 2000000) continue;
          if (BLOCK.test(`${ad.page_name} ${snap.body?.text || ""}`)) continue;
          if (DRAMA.test(`${domain} ${ad.page_name}`)) continue;
          const current = state.pages[`p:${ad.page_id}`];
          const email = pickEmail(emailsIn(`${snap.body?.text || ""}\n${snap.link_url || ""}\n${(snap.extra_texts || []).join("\n")}`), domain);
          if (!current || likes > current.likes) {
            state.pages[`p:${ad.page_id}`] = {
              id: ad.page_id,
              name: ad.page_name,
              domain,
              likes,
              vertical: job.vertical,
              email,
            };
          } else if (email && !current.email) current.email = email;
        }
        state.pages[`q:${job.country}:${job.query}`] = true;
        if (data.credits_remaining) state.credits = data.credits_remaining;
      } catch (error) {
        console.warn(`Meta ${job.query} ${job.country}: ${error.message}`);
      }
    });
    saveState(state);
    console.log(`Páginas con tienda: ${countPages(state)}. Créditos: ${state.credits || "?"}`);
  }
}

function countPages(state) {
  return Object.keys(state.pages).filter((key) => key.startsWith("p:")).length;
}

function uniqueDomains(state) {
  const domains = new Set();
  for (const [key, page] of Object.entries(state.pages)) {
    if (key.startsWith("p:") && page.domain && !DRAMA.test(`${page.domain} ${page.name}`)) domains.add(page.domain);
  }
  return domains.size;
}

function pageList(state) {
  const byDomain = new Map();
  for (const [key, page] of Object.entries(state.pages)) {
    if (!key.startsWith("p:") || DRAMA.test(`${page.domain} ${page.name}`)) continue;
    const prev = byDomain.get(page.domain);
    if (!prev || page.likes > prev.likes) byDomain.set(page.domain, page);
  }
  return [...byDomain.values()].sort((a, b) => {
    const score = (page) => {
      const likes = Number(page.likes || 0);
      if (likes >= 500 && likes <= 250000) return 2;
      if (likes > 250000) return 1;
      return 0;
    };
    return score(b) - score(a) || b.likes - a.likes;
  });
}

function needsWork(page, state) {
  const row = state.enriched[page.id];
  if (!row) return true;
  if (validContact(row)) return false;
  if (!row.mailTried) return true;
  return Boolean(row.instagram) && row.mailTried < 2;
}

async function enrichMeta(state) {
  state.siteCache ||= {};
  const ready = () => Object.values(state.enriched).filter((row) => validContact(row));
  let guard = 0;
  while (ready().length < TARGET_META && guard < 400) {
    guard += 1;
    if (state.credits && state.credits < 400) {
      console.warn("Quedan pocos créditos. Me detengo para no vaciar la cuenta.");
      break;
    }
    const queue = pageList(state).filter((page) => needsWork(page, state)).slice(0, 16);
    if (!queue.length) break;
    const before = ready().length;
    await mapPool(queue, 8, async (page) => {
      const previous = state.enriched[page.id] || {};
      const row = {
        creator: page.name,
        instagram: previous.instagram || "",
        instagram_url: previous.instagram ? `https://instagram.com/${previous.instagram}` : "",
        ad_library_url: adLibraryUrl(page.id),
        contact_type: "",
        contact: "",
        public_email: "",
        founder_or_team: "",
        website: `https://${page.domain}`,
        vertical: page.vertical,
        page_likes: page.likes,
        page_id: page.id,
        notes: "",
        passes: (previous.passes || 0) + 1,
        mailTried: (previous.mailTried || 0) + 1,
      };
      try {
        const stem = row.instagram || page.name;
        let email = pickEmail(emailsIn(previous.public_email || page.email || ""), page.domain, stem);
        let person = "";
        if (!state.siteCache[page.domain]) state.siteCache[page.domain] = await readSite(page.domain);
        const site = state.siteCache[page.domain] || {};
        if (!email) email = site.email || "";
        if (!row.instagram && site.instagram) row.instagram = site.instagram;
        if (!row.instagram) {
          const byName = await api("/v1/facebook/adLibrary/search/companies", { query: page.name });
          if (byName.credits_remaining) state.credits = byName.credits_remaining;
          row.instagram = pickIg(byName.searchResults, page);
          if (!row.instagram) {
            const byStem = await api("/v1/facebook/adLibrary/search/companies", { query: brandStem(page.domain) });
            if (byStem.credits_remaining) state.credits = byStem.credits_remaining;
            row.instagram = pickIg(byStem.searchResults, page);
          }
        }
        if (row.instagram) row.instagram_url = `https://instagram.com/${row.instagram}`;
        if (!email && row.instagram) {
          const host = mailHost(page.domain);
          const query = row.mailTried > 1
            ? `"${page.name}" (email OR contact OR support OR hello)`
            : (host ? `"@${host}"` : `"${page.name}" (hello@ OR support@ OR info@ OR contact@)`);
          const data = await api("/v1/google/search", { query, region: "US" });
          if (data.credits_remaining) state.credits = data.credits_remaining;
          const text = (data.results || []).map((item) => `${item.title || ""}\n${item.description || ""}`).join("\n");
          email = pickEmail(emailsIn(text), host || page.domain, row.instagram || page.name);
        }
        if (email) {
          row.public_email = email;
          row.contact = email;
          row.contact_type = "email";
        } else if (person) {
          row.founder_or_team = person;
          row.contact = `@${person}`;
          row.contact_type = "founder_or_team";
        } else if (site.twitter && loose(site.twitter) !== loose(row.instagram)) {
          row.founder_or_team = site.twitter;
          row.contact = `@${site.twitter}`;
          row.contact_type = "twitter";
        }
        row.notes = validContact(row) ? `${page.vertical} · ${page.likes} likes en la página` : "sin Instagram o sin contacto público";
      } catch (error) {
        row.notes = error.message.slice(0, 160);
        if (!row.instagram && previous.instagram) row.instagram = previous.instagram;
      }
      state.enriched[page.id] = row;
    });
    saveState(state);
    const good = ready().sort((a, b) => b.page_likes - a.page_likes);
    writeMeta(good);
    console.log(`Meta con Instagram y contacto: ${good.length}/${TARGET_META} (+${good.length - before}). Créditos: ${state.credits || "?"}`);
  }
  writeMeta(ready().sort((a, b) => b.page_likes - a.page_likes).slice(0, TARGET_META));
}

function writeMeta(rows) {
  writeCsv(META_PATH, [
    "creator", "instagram", "instagram_url", "ad_library_url", "contact_type", "contact",
    "public_email", "founder_or_team", "website", "vertical", "page_likes", "page_id", "notes",
  ], rows.slice(0, TARGET_META));
}

function seedOwners() {
  return SEED_OWNERS.map(([creator, twitter, followers, fit, why, bio, evidence]) => ({
    creator,
    twitter,
    profile_url: `https://x.com/${twitter}`,
    followers,
    fit_score: fit,
    why,
    public_email: "",
    bio,
    evidence,
  }));
}

async function findOwners(state) {
  const owners = seedOwners();
  const seen = new Set(owners.map((row) => row.twitter.toLowerCase()));
  const candidates = new Map();
  for (const query of X_QUERIES) {
    if (owners.length >= TARGET_X) break;
    for (const page of [1, 2, 3, 4]) {
      try {
        const data = await api("/v1/google/search", { query, region: "US", page });
        if (data.credits_remaining) state.credits = data.credits_remaining;
        for (const result of data.results || []) {
          const text = `${result.title || ""}\n${result.description || ""}`;
          if (BLOCK.test(text)) continue;
          if (!/higgsfield|ai ads|ai video|ai ugc|videos con ia|ai creatives|drama ads/i.test(text)) continue;
          for (const handle of handlesFromUrl(result.url)) {
            const key = handle.toLowerCase();
            if (seen.has(key) || REJECT_X.has(key) || NOT_HANDLES.has(key)) continue;
            const current = candidates.get(key) || { handle, text: "" };
            current.text = `${current.text}\n${text}`.trim().slice(0, 700);
            candidates.set(key, current);
          }
        }
        if (!(data.results || []).length) break;
      } catch (error) {
        console.warn(`X ${query} p${page}: ${error.message}`);
        break;
      }
    }
  }
  const queue = [...candidates.values()].slice(0, 350);
  console.log(`Candidatos de X a revisar: ${queue.length}. Créditos: ${state.credits || "?"}`);
  const profiles = await mapPool(queue, 5, async (candidate) => {
    try {
      const data = await api("/v1/twitter/profile", { handle: candidate.handle, cache_max_age: "7d" });
      if (data.credits_remaining) state.credits = data.credits_remaining;
      const legacy = data.legacy || {};
      const handle = legacy.screen_name || candidate.handle;
      const bio = legacy.description || "";
      const key = handle.toLowerCase();
      const buyer = /\b(e-?com|dtc|d2c|shopify|my brand|our brand|brand owner|skincare|supplement|apparel|beauty brand|my store|7-figure|8-figure)\b/i.test(bio);
      const seller = /\b(agency|we help|for brands|saas|y combinator|\byc\b|venture|filmmaker|open[- ]source|ai video tool|ugc platform|newsletter|investor|managing director|building ai)\b/i.test(bio);
      if (!bio || BLOCK.test(bio) || NOT_HANDLES.has(key) || REJECT_X.has(key)) return null;
      if (/higgsfield/i.test(bio) && /\b(founder|ceo|cto|building|co-?founder)\b/i.test(bio)) return null;
      if (!buyer || !OWNER.test(bio)) return null;
      if (seller && !/\b(my brand|our brand|brand owner|e-?com founder|dtc)\b/i.test(bio)) return null;
      if (!/higgsfield|ai ads|ai ugc|ai video|ai creatives|drama ads|videos con ia/i.test(candidate.text)) return null;
      const email = emailsIn(bio)[0] || "";
      let why = "dueño hablando de AI ads para su negocio";
      if (/higgsfield/i.test(candidate.text) && /slow|expensive|waste|disappointed|not worth|lento|caro|broken|cancel|scam/i.test(candidate.text)) why = "se queja de Higgsfield";
      else if (/faster|need|necesito|too slow|tard/i.test(candidate.text)) why = "quiere producir videos o ads con IA más rápido";
      return {
        creator: legacy.name || handle,
        twitter: handle,
        profile_url: `https://x.com/${handle}`,
        followers: legacy.followers_count || "",
        why,
        evidence: candidate.text.replaceAll("\n", " ").slice(0, 240),
        bio: bio.slice(0, 180),
        public_email: email,
        fit_score: /higgsfield/i.test(candidate.text) ? 5 : 4,
      };
    } catch (error) {
      console.warn(`@${candidate.handle}: ${error.message}`);
      return null;
    }
  });
  for (const row of profiles.filter(Boolean)) {
    const key = row.twitter.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    owners.push(row);
  }
  owners.sort((a, b) => Number(b.fit_score) - Number(a.fit_score));
  const kept = owners.slice(0, TARGET_X);
  state.xRows = kept;
  state.xDone = kept.length >= TARGET_X;
  saveState(state);
  writeCsv(X_PATH, ["creator", "twitter", "profile_url", "followers", "fit_score", "why", "public_email", "bio", "evidence"], kept);
  console.log(`Dueños en X: ${kept.length}/${TARGET_X}`);
}

async function main() {
  loadEnv();
  if (!process.env.SCRAPECREATORS_API_KEY) {
    console.error("Falta SCRAPECREATORS_API_KEY");
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const state = loadState();
  state.pages ||= {};
  state.enriched ||= {};
  state.xRows ||= [];
  state.siteCache ||= {};
  await enrichMeta(state);
  const afterFirst = Object.values(state.enriched).filter((row) => validContact(row)).length;
  if (afterFirst < TARGET_META) {
    await harvest(state);
    await enrichMeta(state);
  }
  await findOwners(state);
  const meta = Object.values(state.enriched).filter((row) => validContact(row));
  console.log(`Listo. X: ${state.xRows.length}. Meta con contacto: ${Math.min(meta.length, TARGET_META)}.`);
  console.log(X_PATH);
  console.log(META_PATH);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
