import { NextResponse } from "next/server";
import { markProjectPaid, readWhopEvent } from "@/lib/whop";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const payload = await request.text();
  let event: ReturnType<typeof readWhopEvent>;
  try {
    event = readWhopEvent(payload, request.headers);
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  const data = event.data;
  const metadata = data?.metadata || data?.membership?.metadata || {};
  const userId = String(metadata.user_id || "");
  const plan = String(metadata.plan || "");
  const rawPlan = data as { plan_id?: string; plan?: { id?: string } | string; membership?: { plan_id?: string; plan?: { id?: string } } | null } | undefined;
  const nestedPlan = rawPlan?.plan;
  const whopPlanId = String(rawPlan?.plan_id || (typeof nestedPlan === "string" ? nestedPlan : nestedPlan?.id) || rawPlan?.membership?.plan_id || rawPlan?.membership?.plan?.id || "");
  const replaceId = String(metadata.replace_membership_id || "");
  const membershipId = String(data?.membership_id || data?.membership?.id || (String(data?.id || "").startsWith("mem_") ? data?.id : "") || "");
  const paymentId = String(data?.id || "").startsWith("pay_") ? String(data?.id) : membershipId;
  const membershipEnded =
    event.type === "membership.deactivated" ||
    event.type === "membership.went_invalid" ||
    (Boolean(event.type?.startsWith("membership.")) && (data?.status === "canceled" || data?.status === "expired"));
  if (membershipEnded && userId) {
    const { planById, planByWhop } = await import("@/lib/plans");
    const { isSeatMembership, revokeSeatMembership } = await import("@/lib/team");
    const ended = planById(plan) || (whopPlanId ? planByWhop(whopPlanId) : undefined);
    if (ended?.kind !== "edit") {
      if (ended?.kind === "seat" || (membershipId && (await isSeatMembership(membershipId)))) {
        if (membershipId) await revokeSeatMembership(userId, membershipId);
      } else {
        const { setMembershipStatus } = await import("@/lib/billing");
        await setMembershipStatus(userId, data?.status === "expired" ? "expired" : "canceled", plan || "m40");
      }
    }
  }
  const paid =
    event.type === "payment.succeeded" ||
    event.type === "membership.activated" ||
    event.type === "membership.went_valid" ||
    data?.status === "paid";
  if (paid && userId && plan && paymentId) {
    const { applyWhopPurchase, replaceMembership } = await import("@/lib/billing");
    const { planById, planByWhop } = await import("@/lib/plans");
    const bought = planById(plan) || (whopPlanId ? planByWhop(whopPlanId) : undefined);
    if (bought?.kind === "seat" || bought?.kind === "edit") {
      if (membershipId && (event.type === "payment.succeeded" || event.type === "membership.activated" || event.type === "membership.went_valid")) {
        await applyWhopPurchase(userId, bought.id, paymentId, membershipId);
      }
    } else {
      if (bought?.kind === "monthly" && replaceId) await replaceMembership(userId, plan, paymentId, replaceId);
      await applyWhopPurchase(userId, plan, paymentId, membershipId || undefined);
    }
  }
  const projectId = String(event.data?.metadata?.project_id || "");
  if (paid && projectId) {
    await markProjectPaid(projectId, event.data?.id || "", userId || undefined);
  }
  return NextResponse.json({ received: true });
}
