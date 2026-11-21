import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { loadMembership, rememberCreditCheckout } from "@/lib/billing";
import { planById, planWhopId } from "@/lib/plans";
import { APP_ORIGIN } from "@/lib/site";
import { whopClient, whopConfig } from "@/lib/whop";

export const runtime = "nodejs";

const LIVE_PLAN = new Set(["active", "trialing", "past_due", "canceling"]);

export async function GET(request: Request, context: { params: Promise<{ plan: string }> }) {
  const origin = new URL(request.url).origin;
  const { plan: planId } = await context.params;
  const plan = planById(planId);
  if (!plan?.whopPlanId) return NextResponse.redirect(new URL("/#pricing", origin));
  const user = await getAuthUser();
  if (!user) {
    const next = `/checkout/${plan.id}`;
    return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, origin));
  }
  const { companyId } = whopConfig();
  if (!companyId) return NextResponse.redirect(new URL("/#pricing", origin));
  try {
    const metadata: Record<string, string> = { user_id: user.id, plan: plan.id };
    if (plan.kind === "seat" || plan.kind === "edit" || plan.kind === "topup" || plan.kind === "intro") {
      const current = await loadMembership(user.id).catch(() => null);
      if (!current || !LIVE_PLAN.has(current.status)) return NextResponse.redirect(new URL("/#pricing", origin));
    }
    if (plan.kind === "monthly") {
      const current = await loadMembership(user.id).catch(() => null);
      const currentPlan = current && LIVE_PLAN.has(current.status) ? planById(current.plan) : undefined;
      if (current?.id && currentPlan?.kind === "monthly" && plan.seconds > currentPlan.seconds) {
        metadata.replace_membership_id = current.id;
      }
    }
    const session = await whopClient().checkoutConfigurations.create({
      account_id: companyId,
      plan_id: planWhopId(plan),
      metadata,
      redirect_url: `${APP_ORIGIN}/`,
    });
    const url = session.purchase_url;
    if (!url) return NextResponse.redirect(new URL("/#pricing", origin));
    await rememberCreditCheckout(user.id, session.id, plan.id);
    return NextResponse.redirect(url);
  } catch (error) {
    console.error("checkout", plan.id, error instanceof Error ? error.message : error);
    return NextResponse.redirect(new URL("/#pricing", origin));
  }
}
