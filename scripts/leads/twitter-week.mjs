/**
 * 150 leads nuevos de X, última semana, mundo ecom / AI ads.
 * Guarda el enlace del post en Descargas.
 *
 *   node scripts/leads/twitter-week.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DOWNLOADS = path.join(process.env.USERPROFILE || ROOT, "Downloads");
const OUT = path.join(DOWNLOADS, "twitter-ecom-ai-semana.csv");
const PREVIOUS = path.join(DOWNLOADS, "twitter-owners.csv");
const TARGET = 150;

const QUERIES = [
  'site:x.com "drama ads"',
  'site:x.com "ai drama" (ads OR ugc OR brand OR shopify)',
  'site:x.com "suno ads"',
  'site:x.com "suno" (jingle OR commercial OR voiceover OR "video ad" OR ugc)',
  'site:x.com "yapper ads"',
  'site:x.com "ai video ads"',
  'site:x.com "ai ugc" (ads OR creative OR brand OR product OR shopify)',
  'site:x.com higgsfield (ugc OR creative OR "video ad" OR product OR complaint OR scam)',
  'site:x.com seedance ("product" OR ugc OR commercial OR ad OR shopify)',
  'site:x.com "ad creatives" ("ai" OR higgsfield OR seedance OR ugc)',
  'site:x.com shopify (higgsfield OR "ai ads" OR "ai ugc" OR "drama ads" OR seedance OR suno)',
  'site:x.com ecom (higgsfield OR "ai ads" OR "ai ugc" OR "drama ads" OR "suno ads")',
  'site:x.com dtc (higgsfield OR "ai ads" OR "ai ugc" OR "drama ads" OR seedance)',
  'site:x.com "media buyer" (higgsfield OR "ai ads" OR "ai ugc" OR "drama ads")',
  'site:x.com "my brand" ("ai ads" OR higgsfield OR "ai ugc" OR "drama ads" OR suno)',
  'site:x.com "our brand" ("ai ads" OR higgsfield OR "ai ugc" OR "drama ads")',
  'site:x.com "creative strategist" ("ai ugc" OR "ai ads" OR higgsfield OR "drama ads" OR seedance)',
  'site:x.com roas ("ai ads" OR higgsfield OR "ai ugc" OR seedance OR "drama ads")',
  'site:x.com "ad spend" ("ai ads" OR higgsfield OR "ai ugc" OR seedance)',
  'site:x.com "facebook ads" ("ai ugc" OR higgsfield OR "drama ads" OR "ai ads")',
  'site:x.com "meta ads" ("ai ugc" OR higgsfield OR "drama ads" OR seedance)',
  'site:x.com "tiktok shop" ("ai ugc" OR "ai ads" OR higgsfield OR seedance)',
  'site:x.com supplement ("ai ugc" OR "ai ads" OR higgsfield OR "drama ads")',
  'site:x.com skincare ("ai ugc" OR "ai ads" OR higgsfield OR "drama ads")',
  'site:x.com "ugc ads" (higgsfield OR seedance OR shopify OR ecom OR "ai")',
  'site:x.com "winning ads" ("ai ugc" OR higgsfield OR seedance OR "ai ads")',
  'site:x.com "ad creative" (higgsfield OR "ai ugc" OR seedance OR "drama ads")',
  'site:x.com "suno" (shopify OR ecom OR dtc OR "video ad" OR jingle OR commercial OR ugc)',
  'site:x.com "drama ads" (shopify OR ecom OR dtc OR scaling OR creative OR hook)',
  'site:x.com "ai dramas" (ads OR shopify OR ecom OR ugc OR brand)',
  'site:x.com higgsfield (shopify OR ecom OR dtc OR "ad account" OR ugc OR roas)',
  'site:x.com higgsfield (slow OR scam OR expensive OR cancel OR waste OR awful) (ads OR ecom OR brand OR ugc)',
  'site:x.com seedance (ugc OR ads OR shopify OR ecom OR product OR brand)',
  'site:x.com arcads (shopify OR ecom OR ugc OR ads OR brand)',
  'site:x.com "make ugc" OR makeugc (shopify OR ecom OR ads OR brand)',
  'site:x.com "anuncios con ia" (shopify OR tienda OR marca OR ecom OR producto)',
  'site:x.com "direct response" ("ai ads" OR "ai ugc" OR higgsfield OR "drama ads")',
  'site:x.com "scaling" ("ai ugc" OR "ai ads") (brand OR shopify OR ecom OR dtc)',
  'site:x.com "hooks" ("ai ugc" OR "ai ads" OR higgsfield) (brand OR shopify OR ecom)',
  'site:x.com "product video" (higgsfield OR seedance OR "ai ads" OR "ai ugc")',
  'site:x.com cpg ("ai ads" OR "ai ugc" OR higgsfield OR "drama ads")',
  'site:x.com "7 figure" OR "8 figure" ("ai ads" OR "ai ugc" OR higgsfield OR "drama ads")',
  'site:x.com "creative testing" (higgsfield OR "ai ugc" OR "ai ads" OR seedance)',
  'site:x.com "static ads" (higgsfield OR "ai" OR ugc) (ecom OR shopify OR brand)',
  'site:x.com "voiceover" (suno OR higgsfield) (ad OR ads OR ugc OR commercial)',
];

const TOPIC = /\b(higgsfield|ai ads|ai ad|ai ugc|drama ads|drama ad|ai dramas|suno|seedance|arcads|creatify|makeugc|make ugc|ai video ads|ai creatives|anuncios con ia)\b/i;
const FIT = /\b(e-?commerce|e-?com|shopify|dtc|d2c|media buyer|roas|tiktok shop|dropship|7-figure|8-figure|9-figure|creative strategist|ad account|meta ads|facebook ads|skincare|supplement|cpg|my brand|our brand|my store|our store|ad spend|performance marketing|direct response|brand owner|paid social|paid ads|ad creative|advertorial|creative testing|ugc|product|commercial|campaign|client|hooks)\b/i;
const JUNK = /\b(football|soccer|neymar|manchester united|k-?pop|enhypen|politician|congress|trump endorsed|christmas songs|parody account|satire|ux\/ui design|game music|manga artist)\b/i;
const SKIP_HANDLE = new Set(["home", "search", "explore", "share", "intent", "i", "hashtag", "higgsfield", "higgsfield_ai", "alexmashrabov", "grok", "artificialanlys"]);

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

function previousHandles() {
  const handles = new Set();
  for (const row of readCsv(PREVIOUS)) {
    const handle = String(row.twitter || row.usuario || "").toLowerCase();
    if (handle) handles.add(handle);
  }
  return handles;
}

function keptRows() {
  return readCsv(OUT).filter((row) => {
    const blob = `${row.bio || ""} ${row.texto || ""}`;
    const handle = String(row.usuario || "").toLowerCase();
    return FIT.test(blob) && !JUNK.test(blob) && !/sunoo/i.test(blob) && row.post && !SKIP_HANDLE.has(handle);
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
  const handle = match[1];
  if (SKIP_HANDLE.has(handle.toLowerCase())) return null;
  return { handle, postUrl: `https://x.com/${handle}/status/${match[2]}` };
}

function motive(text) {
  if (/higgsfield/i.test(text) && /slow|scam|expensive|cancel|waste|awful|stolen|sucks|trash|unusable|lento|caro|estafa/i.test(text)) return "se queja de Higgsfield";
  if (/\bsuno\b/i.test(text)) return "habló de Suno ads";
  if (/drama ad|ai drama/i.test(text)) return "habló de AI dramas";
  if (/higgsfield/i.test(text)) return "habló de Higgsfield";
  return "habló de AI ads";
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
  fs.mkdirSync(DOWNLOADS, { recursive: true });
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

async function main() {
  loadEnv();
  const blocked = previousHandles();
  const rows = keptRows().filter((row) => !blocked.has(String(row.usuario).toLowerCase()));
  const seen = new Set([...blocked, ...rows.map((row) => String(row.usuario).toLowerCase())]);
  writeCsv(rows);
  console.log(`Ya válidos: ${rows.length}`);
  let credits = "";

  for (const query of QUERIES) {
    if (rows.length >= TARGET) break;
    const found = [];
    for (let page = 1; page <= 8 && rows.length + found.length < TARGET + 120; page += 1) {
      try {
        const data = await api("/v1/google/search", { query, region: "US", date_posted: "last-month", page });
        if (data.credits_remaining) credits = data.credits_remaining;
        const results = data.results || [];
        if (!results.length) break;
        for (const result of results) {
          const post = postFromUrl(result.url);
          if (!post || seen.has(post.handle.toLowerCase())) continue;
          const text = `${result.title || ""} ${result.description || ""}`.replace(/\s+/g, " ");
          if (JUNK.test(text) || /sunoo/i.test(text) || !TOPIC.test(text)) continue;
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
        const blob = `${bio} ${candidate.text}`;
        if (JUNK.test(blob) || /sunoo/i.test(blob) || !TOPIC.test(candidate.text) || !FIT.test(blob)) return null;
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
    console.log(`Leads: ${rows.length}/${TARGET}. Créditos: ${credits || "?"}`);
  }
  rows.sort((a, b) => Number(b.seguidores) - Number(a.seguidores));
  writeCsv(rows);
  console.log(`Listo: ${rows.length}. ${OUT}`);
  if (rows.length < TARGET) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
