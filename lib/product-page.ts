import { getSecrets } from "./config";

const BLOCKED_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.|0\.0\.0\.0|\[::1\])|(\.local)$/i;

export function productPageUrl(raw: string) {
  const text = raw.trim();
  if (!text) return "";
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  if (url.username || url.password) return "";
  if (BLOCKED_HOST.test(url.hostname)) return "";
  return url.toString();
}

export function condenseProductPage(text: string, limit = 4500) {
  const clean = text
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return clean.slice(0, limit);
}

export async function scrapeProductPage(url: string, limit = 4500) {
  const key = getSecrets().firecrawlApiKey;
  if (!key) throw new Error("FIRECRAWL_API_KEY is missing.");
  const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      url,
      formats: ["markdown"],
      onlyMainContent: true,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const json = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    error?: string;
    message?: string;
    data?: { markdown?: string; metadata?: { title?: string; description?: string } };
  };
  if (!response.ok || json.success === false) {
    throw new Error(json.error || json.message || "Couldn't read that product page.");
  }
  const title = String(json.data?.metadata?.title || "").trim();
  const description = String(json.data?.metadata?.description || "").trim();
  const markdown = String(json.data?.markdown || "").trim();
  const page = condenseProductPage([title, description, markdown].filter(Boolean).join("\n\n"), limit);
  if (!page) throw new Error("That page had no readable text.");
  return page;
}

export async function fillProductUse(url: string) {
  const page = await scrapeProductPage(url, 8000);
  const key = getSecrets().geminiApiKey;
  if (!key) throw new Error("GEMINI_API_KEY is missing.");
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=" + encodeURIComponent(key),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(40_000),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: [
                  "Read this product page and answer from what it actually says.",
                  "Return JSON only: {\"how\":\"...\",\"when\":\"...\"}.",
                  "how: one or two sentences on how a person physically uses the product. Name the body, the hand, or the surface.",
                  "when: one sentence on the real moments someone would use it.",
                  "No slogan, no price, no shipping, and no claim the page does not make.",
                  "",
                  page,
                ].join("\n"),
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.2, maxOutputTokens: 2048, responseMimeType: "application/json" },
      }),
    },
  );
  const json = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  if (!response.ok) throw new Error(json.error?.message || "Couldn't read that product page.");
  const text = (json.candidates || [])
    .flatMap((candidate) => candidate.content?.parts || [])
    .map((part) => part.text || "")
    .join("\n")
    .trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let parsed: { how?: unknown; when?: unknown } = {};
  try {
    parsed = JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text) as { how?: unknown; when?: unknown };
  } catch {
    parsed = {};
  }
  const how = String(parsed.how || "").replace(/\s+/g, " ").trim().slice(0, 500);
  const when = String(parsed.when || "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (!how || !when) throw new Error("Couldn't tell how this product is used from that page.");
  return { useNotes: how, whenNotes: when };
}
