"use client";

import { useEffect, useState } from "react";
import type { TeamView } from "@/lib/team";

export function TeamsPanel() {
  const [team, setTeam] = useState<TeamView | null>(null);
  const [owner, setOwner] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch("/api/team");
    const body = (await response.json().catch(() => ({}))) as { team?: TeamView; email?: string; error?: string };
    if (!response.ok) {
      setError(body.error || "Couldn't load the team.");
      return;
    }
    setTeam(body.team || null);
    setOwner(body.email || "");
    setError("");
  }

  useEffect(() => {
    void load();
  }, []);

  async function addPerson() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = (await response.json().catch(() => ({}))) as { team?: TeamView; error?: string };
      if (!response.ok) {
        setError(body.error || "Couldn't add that person.");
        return;
      }
      setTeam(body.team || null);
      setEmail("");
    } finally {
      setBusy(false);
    }
  }

  async function removePerson(address: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/team", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address }),
      });
      const body = (await response.json().catch(() => ({}))) as { team?: TeamView; error?: string };
      if (!response.ok) {
        setError(body.error || "Couldn't remove that person.");
        return;
      }
      setTeam(body.team || null);
    } finally {
      setBusy(false);
    }
  }

  const full = Boolean(team && team.used >= team.seats);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <p className="text-sm leading-6 text-[var(--cf-muted)]">
        You are included. The seats are for the people you add. The 5 and 20 minute plans include 1 seat. The 40 minute plan includes 2. The 60 minute plan includes 3. An extra seat is $9.99 a month, added to your plan.
      </p>
      {team ? (
        <p className="text-sm font-medium">
          {team.used} of {team.seats} {team.seats === 1 ? "seat" : "seats"} in use
        </p>
      ) : (
        <p className="text-sm text-[var(--cf-muted)]">Loading the team…</p>
      )}
      <ul className="flex flex-col gap-2">
        {owner ? (
          <li className="flex min-h-11 items-center justify-between rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] px-3 text-sm">
            <span className="truncate">{owner}</span>
            <span className="text-xs text-[var(--cf-muted)]">You</span>
          </li>
        ) : null}
        {(team?.emails || []).map((address) => (
          <li key={address} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] px-3 text-sm">
            <span className="truncate">{address}</span>
            <button type="button" disabled={busy} onClick={() => void removePerson(address)} className="no-press shrink-0 text-xs text-[var(--cf-muted)] hover:text-[var(--cf-ink)]">
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!full) void addPerson();
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">Email</span>
          <input
            type="email"
            value={email}
            disabled={busy || full}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@email.com"
            className="h-11 w-full rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] px-3 text-sm outline-none focus:border-[#3d5afe] disabled:opacity-50"
          />
        </label>
        <button
          type="submit"
          disabled={busy || full || email.trim().length < 5}
          className="btn-primary inline-flex h-11 items-center justify-center rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-4 text-sm font-medium text-white disabled:opacity-40"
        >
          Add
        </button>
      </form>
      <a href="/checkout/seat" className="btn-primary inline-flex h-11 w-fit items-center justify-center rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-4 text-sm font-medium text-white">
        Add a seat for $9.99 a month
      </a>
      {error ? <p className="text-sm text-[#e11d48]">{error}</p> : null}
    </div>
  );
}
