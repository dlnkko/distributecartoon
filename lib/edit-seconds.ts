import { createClient } from "@supabase/supabase-js";
import { includedEditSeconds } from "@/lib/plans";

const PREVIOUS_INCLUDED_EDIT_SECONDS = 60;
const LIVE_PLAN = new Set(["active", "trialing", "past_due", "canceling", "completed"]);

type Balance = {
  included_seconds: number;
  purchased_seconds: number;
  included_granted: boolean;
  included_allowance: number;
};

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function emptyBalance(): Balance {
  return { included_seconds: 0, purchased_seconds: 0, included_granted: false, included_allowance: 0 };
}

async function liveMembershipPlan(userId: string) {
  const client = admin();
  if (!client || !userId) return "";
  const { data } = await client.from("memberships").select("plan, status").eq("user_id", userId).maybeSingle();
  if (!LIVE_PLAN.has(String(data?.status || ""))) return "";
  return String(data?.plan || "");
}

async function loadBalance(userId: string): Promise<Balance> {
  const client = admin();
  if (!client || !userId) return emptyBalance();
  const { data } = await client
    .from("edit_balances")
    .select("included_seconds, purchased_seconds, included_granted, included_allowance")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return emptyBalance();
  return {
    included_seconds: Math.max(0, Number(data.included_seconds || 0)),
    purchased_seconds: Math.max(0, Number(data.purchased_seconds || 0)),
    included_granted: Boolean(data.included_granted),
    included_allowance: Math.max(0, Number(data.included_allowance || 0)),
  };
}

function resizedIncluded(current: Balance, allowance: number) {
  const previous = current.included_allowance > 0 ? current.included_allowance : current.included_granted ? PREVIOUS_INCLUDED_EDIT_SECONDS : 0;
  return Math.max(0, current.included_seconds + (allowance - previous));
}

async function ensureIncluded(userId: string) {
  const client = admin();
  if (!client || !userId) return;
  const allowance = includedEditSeconds(await liveMembershipPlan(userId));
  if (allowance < 1) return;
  const current = await loadBalance(userId);
  const nextIncluded = resizedIncluded(current, allowance);
  if (current.included_granted && current.included_allowance === allowance && current.included_seconds === nextIncluded) return;
  const now = new Date().toISOString();
  const { data: existing } = await client.from("edit_balances").select("user_id").eq("user_id", userId).maybeSingle();
  if (!existing) {
    await client.from("edit_balances").insert({
      user_id: userId,
      included_seconds: allowance,
      purchased_seconds: 0,
      included_granted: true,
      included_allowance: allowance,
      updated_at: now,
    });
    return;
  }
  await client
    .from("edit_balances")
    .update({
      included_seconds: nextIncluded,
      included_granted: true,
      included_allowance: allowance,
      updated_at: now,
    })
    .eq("user_id", userId);
}

export async function editSecondsView(userId: string) {
  if (!userId) return { remaining: 0, included: 0 };
  const client = admin();
  if (!client) return { remaining: process.env.NODE_ENV === "development" ? 30 : 0, included: 30 };
  await ensureIncluded(userId);
  const row = await loadBalance(userId);
  return { remaining: row.included_seconds + row.purchased_seconds, included: row.included_allowance };
}

export async function spendEditSeconds(userId: string, seconds: number, jobId: string) {
  const client = admin();
  if (!client) {
    if (process.env.NODE_ENV === "development") return { ok: true as const, remaining: 30 };
    return { ok: false as const, error: "Couldn't check edit seconds." };
  }
  if (!userId || !jobId || !Number.isInteger(seconds) || seconds < 1 || seconds > 15) {
    return { ok: false as const, error: "Couldn't price that edit." };
  }
  const { data: already } = await client.from("edit_second_spends").select("job_id").eq("job_id", jobId).maybeSingle();
  if (already) {
    const view = await editSecondsView(userId);
    return { ok: true as const, remaining: view.remaining };
  }
  await ensureIncluded(userId);
  const row = await loadBalance(userId);
  if (row.included_seconds + row.purchased_seconds < seconds) {
    return { ok: false as const, error: "You need more edit seconds." };
  }
  const fromIncluded = Math.min(row.included_seconds, seconds);
  const nextIncluded = row.included_seconds - fromIncluded;
  const nextPurchased = row.purchased_seconds - (seconds - fromIncluded);
  const { error: insertError } = await client.from("edit_second_spends").insert({ job_id: jobId, user_id: userId, seconds });
  if (insertError) {
    if (/duplicate|unique/i.test(insertError.message)) return { ok: true as const, remaining: nextIncluded + nextPurchased };
    console.error("edit seconds", insertError.message);
    return { ok: false as const, error: "Couldn't check edit seconds." };
  }
  const { data: updated, error: updateError } = await client
    .from("edit_balances")
    .update({ included_seconds: nextIncluded, purchased_seconds: nextPurchased, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("included_seconds", row.included_seconds)
    .eq("purchased_seconds", row.purchased_seconds)
    .select("user_id");
  if (updateError || !updated?.length) {
    await client.from("edit_second_spends").delete().eq("job_id", jobId);
    return { ok: false as const, error: "Couldn't check edit seconds." };
  }
  return { ok: true as const, remaining: nextIncluded + nextPurchased };
}

export async function refundEditSeconds(userId: string, jobId: string) {
  const client = admin();
  if (!client || !userId || !jobId) return;
  const { data: spend } = await client.from("edit_second_spends").select("seconds").eq("job_id", jobId).eq("user_id", userId).maybeSingle();
  const seconds = Number(spend?.seconds || 0);
  if (!Number.isInteger(seconds) || seconds < 1) return;
  const { error } = await client.from("edit_second_spends").delete().eq("job_id", jobId).eq("user_id", userId);
  if (error) return;
  const row = await loadBalance(userId);
  await client
    .from("edit_balances")
    .update({ included_seconds: row.included_seconds + seconds, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
}

export async function grantEditSeconds(userId: string, paymentId: string, seconds: number, membershipId?: string) {
  const client = admin();
  if (!client || !userId || !paymentId || !Number.isInteger(seconds) || seconds < 1) return;
  const ids = [...new Set([paymentId, membershipId || ""].filter(Boolean))];
  const { data: byPayment } = await client.from("edit_second_purchases").select("payment_id").in("payment_id", ids).limit(1);
  if (byPayment?.length) return;
  const { data: byMembership } = await client.from("edit_second_purchases").select("payment_id").in("membership_id", ids).limit(1);
  if (byMembership?.length) return;
  const { error } = await client.from("edit_second_purchases").insert({
    payment_id: paymentId,
    membership_id: membershipId || null,
    user_id: userId,
    seconds,
  });
  if (error) {
    if (!/duplicate|unique/i.test(error.message)) console.error("edit seconds purchase", error.message);
    return;
  }
  await ensureIncluded(userId);
  const row = await loadBalance(userId);
  const { data: existing } = await client.from("edit_balances").select("user_id").eq("user_id", userId).maybeSingle();
  if (!existing) {
    await client.from("edit_balances").insert({
      user_id: userId,
      included_seconds: 0,
      purchased_seconds: seconds,
      included_granted: false,
      updated_at: new Date().toISOString(),
    });
    return;
  }
  await client
    .from("edit_balances")
    .update({ purchased_seconds: row.purchased_seconds + seconds, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
}
