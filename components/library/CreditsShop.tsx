"use client";

import { useEffect, useState } from "react";
import { startCheckout } from "@/components/landing/checkout";
import { LANDING_MINUTES, MINUTE_TOPUPS, planById, type Plan } from "@/lib/plans";

type MinutePlan = Plan & { minutes: number };

type Membership = {
  plan: string;
  name: string;
  status: string;
};

const LIVE_PLAN = new Set(["active", "trialing", "past_due", "canceling"]);

function money(price: number) {
  return price.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function liveMonthly(membership: Membership | null) {
  if (!membership || !LIVE_PLAN.has(membership.status)) return null;
  const plan = planById(membership.plan);
  if (!plan || plan.kind !== "monthly") return null;
  return plan;
}

function MinuteOffer({
  label,
  hint,
  plans,
  button,
}: {
  label: string;
  hint: string;
  plans: MinutePlan[];
  button: (plan: MinutePlan) => string;
}) {
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const pick = plans[Math.min(index, Math.max(0, plans.length - 1))] || plans[0];
  if (!pick) return null;

  return (
    <div className="rounded-2xl border border-[var(--line)] p-4">
      <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--muted)]">{label}</p>
      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="display text-3xl text-[var(--cf-ink)]">{pick.minutes} min</p>
        <p className="display text-3xl text-[var(--cf-ink)]">{money(pick.price)}</p>
      </div>
      <input
        type="range"
        className="cf-range mt-4"
        min={0}
        max={plans.length - 1}
        step={1}
        value={Math.min(index, plans.length - 1)}
        aria-label={label}
        aria-valuetext={`${pick.minutes} minutes, ${money(pick.price)}`}
        onChange={(event) => setIndex(Number(event.target.value))}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        {plans.map((plan, planIndex) => {
          const on = planIndex === Math.min(index, plans.length - 1);
          return (
            <button
              key={plan.id}
              type="button"
              aria-pressed={on}
              onClick={() => setIndex(planIndex)}
              className={`rounded-full border px-3 py-1 text-xs tabular-nums ${on ? "border-black/20 bg-black/[0.06] font-semibold text-[var(--cf-ink)]" : "border-black/[0.08] text-[var(--muted)]"}`}
            >
              {plan.minutes}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs">{hint}</p>
      {error ? <p className="mt-2 text-xs text-[var(--danger)]">{error}</p> : null}
      <button
        type="button"
        onClick={() => {
          setError("");
          void startCheckout(pick.id).catch(() => setError("Couldn't open checkout."));
        }}
        className="cf-btn btn-primary mt-4 w-full rounded-xl px-4 py-2.5 text-sm font-semibold"
      >
        {button(pick)}
      </button>
    </div>
  );
}

export function CreditsShop() {
  const [membership, setMembership] = useState<Membership | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void fetch("/api/membership")
      .then(async (response) => {
        const body = (await response.json()) as { membership?: Membership | null };
        if (!response.ok) return null;
        return body.membership || null;
      })
      .then((next) => {
        if (live) setMembership(next);
      })
      .catch(() => {
        if (live) setMembership(null);
      });
    return () => {
      live = false;
    };
  }, []);

  const current = membership ? liveMonthly(membership) : null;
  const upgrades = current ? LANDING_MINUTES.filter((plan) => plan.seconds > current.seconds) : LANDING_MINUTES;
  const currentName = membership?.name || current?.name || "your plan";

  return (
    <div className="space-y-4 text-sm leading-relaxed text-[var(--muted)]">
      <p>
        The membership pays for the Clickframes workflow: the story, the shots, and the direction. It does not sell video seconds.
      </p>
      <p>
        After the plan is active, you add your own KIE API key. Every video runs on that key, so the render is billed on your KIE account and stays cheap.
      </p>
      {membership === undefined ? <p className="text-xs">Loading plans…</p> : null}
      {membership !== undefined && upgrades.length ? (
        <MinuteOffer
          label={current ? "A larger plan" : "Monthly plan"}
          hint={
            current
              ? `You are on ${currentName}. That plan ends when this one starts.`
              : "90 seconds free, once. Then workflow minutes every month."
          }
          plans={upgrades}
          button={(plan) => (current ? `Upgrade to ${plan.minutes} min / month` : `Get ${plan.minutes} min / month`)}
        />
      ) : null}
      {membership !== undefined && current && !upgrades.length ? (
        <p className="text-xs">You are on the largest monthly plan.</p>
      ) : null}
      {current ? (
        <MinuteOffer
          label="One-time minutes"
          hint="Extra workflow minutes, charged once. They do not renew."
          plans={MINUTE_TOPUPS}
          button={(plan) => `Buy ${plan.minutes} minutes`}
        />
      ) : null}
    </div>
  );
}
