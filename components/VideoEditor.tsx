"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { EDIT_SECOND_PACKS } from "@/lib/plans";
import { pulledCharacterNames, videoEditCreditCost, type VideoEditMode } from "@/lib/video-edit-prompt";

export function VideoEditor({
  duration,
  src,
  characters,
  busy,
  message,
  error,
  projectId,
  videoRef,
  frame,
  onSubmit,
}: {
  duration: number;
  src?: string;
  characters: string[];
  busy: boolean;
  message: string;
  error: string;
  projectId: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  frame: HTMLDivElement | null;
  onSubmit: (input: { mode: VideoEditMode; start: number; end: number; note: string; characters?: string[]; outputSeconds?: number; referenceFragment?: boolean }) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const rangeRef = useRef({ start: 0, end: Math.min(4, duration) });
  const drag = useRef<{ kind: "start" | "end" | "move" | "seek"; originStart: number; originEnd: number; pointer: number; moved: boolean } | null>(null);
  const [mode, setMode] = useState<VideoEditMode>("edit");
  const [note, setNote] = useState("");
  const [pulled, setPulled] = useState<string[]>([]);
  const [sceneSeconds, setSceneSeconds] = useState(8);
  const [loose, setLoose] = useState(false);
  const [range, setRange] = useState(rangeRef.current);
  const [editSeconds, setEditSeconds] = useState<number | null>(null);
  const [plansOpen, setPlansOpen] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const clamped = clampRange(rangeRef.current.start, rangeRef.current.end, duration);
    rangeRef.current = clamped;
    setRange(clamped);
    show(clamped.start);
  }, [duration, src]);

  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return;
    const keepInside = () => {
      const { start, end } = rangeRef.current;
      if (!Number.isFinite(video.currentTime)) return;
      if (video.currentTime < start - 0.02) video.currentTime = start;
      if (video.currentTime >= end - 0.04) {
        if (!video.paused) video.pause();
        if (video.currentTime > end) video.currentTime = Math.max(start, end - 0.05);
      }
      const shown = Math.min(rangeRef.current.end, Math.max(rangeRef.current.start, video.currentTime));
      setPlayhead(shown);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    video.addEventListener("timeupdate", keepInside);
    video.addEventListener("seeked", keepInside);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onPause);
    return () => {
      video.removeEventListener("timeupdate", keepInside);
      video.removeEventListener("seeked", keepInside);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onPause);
    };
  }, [src, videoRef, duration]);

  useEffect(() => {
    setPulled((current) => current.filter((name) => pulledCharacterNames(note, [name]).length > 0));
  }, [note]);

  useEffect(() => {
    if (mode !== "edit" || !projectId) return;
    let cancel = false;
    void fetch(`/api/edit-seconds?projectId=${encodeURIComponent(projectId)}`)
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { remaining?: number };
        if (!cancel && typeof body.remaining === "number") setEditSeconds(body.remaining);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [mode, projectId, busy]);

  if (!Number.isFinite(duration) || duration < 4) return null;

  const span = range.end - range.start;
  const cost = videoEditCreditCost(mode, mode === "add" ? sceneSeconds : span);
  const editCost = Math.max(1, Math.round(span));
  const editShort = mode === "edit" && editSeconds !== null && editSeconds < editCost;
  const left = (range.start / duration) * 100;
  const width = (span / duration) * 100;
  const head = (Math.min(range.end, Math.max(range.start, playhead)) / duration) * 100;
  const fragmentTime = Math.max(0, Math.min(span, playhead - range.start));

  function show(seconds: number) {
    const video = videoRef?.current;
    const { start, end } = rangeRef.current;
    const time = Math.min(end, Math.max(start, seconds));
    setPlayhead(time);
    if (!video) return;
    if (Math.abs(video.currentTime - time) > 0.03) video.currentTime = time;
  }

  function point(clientX: number) {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * duration;
  }

  function update(next: { start: number; end: number }, focus: "start" | "end") {
    const clamped = clampRange(next.start, next.end, duration);
    rangeRef.current = clamped;
    setRange(clamped);
    const video = videoRef.current;
    if (video && !video.paused) video.pause();
    show(focus === "end" ? clamped.end : clamped.start);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>, kind: "start" | "end" | "move" | "place") {
    if (busy) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      trackRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured. The move still tracks on the bar.
    }
    const at = point(event.clientX);
    if (kind === "place") {
      const widthSeconds = range.end - range.start;
      update({ start: at - widthSeconds / 2, end: at + widthSeconds / 2 }, "start");
      drag.current = null;
      return;
    }
    drag.current = { kind: kind === "move" ? "seek" : kind, originStart: range.start, originEnd: range.end, pointer: at, moved: false };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active) return;
    const at = point(event.clientX);
    if (Math.abs(at - active.pointer) > 0.12) active.moved = true;
    if (active.kind === "seek" && active.moved) active.kind = "move";
    if (active.kind === "seek") return;
    if (active.kind === "move") {
      const widthSeconds = active.originEnd - active.originStart;
      const start = active.originStart + (at - active.pointer);
      update({ start, end: start + widthSeconds }, "start");
      return;
    }
    if (active.kind === "start") update({ start: at, end: active.originEnd }, "start");
    else update({ start: active.originStart, end: at }, "end");
  }

  function onPointerUp() {
    const active = drag.current;
    drag.current = null;
    if (!active || active.kind !== "seek" || active.moved) return;
    const at = Math.min(active.originEnd, Math.max(active.originStart, active.pointer));
    show(at);
  }

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    const { start, end } = rangeRef.current;
    if (video.currentTime < start || video.currentTime >= end - 0.12) video.currentTime = start;
    void video.play().catch(() => undefined);
  }

  function insertName(name: string) {
    if (pulled.some((item) => item.toLowerCase() === name.toLowerCase())) return;
    setPulled((current) => [...current, name]);
    const field = noteRef.current;
    const at = field ? field.selectionStart : note.length;
    const before = note.slice(0, at);
    const after = note.slice(at);
    const prefix = before && !/\s$/.test(before) ? " " : "";
    const suffix = after && !/^\s/.test(after) ? " " : "";
    const next = `${before}${prefix}${name}${suffix}${after}`;
    setNote(next);
    requestAnimationFrame(() => {
      const cursor = before.length + prefix.length + name.length;
      field?.focus();
      field?.setSelectionRange(cursor, cursor);
    });
  }

  const preview = frame
    ? createPortal(
        <div className="absolute inset-0 z-10">
          <button type="button" aria-label={playing ? "Pause" : "Play fragment"} className="absolute inset-0" onClick={togglePlay} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between p-3 text-white">
            <span className="grid size-9 place-items-center rounded-full bg-black/65">
              {playing ? <PauseIcon /> : <PlayIcon />}
            </span>
            <span className="rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium">
              {precise(fragmentTime)} / {precise(span)}
            </span>
          </div>
        </div>,
        frame,
      )
    : null;

  return (
    <div className="mt-4">
      {preview}
      <p className="mb-2 text-[11px] font-medium text-[var(--cf-muted)]">The preview plays only this fragment. Select 4 to 10 seconds.</p>
      <div
        ref={trackRef}
        className="relative h-14 touch-none"
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div className="absolute inset-x-0 top-2 h-10 rounded-xl bg-black/10" onPointerDown={(event) => onPointerDown(event, "place")} />
        <div className="pointer-events-none absolute top-2 h-10 rounded-l-xl bg-black/35" style={{ left: 0, width: `${left}%` }} />
        <div className="pointer-events-none absolute top-2 h-10 rounded-r-xl bg-black/35" style={{ left: `${left + width}%`, width: `${Math.max(0, 100 - left - width)}%` }} />
        <div
          className="absolute top-2 h-10 rounded-md bg-[linear-gradient(90deg,#3d5afe,#5b6cff)] shadow-[inset_0_0_0_2px_rgba(255,255,255,0.85)]"
          style={{ left: `${left}%`, width: `${width}%` }}
          onPointerDown={(event) => onPointerDown(event, "move")}
        />
        <div className="pointer-events-none absolute top-1 h-12 w-0.5 -translate-x-1/2 bg-white shadow" style={{ left: `${head}%` }} />
        <button
          type="button"
          aria-label="Selection start"
          className="absolute top-2 h-10 w-3 -translate-x-1/2 rounded-md bg-white shadow"
          style={{ left: `${left}%` }}
          onPointerDown={(event) => onPointerDown(event, "start")}
        />
        <button
          type="button"
          aria-label="Selection end"
          className="absolute top-2 h-10 w-3 -translate-x-1/2 rounded-md bg-white shadow"
          style={{ left: `${left + width}%` }}
          onPointerDown={(event) => onPointerDown(event, "end")}
        />
      </div>
      <p className="text-xs text-[var(--cf-muted)]">
        {clock(range.start)} to {clock(range.end)}, {span.toFixed(1)}s
      </p>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setMode("edit")}
          className={`rounded-full px-4 py-2 text-sm font-medium ${mode === "edit" ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white" : "border border-black/10 bg-black/[0.04] text-[var(--cf-ink)]"}`}
        >
          Edit
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setMode("add")}
          className={`rounded-full px-4 py-2 text-sm font-medium ${mode === "add" ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white" : "border border-black/10 bg-black/[0.04] text-[var(--cf-ink)]"}`}
        >
          Add Scene
        </button>
      </div>

      {mode === "add" ? (
        <div className="mt-3">
          <p className="text-sm text-[var(--muted)]">
            {loose
              ? "This scene is generated on its own, in another place. It still uses the characters you pull in."
              : "A new scene is added starting from the fragment you selected."}
          </p>
          <button
            type="button"
            disabled={busy}
            aria-pressed={loose}
            onClick={() => setLoose((on) => !on)}
            className={`mt-2 rounded-full px-4 py-2 text-sm font-medium ${loose ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white" : "border border-black/10 bg-black/[0.04] text-[var(--cf-ink)]"}`}
          >
            No reference fragment
          </button>
          <label className="mt-3 flex items-center gap-3 text-sm">
            <span>Duration</span>
            <input
              type="number"
              min={4}
              max={30}
              step={1}
              disabled={busy}
              value={sceneSeconds}
              onChange={(event) => {
                const next = Math.round(Number(event.target.value));
                if (!Number.isFinite(next)) return;
                setSceneSeconds(Math.min(30, Math.max(4, next)));
              }}
              className="h-11 w-20 rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus:border-[#3d5afe]"
            />
            <span className="text-[var(--cf-muted)]">4 to 30 seconds</span>
          </label>
        </div>
      ) : null}

      {mode === "add" && characters.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {characters.map((name) => {
            const on = pulled.some((item) => item.toLowerCase() === name.toLowerCase());
            return (
              <button
                key={name}
                type="button"
                draggable={!busy}
                disabled={busy}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", name);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => insertName(name)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${on ? "border-[#3d5afe] bg-[#3d5afe]/10 text-[#3d5afe]" : "border-black/10 bg-white text-[var(--cf-ink)]"}`}
              >
                {name}
              </button>
            );
          })}
        </div>
      ) : null}

      <textarea
        ref={noteRef}
        value={note}
        disabled={busy}
        rows={2}
        placeholder={mode === "edit" ? "What should change in this moment" : "What happens in the new scene"}
        onChange={(event) => setNote(event.target.value)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const name = event.dataTransfer.getData("text/plain").trim();
          if (name) insertName(name);
        }}
        className="mt-3 w-full resize-none rounded-2xl border border-black/10 bg-white px-3 py-2 text-sm outline-none focus:border-[#3d5afe]"
      />

      <button
        type="button"
        disabled={busy || note.trim().length < 2 || editShort}
        onClick={() =>
          onSubmit({
            mode,
            start: range.start,
            end: range.end,
            note: note.trim(),
            characters: mode === "add" ? pulled : [],
            outputSeconds: mode === "add" ? sceneSeconds : undefined,
            referenceFragment: mode === "add" ? !loose : true,
          })
        }
        className="mt-3 w-full rounded-xl bg-[#111] px-5 py-2.5 text-sm font-medium text-white disabled:opacity-40 sm:w-auto"
      >
        {busy ? "Generating..." : mode === "edit" ? `Edit this moment - ${editCost} credits` : `Add this scene - ${cost.toLocaleString("en-US")} credits`}
      </button>
      {mode === "edit" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-[var(--cf-ink)]">
            {editSeconds === null ? "Free edit credits" : `${editSeconds} free credits left`}
          </p>
          <button
            type="button"
            onClick={() => setPlansOpen(true)}
            className="inline-flex h-9 items-center rounded-full border border-black/10 bg-white px-3 text-xs font-medium text-[var(--cf-ink)]"
          >
            Buy more edit credits
          </button>
        </div>
      ) : null}
      {mode === "edit" && plansOpen
        ? createPortal(
            <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" onClick={() => setPlansOpen(false)}>
              <div
                role="dialog"
                aria-label="Buy edit credits"
                className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold">Buy edit credits</h3>
                  <button type="button" onClick={() => setPlansOpen(false)} className="text-sm text-[var(--cf-muted)]">
                    Close
                  </button>
                </div>
                <div className="mt-4 flex flex-col gap-2">
                  {EDIT_SECOND_PACKS.map((pack) => (
                    <a
                      key={pack.id}
                      href={`/checkout/${pack.id}`}
                      className="flex items-center justify-between rounded-xl border border-black/10 px-4 py-3 text-sm font-medium hover:border-[#111]"
                    >
                      <span>{`${pack.seconds} credits`}</span>
                      <span>{`$${pack.price.toFixed(2)}`}</span>
                    </a>
                  ))}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {editShort ? <p className="mt-2 text-sm text-[var(--danger)]">You need more edit credits.</p> : null}
      {message && !busy ? <p className="mt-2 text-sm text-[var(--muted)]">{message}</p> : null}
      {error ? <p className="mt-2 text-sm text-[var(--danger)]">{error}</p> : null}
    </div>
  );
}

function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
      <path d="M4 2.5v9l8-4.5-8-4.5Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
      <path d="M3.5 2.5h2.2v9H3.5v-9Zm4.8 0h2.2v9H8.3v-9Z" />
    </svg>
  );
}

function clampRange(start: number, end: number, duration: number) {
  const maxSpan = Math.min(10, duration);
  const minSpan = Math.min(4, maxSpan);
  let span = end - start;
  if (!Number.isFinite(span)) span = Math.min(4, maxSpan);
  span = Math.min(maxSpan, Math.max(minSpan, span));
  let nextStart = Number.isFinite(start) ? start : 0;
  if (nextStart < 0) nextStart = 0;
  if (nextStart + span > duration) nextStart = Math.max(0, duration - span);
  return { start: nextStart, end: nextStart + span };
}

function precise(seconds: number) {
  const total = Math.max(0, seconds);
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

function clock(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
