import { createClient as createAdmin } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

const MAX_CREDITS = 20000;

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createAdmin(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function spendCredits(
  amount: number,
  projectId: string,
): Promise<{ ok: true; credits: number } | { ok: false; error: string }> {
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_CREDITS || !projectId) {
    return { ok: false, error: "Couldn't price that video." };
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims) {
    if (process.env.NODE_ENV === "development") return { ok: true, credits: -1 };
    return { ok: false, error: "Sign in first." };
  }
  if (process.env.NODE_ENV === "development") {
    const userId = String(claims.claims.sub || "");
    const client = admin();
    if (client && userId) {
      await client.from("generation_charges").insert({ user_id: userId, project_id: projectId, credits: amount });
    }
    return { ok: true, credits: -1 };
  }
  const { data, error } = await supabase.rpc("authorize_member_generation", {
    amount,
    project_id: projectId,
  });
  if (error) {
    if (/kie api key required/i.test(error.message)) {
      return { ok: false, error: "Add your KIE API key. Video runs on your KIE account." };
    }
    if (/free trial used up/i.test(error.message)) {
      return { ok: false, error: "Your 90 free seconds are used. A membership adds minutes every month." };
    }
    if (/membership required/i.test(error.message)) {
      return { ok: false, error: "Subscribe before generating. The membership pays for the workflow." };
    }
    const short = /not enough credits/i.test(error.message);
    return { ok: false, error: short ? `You need ${amount} credits to generate this video.` : "Couldn't start that video." };
  }
  return { ok: true, credits: Number(data) };
}
