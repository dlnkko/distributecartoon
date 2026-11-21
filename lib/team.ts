import { createClient } from "@supabase/supabase-js";
import { includedSeats } from "@/lib/plans";

export type TeamView = {
  included: number;
  extra: number;
  seats: number;
  used: number;
  emails: string[];
  plan: string;
};

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function cleanEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function membershipPlan(ownerId: string) {
  const client = admin();
  if (!client) return "";
  const { data } = await client
    .from("memberships")
    .select("plan, status")
    .eq("user_id", ownerId)
    .in("status", ["active", "trialing", "past_due", "canceling", "completed"])
    .maybeSingle();
  return String(data?.plan || "");
}

async function extraSeats(ownerId: string) {
  const client = admin();
  if (!client) return 0;
  const { data } = await client.from("team_seats").select("extra_seats").eq("owner_id", ownerId).maybeSingle();
  const extra = Number(data?.extra_seats || 0);
  return Number.isFinite(extra) && extra > 0 ? extra : 0;
}

async function memberEmails(ownerId: string) {
  const client = admin();
  if (!client) return [];
  const { data } = await client.from("team_members").select("email").eq("owner_id", ownerId).order("created_at", { ascending: true });
  return (data || []).map((row) => String(row.email || "")).filter(Boolean);
}

export async function teamView(ownerId: string): Promise<TeamView> {
  const [plan, extra, emails] = await Promise.all([membershipPlan(ownerId), extraSeats(ownerId), memberEmails(ownerId)]);
  const included = includedSeats(plan);
  const seats = included + extra;
  return { included, extra, seats, used: emails.length, emails, plan };
}

export async function teamOwnerIdsForEmail(email: string) {
  const client = admin();
  const cleaned = cleanEmail(email);
  if (!client || !cleaned) return [];
  const { data } = await client.from("team_members").select("owner_id").eq("email", cleaned);
  return [...new Set((data || []).map((row) => String(row.owner_id || "")).filter(Boolean))];
}

export async function addTeamEmail(ownerId: string, ownerEmail: string, raw: string) {
  const email = cleanEmail(raw);
  if (!isEmail(email)) return { ok: false as const, error: "Enter a valid email." };
  if (email === cleanEmail(ownerEmail)) return { ok: false as const, error: "That email is already the owner." };
  const client = admin();
  if (!client) return { ok: false as const, error: "Couldn't save that seat." };
  const current = await teamView(ownerId);
  if (current.emails.some((item) => item === email)) return { ok: false as const, error: "That person is already on the team." };
  if (current.used >= current.seats) return { ok: false as const, error: "Buy another seat to add this person." };
  const { error } = await client.from("team_members").insert({ owner_id: ownerId, email });
  if (error) {
    console.error("team add", error.message);
    if (/duplicate|unique/i.test(error.message)) return { ok: false as const, error: "That person is already on the team." };
    return { ok: false as const, error: "Couldn't add that person." };
  }
  return { ok: true as const, team: await teamView(ownerId) };
}

export async function removeTeamEmail(ownerId: string, raw: string) {
  const email = cleanEmail(raw);
  const client = admin();
  if (!client || !email) return { ok: false as const, error: "Couldn't remove that person." };
  const { error } = await client.from("team_members").delete().eq("owner_id", ownerId).eq("email", email);
  if (error) return { ok: false as const, error: "Couldn't remove that person." };
  return { ok: true as const, team: await teamView(ownerId) };
}

async function syncExtraSeats(userId: string) {
  const client = admin();
  if (!client || !userId) return;
  const { count, error } = await client
    .from("seat_memberships")
    .select("membership_id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "active");
  if (error) {
    console.error("seat count", error.message);
    return;
  }
  const { error: updateError } = await client.from("team_seats").upsert({
    owner_id: userId,
    extra_seats: count || 0,
    updated_at: new Date().toISOString(),
  });
  if (updateError) console.error("seat grant", updateError.message);
}

export async function grantSeatMembership(userId: string, membershipId: string) {
  const client = admin();
  if (!client || !userId || !membershipId) return;
  const { error } = await client.from("seat_memberships").upsert({
    membership_id: membershipId,
    user_id: userId,
    status: "active",
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.error("seat membership", error.message);
    return;
  }
  await syncExtraSeats(userId);
}

export async function isSeatMembership(membershipId: string) {
  const client = admin();
  if (!client || !membershipId) return false;
  const { data } = await client.from("seat_memberships").select("membership_id").eq("membership_id", membershipId).maybeSingle();
  return Boolean(data?.membership_id);
}

export async function revokeSeatMembership(userId: string, membershipId: string) {
  const client = admin();
  if (!client || !userId || !membershipId) return;
  const { error } = await client
    .from("seat_memberships")
    .update({ status: "canceled", updated_at: new Date().toISOString() })
    .eq("membership_id", membershipId)
    .eq("user_id", userId);
  if (error) {
    console.error("seat revoke", error.message);
    return;
  }
  await syncExtraSeats(userId);
}
