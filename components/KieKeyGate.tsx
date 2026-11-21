"use client";

import { useEffect, useRef, useState } from "react";

type VideoApi = "kie" | "revana";
type KeyState = { saved?: boolean; hint?: string; member?: boolean; provider?: VideoApi };

function apiName(provider?: VideoApi) {
  return provider === "revana" ? "Revana" : "KIE";
}

const KEY_PROMISE = [
  "Encrypted before it is stored. The database only holds a sealed copy.",
  "Never sent back to your browser or shown again. Only the last four characters appear.",
  "Used only to render your own films. Remove it from your account any time.",
];

function notifyKeyChange() {
  window.dispatchEvent(new Event("cf-kie-key"));
}

async function loadKey() {
  const response = await fetch("/api/kie-key");
  if (!response.ok) return {};
  return (await response.json()) as KeyState;
}

async function sendKey(apiKey: string, provider: VideoApi) {
  const response = await fetch("/api/kie-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey, provider }),
  });
  const body = (await response.json().catch(() => ({}))) as KeyState & { error?: string };
  if (!response.ok) throw new Error(body.error || "Couldn't save that key.");
  notifyKeyChange();
  return body;
}

async function deleteKey() {
  const response = await fetch("/api/kie-key", { method: "DELETE" });
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(body.error || "Couldn't remove the key.");
  notifyKeyChange();
}

function KeyPromise() {
  return (
    <ul className="mt-4 space-y-2 rounded-2xl border border-black/[0.08] bg-[var(--cf-surface-2)] p-4 text-xs leading-relaxed text-[var(--muted)]">
      {KEY_PROMISE.map((line) => (
        <li key={line} className="flex gap-2">
          <span aria-hidden="true" className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#3d5afe]" />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

function ProviderPicker({ value, onChange }: { value: VideoApi; onChange: (value: VideoApi) => void }) {
  const options: Array<{ id: VideoApi; label: string }> = [
    { id: "kie", label: "KIE" },
    { id: "revana", label: "Revana" },
  ];
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Video API">
      {options.map((option) => {
        const on = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(option.id)}
            className={`rounded-xl border px-3 py-2 text-sm font-semibold ${on ? "border-[#3d5afe] bg-[#3d5afe] text-white" : "border-black/[0.08] bg-white text-[var(--cf-ink)]"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function KeyInput({ value, onChange, placeholder = "Paste the key from kie.ai" }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <input
      type="password"
      autoComplete="off"
      spellCheck={false}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="mt-2 w-full rounded-xl border border-black/[0.08] bg-white px-3 py-2 text-sm"
      placeholder={placeholder}
      required
    />
  );
}

export function KieKeyGate() {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<VideoApi>("kie");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void loadKey()
      .then((body) => {
        if (live && body?.member && !body.saved) setOpen(true);
      })
      .catch(() => undefined);
    function refresh(event: Event) {
      if (event.type !== "cf-kie-key") return;
      void loadKey()
        .then((body) => {
          if (!live) return;
          if (body?.saved) setOpen(false);
          else if (body?.member) setOpen(true);
        })
        .catch(() => undefined);
    }
    window.addEventListener("cf-kie-key", refresh);
    return () => {
      live = false;
      window.removeEventListener("cf-kie-key", refresh);
    };
  }, []);

  if (!open) return null;

  async function save() {
    setBusy(true);
    setError("");
    try {
      await sendKey(apiKey, provider);
      setApiKey("");
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save that key.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio-dark fixed inset-0 z-[80] grid place-items-center bg-black/70 p-4">
      <form
        className="w-full max-w-md rounded-3xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-6 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">Your plan is active</p>
        <h2 className="display mt-2 text-2xl">Add your video API key</h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
          The membership pays for the Clickframes workflow. Video runs on your KIE or Revana account, so each render is billed there and stays cheap.
        </p>
        <KeyPromise />
        <div className="mt-5">
          <ProviderPicker value={provider} onChange={setProvider} />
        </div>
        <label className="mt-4 block text-sm">
          {apiName(provider)} API key
          <KeyInput value={apiKey} onChange={setApiKey} placeholder={provider === "revana" ? "Paste your Revana key" : "Paste your KIE key"} />
        </label>
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
        <button type="submit" disabled={busy || apiKey.trim().length < 12} className="cf-btn btn-primary mt-5 w-full rounded-xl py-2.5 text-sm font-semibold">
          {busy ? "Saving…" : "Save key"}
        </button>
      </form>
    </div>
  );
}

export function KieKeyCard() {
  const [state, setState] = useState<KeyState | null>(null);
  const [editing, setEditing] = useState(false);
  const [provider, setProvider] = useState<VideoApi>("kie");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void loadKey()
      .then((body) => {
        if (live) setState(body);
      })
      .catch(() => live && setState({}));
    function refresh() {
      void loadKey()
        .then((body) => {
          if (live) setState(body);
        })
        .catch(() => undefined);
    }
    window.addEventListener("cf-kie-key", refresh);
    return () => {
      live = false;
      window.removeEventListener("cf-kie-key", refresh);
    };
  }, []);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body = await sendKey(apiKey, provider);
      setState((current) => ({ ...current, saved: true, hint: body.hint, provider }));
      setApiKey("");
      setEditing(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save that key.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteKey();
      setState((current) => ({ ...current, saved: false, hint: "" }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't remove the key.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl bg-[var(--bg)] px-4 py-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <span className="block text-[11px] uppercase tracking-[0.16em] text-[var(--muted)]">Video billing</span>
          <span className="display mt-1 block text-xl">Your video API</span>
        </div>
        <span className="text-right text-xs tabular-nums text-[var(--muted)]">
          {state === null ? "Checking…" : state.saved ? `${apiName(state.provider)}, ends in ${state.hint}` : "Not added"}
        </span>
      </div>
      <KeyPromise />
      {editing ? (
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <ProviderPicker value={provider} onChange={setProvider} />
          <KeyInput value={apiKey} onChange={setApiKey} placeholder={provider === "revana" ? "Paste your Revana key" : "Paste your KIE key"} />
          <div className="mt-3 flex items-center gap-3">
            <button type="submit" disabled={busy || apiKey.trim().length < 12} className="cf-btn btn-primary rounded-xl px-4 py-2 text-sm font-semibold">
              {busy ? "Saving…" : "Save key"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="text-sm text-[var(--muted)] hover:text-[var(--cf-ink)]">
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            disabled={busy || state === null}
            onClick={() => {
              setProvider(state?.provider || "kie");
              setEditing(true);
            }}
            className="rounded-xl border border-[var(--line)] px-4 py-2 text-sm"
          >
            {state?.saved ? "Replace key" : "Add key"}
          </button>
          {state?.saved ? (
            <button type="button" disabled={busy} onClick={() => void remove()} className="text-sm text-[var(--muted)] hover:text-red-600">
              {busy ? "Removing…" : "Remove key"}
            </button>
          ) : null}
        </div>
      )}
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}

export function SidebarApiKeys({ compact = false }: { compact?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<KeyState | null>(null);
  const [provider, setProvider] = useState<VideoApi>("kie");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    function refresh() {
      void loadKey()
        .then((body) => {
          if (live) setState(body);
        })
        .catch(() => {
          if (live) setState({});
        });
    }
    refresh();
    window.addEventListener("cf-kie-key", refresh);
    return () => {
      live = false;
      window.removeEventListener("cf-kie-key", refresh);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      const target = event.target as Node;
      if (root.current && !root.current.contains(target)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const body = await sendKey(apiKey, provider);
      setState((current) => ({ ...current, saved: true, hint: body.hint, provider }));
      setApiKey("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't save that key.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteKey();
      setState((current) => ({ ...current, saved: false, hint: "" }));
      setApiKey("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't remove the key.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={root} className="relative mb-2" data-api-keys>
      <button
        type="button"
        aria-expanded={open}
        aria-label="API Keys"
        onClick={() => setOpen((value) => !value)}
        className={`no-press flex items-center rounded-xl text-sm font-medium text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)] ${open ? "bg-black/[0.04] text-[var(--cf-ink)]" : ""} ${compact ? "mx-auto size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}
      >
        <KeyGlyph className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
        {compact ? null : "API Keys"}
      </button>
      {open ? (
        <div className={compact ? "absolute bottom-0 left-[calc(100%+8px)] z-50 w-72 rounded-2xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-3 shadow-xl" : "mt-1 rounded-2xl border border-[var(--cf-line)] bg-black/[0.03] p-3"}>
          {compact ? <p className="text-[11px] uppercase tracking-[0.16em] text-[var(--cf-muted)]">API Keys</p> : null}
          {state === null ? <p className={`${compact ? "mt-2" : ""} text-xs text-[var(--cf-muted)]`}>Checking…</p> : state.saved ? (
            <div className="mt-2">
              <p className="text-sm font-semibold text-[var(--cf-ink)]">{apiName(state.provider)}</p>
              <p className="font-mono text-sm tracking-wider text-[var(--cf-ink)]">•••• {state.hint}</p>
              <button type="button" disabled={busy} onClick={() => void remove()} className="mt-3 text-sm text-[var(--cf-muted)] hover:text-red-600">
                {busy ? "Removing…" : "Delete key"}
              </button>
            </div>
          ) : (
            <form
              className="mt-2"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <ProviderPicker value={provider} onChange={setProvider} />
              <KeyInput value={apiKey} onChange={setApiKey} placeholder={provider === "revana" ? "Paste your Revana key" : "Paste your KIE key"} />
              <button type="submit" disabled={busy || apiKey.trim().length < 12} className="cf-btn btn-primary mt-3 w-full rounded-xl py-2 text-sm font-semibold">
                {busy ? "Saving…" : "Save key"}
              </button>
            </form>
          )}
          {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function KeyGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="6" cy="8" r="2.4" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8.2 8H14M11.5 8v2.2M13.2 8v1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
