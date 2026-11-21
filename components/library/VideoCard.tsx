"use client";

import { useEffect, useRef, useState } from "react";
import { downloadHref } from "@/components/library/download";
import type { LibraryGenerating, LibraryVideo, LibraryView } from "@/components/library/types";

function timeAgo(iso: string) {
  const delta = Date.now() - new Date(iso || 0).getTime();
  const mins = Math.max(1, Number.isFinite(delta) ? Math.round(delta / 60000) : 1);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function durationLabel(duration: number, parts: number, index: number) {
  return parts > 1 ? `Part ${index} · ${duration}s` : `${duration}s`;
}

export function VideoCard({
  item,
  view,
  resolveSrc,
  downloadName,
  onPlay,
  onEdit,
  onDelete,
}: {
  item: LibraryVideo;
  view: LibraryView;
  resolveSrc: (path?: string) => string;
  downloadName: string;
  onPlay: () => void;
  onEdit: () => void;
  onDelete?: () => Promise<void> | void;
}) {
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const src = resolveSrc(item.src);
  const poster = item.poster ? resolveSrc(item.poster) : "";
  const title = item.title || "Untitled video";
  const list = view === "list";
  const still = Boolean(poster && !posterFailed);

  useEffect(() => {
    if (!menu) return;
    function onPointer(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenu(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenu(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  async function confirmRemove() {
    if (!onDelete || removing) return;
    setRemoving(true);
    try {
      await onDelete();
      setConfirmDelete(false);
      setMenu(false);
    } catch {
      // The library shows the error.
    } finally {
      setRemoving(false);
    }
  }

  return (
    <article className={`cf-card group relative rounded-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] shadow-[0_12px_30px_-18px_rgba(12,12,12,0.22),0_1px_2px_rgba(12,12,12,0.04)] ${list ? "flex overflow-hidden" : ""}`}>
      <button
        type="button"
        onClick={onPlay}
        className={`no-press relative block min-h-11 w-full text-left ${list ? "w-[42%] max-w-[220px] shrink-0" : ""}`}
        aria-label={`${item.badge === "Folder" ? "Open" : "Play"} ${title}`}
      >
        <div className="relative aspect-video overflow-hidden bg-[#101014]">
          {still ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={poster} alt="" loading="lazy" decoding="async" onError={() => setPosterFailed(true)} className="cf-media h-full w-full object-cover" />
          ) : (
            <span className="cf-media block h-full w-full bg-[radial-gradient(circle_at_30%_20%,rgba(61,90,254,0.35),transparent_46%),#16171c]" />
          )}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/80 to-transparent" />
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/70 px-2 py-1 text-[11px] tabular-nums text-white">
            {durationLabel(item.duration, item.parts, item.index)}
          </span>
          <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-100 transition duration-200 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100">
            <span className="grid h-12 w-12 place-items-center rounded-full border border-white/20 bg-black/55 text-white">
              <svg viewBox="0 0 24 24" className="ml-0.5 h-4 w-4" aria-hidden="true">
                <path fill="currentColor" d="M8 5.8v12.4l11-6.2L8 5.8Z" />
              </svg>
            </span>
          </span>
          {list ? null : (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 p-3">
              <span className="block truncate text-base font-medium text-white">{title}</span>
              <span className="mt-1 flex items-center gap-2 text-[11px] text-white/70">
                <span>{timeAgo(item.createdAt)}</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/80">{item.badge || "Ready"}</span>
              </span>
            </span>
          )}
        </div>
      </button>

      <div ref={menuRef} className={`absolute left-2 top-2 z-20 flex items-center gap-1 ${confirmDelete ? "opacity-100" : "opacity-100 sm:opacity-0 sm:transition sm:duration-200 sm:group-hover:opacity-100"}`}>
        <button type="button" onClick={onEdit} className="no-press hidden h-11 items-center rounded-xl border border-white/10 bg-black/70 px-3 text-xs text-white sm:inline-flex" aria-label={`${item.badge === "Folder" ? "Open" : "Edit"} ${title}`}>
          {item.badge === "Folder" ? "Open" : "Edit"}
        </button>
        {onDelete ? (
          <button type="button" onClick={() => { setConfirmDelete(true); setMenu(true); }} className="no-press hidden h-11 items-center rounded-xl border border-white/10 bg-black/70 px-3 text-xs text-white sm:inline-flex" aria-label={`Delete ${title}`}>
            Delete
          </button>
        ) : null}
        <a href={downloadHref(src, downloadName)} download={downloadName} className="no-press hidden h-11 items-center rounded-xl border border-white/10 bg-black/70 px-3 text-xs text-white sm:inline-flex" aria-label={`Download ${title}`}>
          Download
        </a>
        <button
          type="button"
          aria-label={`More actions for ${title}`}
          aria-expanded={menu}
          onClick={() => setMenu((open) => !open)}
          className="no-press grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-black/70 text-white"
        >
          ...
        </button>
        {menu ? (
          <div role="menu" className="absolute left-0 top-12 w-52 overflow-hidden rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface-2)] py-1 shadow-2xl">
            {confirmDelete ? (
              <div className="px-3 py-2">
                <p className="text-sm">Delete this folder?</p>
                <div className="mt-2 flex items-center gap-2">
                  <button type="button" onClick={() => { setConfirmDelete(false); setMenu(false); }} className="no-press h-9 rounded-lg px-2 text-xs">
                    Keep
                  </button>
                  <button type="button" disabled={removing} onClick={() => void confirmRemove()} className="h-9 rounded-lg bg-[#e11d48] px-3 text-xs font-semibold text-white disabled:opacity-40">
                    {removing ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button type="button" role="menuitem" onClick={onEdit} className="no-press block min-h-11 w-full px-3 text-left text-sm hover:bg-black/[0.04]">
                  {item.badge === "Folder" ? "Open" : "Edit"}
                </button>
                <a role="menuitem" href={downloadHref(src, downloadName)} download={downloadName} className="block min-h-11 px-3 py-3 text-sm hover:bg-black/[0.04]">
                  Download
                </a>
                {onDelete ? (
                  <button type="button" role="menuitem" onClick={() => setConfirmDelete(true)} className="no-press block min-h-11 w-full px-3 text-left text-sm text-[#e11d48] hover:bg-black/[0.04]">
                    Delete folder
                  </button>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      {list ? (
        <div className="flex min-w-0 flex-1 flex-col justify-center px-4 py-3">
          <p className="truncate text-base font-medium">{title}</p>
          <p className="mt-1 text-xs text-[var(--cf-muted)]">{timeAgo(item.createdAt)}</p>
          <p className="mt-2 w-fit rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] text-[#3f434b]">{item.badge || "Ready"}</p>
        </div>
      ) : null}
    </article>
  );
}

export function ProcessingCard({ item, view }: { item: LibraryGenerating; view: LibraryView }) {
  const list = view === "list";
  return (
    <article className={`cf-card overflow-hidden rounded-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] ${list ? "flex" : ""}`}>
      <div className={`relative aspect-video overflow-hidden bg-[#eef1ff] ${list ? "w-[42%] max-w-[220px] shrink-0" : ""}`}>
        <div className="absolute inset-0 animate-pulse bg-[radial-gradient(circle_at_30%_20%,rgba(61,90,254,0.22),transparent_45%),linear-gradient(160deg,#eef1ff,#f6f7f9)]" />
        <div className="skeleton-scan pointer-events-none absolute inset-y-0 left-0 w-2/3" />
        <div className="absolute inset-0 grid place-items-center">
          <p className="status-breathe text-sm font-medium text-[var(--cf-ink)]">
            <span className="status-dots">{item.label || "Processing"}</span>
          </p>
        </div>
        <span className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-1 text-[11px] tabular-nums text-white">{item.duration}s</span>
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-white/90 to-transparent p-3">
          <span className="block truncate text-base font-medium text-[var(--cf-ink)]">{item.title}</span>
          <span className="mt-1 inline-flex rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] text-[var(--cf-ink)]">{item.label || "Processing"}</span>
        </span>
      </div>
      {list ? (
        <div className="flex min-w-0 flex-1 flex-col justify-center px-4">
          <p className="truncate text-base font-medium">{item.title}</p>
          <p className="mt-1 text-xs text-[var(--cf-muted)]">{item.label || "Processing"}</p>
        </div>
      ) : null}
    </article>
  );
}

export function CreateCard({ onCreate, view, locked = false, notice = "" }: { onCreate: () => void; view: LibraryView; locked?: boolean; notice?: string }) {
  return (
    <button
      type="button"
      onClick={onCreate}
      disabled={locked}
      className={`no-press cf-card flex min-h-11 items-center justify-center gap-3 rounded-[20px] border border-dashed border-black/10 bg-transparent px-4 text-left text-[var(--cf-ink)] hover:border-[#3d5afe]/70 hover:bg-black/[0.04] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-black/10 disabled:hover:bg-transparent ${view === "list" ? "min-h-24" : "aspect-video"}`}
    >
      <span className="cf-plus grid h-11 w-11 place-items-center rounded-xl bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] text-white shadow-[0_8px_20px_rgba(61,90,254,0.3)]">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </span>
      <span>
        <span className="block text-base font-medium">Create new</span>
        <span className="mt-0.5 block text-xs text-[var(--cf-muted)]">{locked && notice ? notice : "Start a short film"}</span>
      </span>
    </button>
  );
}
