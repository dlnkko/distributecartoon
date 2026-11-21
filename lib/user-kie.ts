import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { VideoProvider } from "./video-account";

const SEALED = "v1:";

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// The secret lives only in the server environment, never in the database, so a copy
// of the table alone cannot be turned back into anyone's key.
function sealingKey() {
  const raw = (process.env.KIE_KEY_SECRET || "").trim();
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

function seal(userId: string, apiKey: string) {
  const key = sealingKey();
  if (!key) return process.env.NODE_ENV === "development" ? apiKey : null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return SEALED + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function unseal(userId: string, stored: string) {
  if (!stored.startsWith(SEALED)) return stored;
  const key = sealingKey();
  if (!key) return "";
  try {
    const packed = Buffer.from(stored.slice(SEALED.length), "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(packed.subarray(12, 28));
    return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    console.warn("kie key could not be opened", userId);
    return "";
  }
}

export function acceptableKieKey(value: string) {
  const key = value.trim();
  return key.length >= 12 && key.length <= 200 && !/\s/.test(key);
}

export function videoProviderOf(value: string): VideoProvider {
  return value === "revana" ? "revana" : "kie";
}

function packAccount(provider: VideoProvider, apiKey: string) {
  if (provider === "kie") return apiKey;
  return JSON.stringify({ provider, apiKey });
}

function unpackAccount(raw: string): { provider: VideoProvider; apiKey: string } {
  const text = raw.trim();
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as { provider?: string; apiKey?: string };
      const apiKey = String(parsed.apiKey || "").trim();
      if (apiKey) return { provider: videoProviderOf(String(parsed.provider || "")), apiKey };
    } catch {
      // A plain key is a KIE key.
    }
  }
  return { provider: "kie", apiKey: text };
}

async function storedAccount(userId: string) {
  const client = admin();
  if (!client || !userId) return null;
  const { data, error } = await client.from("user_kie_keys").select("api_key").eq("user_id", userId).maybeSingle();
  if (error) {
    console.warn("kie key read failed", error.message);
    return null;
  }
  const stored = String(data?.api_key || "").trim();
  if (!stored) return null;
  const opened = unseal(userId, stored).trim();
  if (!opened) return null;
  if (!stored.startsWith(SEALED) && sealingKey()) await saveKieKey(userId, opened, "kie");
  return unpackAccount(opened);
}

export async function videoAccountForUser(userId: string) {
  return storedAccount(userId);
}

export async function kieKeyForUser(userId: string) {
  const account = await storedAccount(userId);
  return account?.apiKey || "";
}

export async function kieKeyHint(userId: string) {
  const apiKey = await kieKeyForUser(userId);
  return apiKey ? apiKey.slice(-4) : "";
}

export async function saveKieKey(userId: string, apiKey: string, provider: VideoProvider = "kie") {
  const client = admin();
  const key = apiKey.trim();
  if (!client || !userId || !acceptableKieKey(key)) return false;
  const sealed = seal(userId, packAccount(provider, key));
  if (!sealed) {
    console.warn("kie key save refused: KIE_KEY_SECRET is missing");
    return false;
  }
  const { error } = await client.from("user_kie_keys").upsert({
    user_id: userId,
    api_key: sealed,
    updated_at: new Date().toISOString(),
  });
  if (error) console.warn("kie key save failed", error.message);
  return !error;
}

export async function removeKieKey(userId: string) {
  const client = admin();
  if (!client || !userId) return false;
  const { error } = await client.from("user_kie_keys").delete().eq("user_id", userId);
  if (error) console.warn("kie key delete failed", error.message);
  return !error;
}
