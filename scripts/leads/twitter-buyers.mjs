/**
 * Leads de X que comprarían una herramienta para crear AI ads / drama ads / Suno ads.
 * Fundadores, dueños y equipos de marketing. No agencias ni gente mostrando trabajo.
 *
 *   node scripts/leads/twitter-buyers.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DOWNLOADS = path.join(process.env.USERPROFILE || ROOT, "Downloads");
const SOURCE = path.join(DOWNLOADS, "twitter-ecom-ai-semana.csv");
const OUT = path.join(DOWNLOADS, "twitter-leads.csv");

const QUERIES = [
  'site:x.com higgsfield (credits OR expensive OR cheaper OR alternative OR alternatives OR cancel OR waste OR scam OR "too slow")',
  'site:x.com ("ai ads" OR "ai ugc" OR "drama ads" OR "ai drama" OR "suno ads") (credits OR expensive OR cheaper OR alternative OR "looking for")',
  'site:x.com ("my brand" OR "our brand" OR "my store" OR "our store" OR "our ads") ("ai ads" OR "ai ugc" OR "drama ads" OR "suno ads" OR higgsfield)',
  'site:x.com ("we need" OR "we spend" OR "we are spending" OR "burning" OR "too many credits") ("ai ads" OR "ai ugc" OR higgsfield OR "drama ads")',
  'site:x.com (founder OR owner OR ceo OR cmo) ("drama ads" OR "ai drama ads" OR "suno ads") (brand OR ecom OR shopify OR supplement OR skincare)',
  'site:x.com (founder OR "brand owner" OR "my brand") ("ai ugc" OR "ai ads") (need OR using OR spend OR expensive OR alternative)',
  'site:x.com "drama ads" ("my brand" OR "our brand" OR "our product" OR supplement OR skincare OR shopify OR ecom)',
  'site:x.com "suno ads" (brand OR ecom OR shopify OR product OR "my" OR "our")',
  'site:x.com "ai drama" (ads) ("my brand" OR "our ads" OR ecom OR shopify OR supplement OR "we need")',
  'site:x.com higgsfield ("my ads" OR "our ads" OR "ad account" OR credits) (ecom OR brand OR shopify OR dtc)',
  'site:x.com ("switched from" OR "instead of" OR "alternative to") (higgsfield OR "ai ugc" OR "ai ads")',
  'site:x.com ("marketing team" OR "head of growth" OR "head of marketing" OR cmo) ("ai ads" OR "ai ugc" OR "drama ads" OR higgsfield)',
  'site:x.com "for our product" ("ai ads" OR "ai ugc" OR "drama ads" OR higgsfield OR suno)',
  'site:x.com "our creatives" ("ai" OR higgsfield OR seedance) (brand OR ecom OR shopify)',
  'site:x.com ("cannot produce" OR "too slow" OR "need faster" OR "faster way") ("ai ads" OR "ai ugc" OR "drama ads" OR higgsfield)',
  'site:x.com ecom (founder OR owner) ("ai ugc" OR "drama ads" OR "ai ads") (need OR using OR spend OR credits)',
  'site:x.com shopify ("ai ads" OR "drama ads" OR "suno ads") ("my" OR "our" OR founder OR owner)',
  'site:x.com "looking for" (alternative OR cheaper OR tool) (higgsfield OR "ai ugc" OR "drama ads" OR "ai ads")',
];

const TOPIC = /\b(higgsfield|ai ads|ai ugc|drama ads|ai drama|suno ads|suno)\b/i;
const BUYER = /\b(credits|too expensive|so expensive|cheaper|alternative|alternatives|cancel+|waste|scam|spending|we spend|we're spending|burning|our ads|my brand|our brand|my store|our store|our product|my product|we need|looking for|instead of|switched|switching|too slow|need faster|faster way|our creatives|our team|ad account)\b/i;
const SHOWOFF = /\b(i (made|built|created)|here's how|here is how|my workflow|step-by-step|dm for|for my clients|client work|portfolio|join my|my community|comment|prompt:)\b/i;
const OWNER = /\b(founder|co-?founder|ceo|owner|cmo|head of marketing|head of growth|marketing team|brand owner|e-?com|shopify|dtc|d2c|my brand|our brand|i run|we run|our store)\b/i;
const SELLER = /\b(i help|we help|dm for|collabs?|cpp:|for brands|for clients|my clients|ugc creator|creative strategist|agency|freelance|i create|i make ai|portfolio|course|community|newsletter|workflow|showing you|tutorials|apply to work|book a call|we build|i build|building (an |a )?(ai|tool|app)|ai ads for|ugc agent|makeugc|prompt|scaling .{0,16}brands)\b/i;
const SKIP = new Set(["home", "search", "explore", "i", "higgsfield", "higgsfield_ai", "grok", "alexmashrabov"]);

function loadEnv() {
  for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    if (!process.env[key]) process.env[key] = trimmed.slice(eq + 1).trim();
  }
}

function splitCsv(line) {
  const cells = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else current += char;
  }
  cells.push(current);
  return cells;
}

function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").trim().split(/\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = splitCsv(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = splitCsv(line);
    const row = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] || "";
    });
    return row;
  });
}

async function api(pathname, params, attempt = 0) {
  const url = new URL(`https://api.scrapecreators.com${pathname}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, { headers: { "x-api-key": process.env.SCRAPECREATORS_API_KEY } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 429 && attempt < 3) {
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    return api(pathname, params, attempt + 1);
  }
  if (response.status === 404) return { results: [] };
  if (!response.ok) throw new Error(`${pathname} ${response.status}: ${data.message || response.statusText}`);
  return data;
}

function postFromUrl(value) {
  const match = String(value || "").match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/i);
  if (!match) return null;
  if (SKIP.has(match[1].toLowerCase())) return null;
  return { handle: match[1], postUrl: `https://x.com/${match[1]}/status/${match[2]}` };
}

function buyerNearTopic(text) {
  const re = /higgsfield|ai ads|ai ugc|drama ads|ai drama|suno ads|\bsuno\b/ig;
  let match;
  while ((match = re.exec(text))) {
    const slice = text.slice(Math.max(0, match.index - 80), match.index + match[0].length + 80);
    if (BUYER.test(slice)) return true;
  }
  return false;
}

function isLead(bio, text) {
  if (!TOPIC.test(text) || !buyerNearTopic(text)) return false;
  if (SHOWOFF.test(text)) return false;
  if (SELLER.test(bio)) return false;
  if (!OWNER.test(bio)) return false;
  return true;
}

function motive(text) {
  if (/credits|expensive|cheaper|alternative|cancel|waste|scam|too slow|spending|burning/i.test(text)) return "gasta o busca alternativa";
  if (/drama ad|ai drama/i.test(text)) return "necesita o usa drama ads";
  if (/suno/i.test(text)) return "necesita o usa Suno ads";
  if (/we need|looking for|need faster|our ads|my brand|our brand/i.test(text)) return "lo necesita para su marca";
  return "ya lo usa en su negocio";
}

function csvCell(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function writeCsv(rows) {
  const headers = ["nombre", "usuario", "perfil", "post", "seguidores", "motivo", "bio", "texto"];
  const lines = [headers.join(",")];
  for (const row of rows) lines.push(headers.map((header) => csvCell(row[header])).join(","));
  fs.writeFileSync(OUT, `${lines.join("\n")}\n`);
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

function seedFromFile() {
  const rows = [];
  for (const row of readCsv(SOURCE)) {
    if (!row.post || !isLead(row.bio || "", row.texto || "")) continue;
    rows.push({
      nombre: row.nombre,
      usuario: row.usuario,
      perfil: row.perfil,
      post: row.post,
      seguidores: row.seguidores,
      motivo: motive(row.texto || ""),
      bio: row.bio,
      texto: row.texto,
    });
  }
  return rows;
}

async function main() {
  loadEnv();
  const rows = seedFromFile();
  const seen = new Set(rows.map((row) => String(row.usuario).toLowerCase()));
  let credits = "";
  console.log(`Rescatados del archivo anterior: ${rows.length}`);

  for (const query of QUERIES) {
    const found = [];
    for (let page = 1; page <= 6; page += 1) {
      try {
        const data = await api("/v1/google/search", { query, region: "US", date_posted: "last-month", page });
        if (data.credits_remaining) credits = data.credits_remaining;
        const results = data.results || [];
        if (!results.length) break;
        for (const result of results) {
          const post = postFromUrl(result.url);
          if (!post || seen.has(post.handle.toLowerCase())) continue;
          const text = `${result.title || ""} ${result.description || ""}`.replace(/\s+/g, " ");
          if (!TOPIC.test(text) || !BUYER.test(text)) continue;
          seen.add(post.handle.toLowerCase());
          found.push({ ...post, text: text.slice(0, 500) });
        }
      } catch (error) {
        console.warn(`${query} p${page}: ${error.message}`);
        break;
      }
    }
    const profiles = await mapPool(found, 6, async (candidate) => {
      try {
        const data = await api("/v1/twitter/profile", { handle: candidate.handle, cache_max_age: "7d" });
        if (data.credits_remaining) credits = data.credits_remaining;
        const legacy = data.legacy || {};
        const handle = legacy.screen_name || candidate.handle;
        const bio = legacy.description || "";
        if (!isLead(bio, candidate.text)) return null;
        return {
          nombre: legacy.name || handle,
          usuario: handle,
          perfil: `https://x.com/${handle}`,
          post: candidate.postUrl,
          seguidores: legacy.followers_count || "",
          motivo: motive(candidate.text),
          bio: bio.slice(0, 180),
          texto: candidate.text.slice(0, 280),
        };
      } catch (error) {
        console.warn(`@${candidate.handle}: ${error.message}`);
        return null;
      }
    });
    for (const row of profiles) if (row) rows.push(row);
    writeCsv(rows);
    console.log(`Leads: ${rows.length}. Créditos: ${credits || "?"}`);
  }
  rows.sort((a, b) => Number(b.seguidores) - Number(a.seguidores));
  writeCsv(rows);
  console.log(`Listo: ${rows.length}. ${OUT}`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
