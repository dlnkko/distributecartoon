"use client";

import { useEffect, useMemo, useState } from "react";
import { Brand } from "@/components/Brand";
import { SidebarApiKeys } from "@/components/KieKeyGate";
import { CreditsPill, CreditsWidget } from "@/components/library/CreditsWidget";
import { FilterChips } from "@/components/library/FilterChips";
import { MobileNav } from "@/components/library/MobileNav";
import type { LibraryDraft, LibraryFilter, LibraryGenerating, LibraryProfile, LibrarySort, LibraryVideo, LibraryView, LibraryZone } from "@/components/library/types";
import { VideoGrid } from "@/components/library/VideoGrid";
import { ProductsPanel } from "@/components/library/ProductsPanel";
import { ClonePanel } from "@/components/library/ClonePanel";
import { StoriesPanel } from "@/components/library/StoriesPanel";
import { TeamsPanel } from "@/components/library/TeamsPanel";
import type { Project } from "@/lib/types";

function matchesDuration(duration: number, filter: LibraryFilter) {
  if (filter === "60") return duration >= 50 && duration < 90;
  if (filter === "120") return duration >= 90;
  return true;
}

export function LibraryShell({
  zone,
  videos,
  drafts,
  generating,
  credits,
  profile,
  error,
  onZone,
  onPlay,
  onEdit,
  onDeleteFolder,
  folder = null,
  onFolderBack,
  onOpenDraft,
  onCreate,
  onCreateSong,
  onOpenStory,
  createLocked = false,
  createNotice = "",
  onAccount,
  onMembership,
  onCredits,
  onLogout,
  resolveSrc,
  downloadName,
}: {
  zone: LibraryZone;
  videos: LibraryVideo[];
  drafts: LibraryDraft[];
  generating: LibraryGenerating[];
  credits: number;
  profile?: LibraryProfile | null;
  error?: string;
  onZone: (zone: LibraryZone) => void;
  onPlay: (item: LibraryVideo) => void;
  onEdit: (item: LibraryVideo) => void;
  onDeleteFolder?: (projectId: string) => Promise<void> | void;
  folder?: { title: string; projectId?: string; videos: LibraryVideo[]; generating: LibraryGenerating[]; error?: string } | null;
  onFolderBack?: () => void;
  onOpenDraft: (projectId: string) => void;
  onCreate: () => void;
  onCreateSong: () => void;
  onOpenStory: (project: Project) => void;
  createLocked?: boolean;
  createNotice?: string;
  onAccount: () => void;
  onMembership: () => void;
  onCredits: () => void;
  onLogout: () => void;
  resolveSrc: (path?: string) => string;
  downloadName: (item: LibraryVideo) => string;
}) {
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useState<LibrarySort>("newest");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [view, setView] = useState<LibraryView>("grid");
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirmFolder, setConfirmFolder] = useState(false);
  const [removingFolder, setRemovingFolder] = useState(false);
  useEffect(() => {
    setConfirmFolder(false);
    setRemovingFolder(false);
  }, [folder?.projectId]);
  const [creditsOpen, setCreditsOpen] = useState(false);

  const inFolder = Boolean(folder) && zone === "videos";
  const boardVideos = inFolder && folder ? folder.videos : videos;
  const boardGenerating = inFolder && folder ? folder.generating : generating;
  const needle = query.trim().toLowerCase();
  const shownDrafts = useMemo(() => {
    const next = drafts.filter((item) => !needle || item.title.toLowerCase().includes(needle));
    next.sort((a, b) => {
      const left = new Date(a.updatedAt || 0).getTime();
      const right = new Date(b.updatedAt || 0).getTime();
      return sort === "oldest" ? left - right : right - left;
    });
    return next;
  }, [drafts, needle, sort]);
  const finished = useMemo(() => {
    const next = boardVideos.filter((item) => {
      if (needle && !(item.title || "untitled video").toLowerCase().includes(needle)) return false;
      if (filter === "processing") return false;
      return matchesDuration(item.duration, filter);
    });
    next.sort((a, b) => {
      if (sort === "longest") return b.duration - a.duration;
      const left = new Date(a.createdAt || 0).getTime();
      const right = new Date(b.createdAt || 0).getTime();
      return sort === "oldest" ? left - right : right - left;
    });
    return next;
  }, [boardVideos, needle, filter, sort]);

  const pending = useMemo(
    () =>
      boardGenerating.filter((item) => {
        if (needle && !item.title.toLowerCase().includes(needle)) return false;
        if (filter !== "all" && filter !== "processing" && !matchesDuration(item.duration, filter)) return false;
        return true;
      }),
    [boardGenerating, needle, filter],
  );

  const total = boardVideos.length + boardGenerating.length;
  const shown = finished.length + pending.length;
  const empty = zone === "drafts" ? drafts.length === 0 : zone === "products" || zone === "stories" || zone === "clone" || zone === "teams" ? false : total === 0;
  const summary =
    zone === "teams"
      ? "Invite people by email. They can open this account and work on its videos."
      : zone === "clone"
      ? "Upload a video. The trouble stays, and its cause becomes the pain point. The remedy becomes your product."
      : zone === "stories"
      ? "A drama from a product. You pick the look after."
      : zone === "products"
      ? "Save a product once. Use it in any video."
      : zone === "drafts"
      ? drafts.length
        ? `${drafts.length} unfinished ${drafts.length === 1 ? "video" : "videos"}`
        : "Unfinished videos land here."
      : inFolder
        ? "The original stays here. Edits and new scenes are the clips you generate."
        : empty
          ? "Finished videos will appear here."
          : boardGenerating.length
            ? `${boardGenerating.length} processing, ${boardVideos.length} ready`
            : `${boardVideos.length} finished ${boardVideos.length === 1 ? "video" : "videos"}`;

  useEffect(() => {
    if (!menu) return;
    function close(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (!target.closest("[data-account-menu]")) setMenu(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <aside className={`relative z-40 hidden shrink-0 flex-col border-r border-[var(--cf-line)] bg-[rgba(255,255,255,0.86)] backdrop-blur-xl lg:flex ${narrow ? "w-[72px]" : "w-[248px]"}`}>
        <div className={`flex items-center pb-3 pt-4 ${narrow ? "flex-col gap-2 px-2" : "justify-between gap-2 px-3"}`}>
          <Brand word={!narrow} tone="accent" compact={narrow} />
          <button type="button" onClick={() => setNarrow((value) => !value)} className={`no-press grid shrink-0 place-items-center rounded-lg text-[var(--cf-muted)] hover:bg-black/[0.04] ${narrow ? "h-7 w-7" : "h-11 w-11 rounded-xl"}`} aria-label={narrow ? "Expand sidebar" : "Collapse sidebar"}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d={narrow ? "M6 3.5 10.5 8 6 12.5" : "M10 3.5 5.5 8 10 12.5"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div className={`flex flex-col gap-2 ${narrow ? "items-center px-2" : "px-3"}`}>
          <button type="button" onClick={onCreate} disabled={createLocked} aria-label="Create a video" className={`btn-primary cf-create flex items-center rounded-xl bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] text-sm font-semibold text-white shadow-[0_10px_28px_rgba(61,90,254,0.32)] disabled:cursor-not-allowed disabled:opacity-40 ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <span className="cf-plus">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className={narrow ? "h-3.5 w-3.5" : ""}>
                <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </span>
            {narrow ? null : "Create a video"}
          </button>
          <button type="button" onClick={onCreateSong} disabled={createLocked} aria-label="Create a suno video" className={`no-press flex items-center rounded-xl border border-black/[0.08] bg-black/[0.04] text-sm font-medium text-[var(--cf-ink)] hover:bg-black/[0.06] disabled:cursor-not-allowed disabled:opacity-40 ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <SongIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Create a suno video"}
          </button>
          {createLocked && createNotice ? (
            <p className={`rounded-xl border border-[#3d5afe]/40 bg-[#3d5afe]/10 text-xs text-[#2a3fcf] ${narrow ? "px-1 py-2 text-center leading-tight" : "px-3 py-2"}`}>{createNotice}</p>
          ) : null}
        </div>
        <nav className={`mt-4 flex flex-1 flex-col gap-1 border-t border-[var(--cf-line)] pt-3 ${narrow ? "items-center px-2" : "px-3"}`} aria-label="Studio">
          <button type="button" aria-label="Your videos" aria-current={zone === "videos" ? "page" : undefined} onClick={() => onZone("videos")} className={`no-press flex items-center rounded-xl text-sm font-medium ${zone === "videos" ? "bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]" : "text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"} ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <FilmIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Your videos"}
          </button>
          <button type="button" aria-label="Products" aria-current={zone === "products" ? "page" : undefined} onClick={() => onZone("products")} className={`no-press flex items-center rounded-xl text-sm font-medium ${zone === "products" ? "bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]" : "text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"} ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <ProductIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Products"}
          </button>
          <button type="button" aria-label="Stories" aria-current={zone === "stories" ? "page" : undefined} onClick={() => onZone("stories")} className={`no-press flex items-center rounded-xl text-sm font-medium ${zone === "stories" ? "bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]" : "text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"} ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <StoryIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Stories"}
          </button>
          <button type="button" aria-label="Clone" aria-current={zone === "clone" ? "page" : undefined} onClick={() => onZone("clone")} className={`no-press flex items-center rounded-xl text-sm font-medium ${zone === "clone" ? "bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]" : "text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"} ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <CloneIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Clone"}
          </button>
          <button type="button" aria-label="Drafts" aria-current={zone === "drafts" ? "page" : undefined} onClick={() => onZone("drafts")} className={`no-press flex items-center rounded-xl text-sm font-medium ${zone === "drafts" ? "bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]" : "text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"} ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <DraftIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Drafts"}
          </button>
          <button type="button" aria-label="Teams" aria-current={zone === "teams" ? "page" : undefined} onClick={() => onZone("teams")} className={`no-press flex items-center rounded-xl text-sm font-medium ${zone === "teams" ? "bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]" : "text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"} ${narrow ? "size-9 justify-center" : "min-h-11 w-full gap-3 px-3"}`}>
            <TeamIcon className={narrow ? "h-3.5 w-3.5" : "h-4 w-4"} />
            {narrow ? null : "Teams"}
          </button>
        </nav>
        <div className={narrow ? "px-2 pb-2" : "px-3 pb-2"}>
          <SidebarApiKeys compact={narrow} />
          <CreditsWidget credits={credits} compact={narrow} onBuy={onCredits} />
        </div>
        <div className={`relative ${narrow ? "p-2" : "p-3"}`} data-account-menu>
          <button type="button" onClick={() => setMenu((open) => !open)} className={`no-press flex items-center rounded-xl text-left hover:bg-black/[0.04] ${narrow ? "mx-auto size-9 justify-center" : "min-h-11 w-full gap-3 px-2"}`} aria-expanded={menu} aria-haspopup="menu" aria-label="Account menu">
            <Avatar profile={profile} compact={narrow} />
            {narrow ? null : (
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{profile?.displayName || "Your account"}</span>
                <span className="block truncate text-[11px] text-[var(--cf-muted)]">{profile?.email || "Account"}</span>
              </span>
            )}
          </button>
          {menu ? (
            <div role="menu" className={`absolute z-50 w-56 overflow-hidden rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface-2)] py-1 shadow-[0_24px_60px_rgba(12,12,12,0.14)] ${narrow ? "bottom-0 left-[calc(100%+10px)]" : "right-3 bottom-16 left-3 w-auto"}`}>
              <div className="border-b border-[var(--cf-line)] px-3 py-2.5">
                <p className="truncate text-sm font-medium">{profile?.displayName || "Your account"}</p>
                <p className="truncate text-[11px] text-[var(--cf-muted)]">{profile?.email || "Account"}</p>
              </div>
              <button type="button" role="menuitem" onClick={onAccount} className="no-press block min-h-10 w-full whitespace-nowrap px-3 text-left text-sm hover:bg-black/[0.04]">
                Account
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onMembership();
                }}
                className="no-press block min-h-10 w-full whitespace-nowrap px-3 text-left text-sm hover:bg-black/[0.04]"
              >
                Membership
              </button>
              <a href="/privacy" role="menuitem" className="no-press block min-h-10 w-full whitespace-nowrap px-3 py-2 text-left text-sm hover:bg-black/[0.04]">
                Privacy
              </a>
              <a href="/terms" role="menuitem" className="no-press block min-h-10 w-full whitespace-nowrap px-3 py-2 text-left text-sm hover:bg-black/[0.04]">
                Terms
              </a>
              <button type="button" role="menuitem" onClick={onLogout} className="no-press block min-h-10 w-full whitespace-nowrap px-3 text-left text-sm hover:bg-black/[0.04]">
                Sign out
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-[var(--cf-line)] bg-[#f7f8fa] px-4 py-4 sm:px-6 lg:px-8">
          <div className="pointer-events-none absolute -top-16 left-10 h-40 w-80 rounded-full bg-[radial-gradient(circle,rgba(61,90,254,0.22),transparent_68%)] blur-3xl" />
          <div className="relative flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {inFolder ? (
                    <button type="button" onClick={onFolderBack} className="mb-2 inline-flex min-h-11 items-center text-sm font-medium text-[var(--cf-muted)]">
                      Your videos
                    </button>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="display min-w-0 text-[1.65rem] leading-none font-semibold tracking-[-0.045em] sm:text-5xl">{inFolder ? folder?.title || "Project" : zone === "drafts" ? "Drafts" : zone === "products" ? "Products" : zone === "stories" ? "Stories" : zone === "clone" ? "Clone" : zone === "teams" ? "Teams" : "Your videos"}</h2>
                    {inFolder && onDeleteFolder && folder?.projectId ? (
                      confirmFolder ? (
                        <span className="inline-flex items-center gap-2 rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] px-2 py-1">
                          <span className="px-1 text-xs text-[var(--cf-muted)]">Delete this folder?</span>
                          <button type="button" onClick={() => setConfirmFolder(false)} className="no-press h-9 rounded-lg px-2 text-xs">
                            Keep
                          </button>
                          <button
                            type="button"
                            disabled={removingFolder}
                            onClick={() => {
                              const projectId = folder.projectId;
                              if (!projectId || removingFolder) return;
                              setRemovingFolder(true);
                              void Promise.resolve(onDeleteFolder(projectId))
                                .then(() => setConfirmFolder(false))
                                .catch(() => undefined)
                                .finally(() => setRemovingFolder(false));
                            }}
                            className="h-9 rounded-lg bg-[#e11d48] px-3 text-xs font-semibold text-white disabled:opacity-40"
                          >
                            {removingFolder ? "Deleting..." : "Delete"}
                          </button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setConfirmFolder(true)} className="no-press inline-flex h-11 items-center rounded-xl border border-[#e11d48]/30 px-3 text-sm font-medium text-[#e11d48]">
                          Delete folder
                        </button>
                      )
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 lg:hidden">
              {zone === "videos" || zone === "drafts" ? (
                <button type="button" className="no-press grid h-11 w-11 place-items-center rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)]" aria-label={searchOpen ? "Close search" : "Search videos"} aria-expanded={searchOpen} onClick={() => setSearchOpen((open) => !open)}>
                  <SearchIcon />
                </button>
              ) : null}
                  <CreditsPill credits={credits} onClick={() => setCreditsOpen(true)} />
                </div>
              </div>
              <p className="mt-2 max-w-xl text-sm leading-5 text-[var(--cf-muted)]">{summary}</p>
            </div>
          </div>

          <div className={`relative mt-4 flex flex-wrap items-center gap-2 ${zone === "products" || zone === "stories" || zone === "clone" || zone === "teams" ? "hidden" : ""}`}>
            <label className={`relative min-w-0 flex-1 ${searchOpen ? "flex" : "hidden lg:block"}`}>
              <span className="sr-only">Search videos</span>
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--cf-muted)]">
                <SearchIcon />
              </span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={zone === "drafts" ? "Search drafts" : "Search videos"}
                className="h-11 w-full rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] pr-3 pl-10 text-sm outline-none placeholder:text-[var(--cf-muted)]"
              />
            </label>
            <label className="sr-only" htmlFor="video-sort">Sort videos</label>
            <select
              id="video-sort"
              value={zone === "drafts" && sort === "longest" ? "newest" : sort}
              onChange={(event) => setSort(event.target.value as LibrarySort)}
              className="h-11 rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] px-3 text-sm"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              {zone === "videos" ? <option value="longest">Longest</option> : null}
            </select>
            {zone === "videos" ? <div className="flex h-11 rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-1">
              <button type="button" aria-label="Grid view" aria-pressed={view === "grid"} onClick={() => setView("grid")} className={`no-press grid h-9 w-11 place-items-center rounded-lg ${view === "grid" ? "bg-black/[0.06] text-[var(--cf-ink)]" : "text-[var(--cf-muted)]"}`}>
                <GridIcon />
              </button>
              <button type="button" aria-label="List view" aria-pressed={view === "list"} onClick={() => setView("list")} className={`no-press grid h-9 w-11 place-items-center rounded-lg ${view === "list" ? "bg-black/[0.06] text-[var(--cf-ink)]" : "text-[var(--cf-muted)]"}`}>
                <ListIcon />
              </button>
            </div> : null}
          </div>
          {zone === "videos" ? (
            <div className="relative mt-3">
              <FilterChips value={filter} onChange={setFilter} />
            </div>
          ) : null}
        </header>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-10">
          {error ? <p className="mb-4 text-sm text-[#e11d48]">{error}</p> : null}
          {inFolder && folder?.error ? <p className="mb-4 text-sm text-[#e11d48]">{folder.error}</p> : null}
          {createLocked && createNotice ? (
            <p className="mb-4 rounded-xl border border-[#3d5afe]/40 bg-[#3d5afe]/10 px-3 py-2 text-sm text-[#2a3fcf] lg:hidden">{createNotice}</p>
          ) : null}
          {zone === "products" ? (
            <ProductsPanel />
          ) : zone === "stories" ? (
            <StoriesPanel onOpen={onOpenStory} onProducts={() => onZone("products")} />
          ) : zone === "clone" ? (
            <ClonePanel onOpen={onOpenStory} onProducts={() => onZone("products")} />
          ) : zone === "teams" ? (
            <TeamsPanel />
          ) : zone === "drafts" ? (
            shownDrafts.length === 0 ? (
              <div className="mx-auto mt-10 flex max-w-lg flex-col items-center rounded-[20px] border border-[var(--cf-line)] bg-[radial-gradient(circle_at_50%_0%,rgba(61,90,254,0.22),transparent_55%),var(--cf-surface)] px-6 py-16 text-center shadow-[0_1px_2px_rgba(12,12,12,0.04)]">
                <p className="display text-3xl">{drafts.length ? "No drafts match" : "No drafts yet"}</p>
                <p className="mt-2 max-w-sm text-sm text-[var(--cf-muted)]">
                  {drafts.length
                    ? "Try another search."
                    : "Leave a script or song video before Generate and it shows up here."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {shownDrafts.map((item) => (
                  <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-2.5 shadow-[0_1px_2px_rgba(12,12,12,0.04)]">
                    <p className="truncate text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--cf-muted)]">
                      {item.kind} · {item.step}
                    </p>
                    <h3 className="mt-1 truncate text-sm font-semibold">{item.title || "Untitled video"}</h3>
                    <p className="mt-0.5 text-[11px] text-[var(--cf-muted)]">{timeAgo(item.updatedAt)}</p>
                    <button
                      type="button"
                      onClick={() => onOpenDraft(item.id)}
                      className="btn-primary mt-2 inline-flex h-8 items-center justify-center rounded-lg bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] px-2 text-xs font-semibold text-white"
                    >
                      Continue
                    </button>
                  </article>
                ))}
              </div>
            )
          ) : inFolder ? (
            <FolderBoard videos={finished} generating={pending} view={view} resolveSrc={resolveSrc} downloadName={downloadName} onPlay={onPlay} onEdit={onEdit} />
          ) : empty ? (
            <div className="mx-auto mt-10 flex max-w-lg flex-col items-center rounded-[20px] border border-[var(--cf-line)] bg-[radial-gradient(circle_at_50%_0%,rgba(61,90,254,0.22),transparent_55%),var(--cf-surface)] px-6 py-16 text-center shadow-[0_1px_2px_rgba(12,12,12,0.04)]">
              <p className="display text-3xl">No videos yet</p>
              <p className="mt-2 max-w-sm text-sm text-[var(--cf-muted)]">When a video finishes, it will show up on this board.</p>
              <button type="button" onClick={onCreate} disabled={createLocked} className="btn-primary mt-7 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">
                Create a video
              </button>
              {createLocked && createNotice ? <p className="mt-3 text-sm text-[#2a3fcf]">{createNotice}</p> : null}
            </div>
          ) : shown === 0 ? (
            <p className="py-16 text-center text-sm text-[var(--cf-muted)]">No videos match that filter.</p>
          ) : (
            <VideoGrid
              videos={finished}
              generating={pending}
              view={view}
              resolveSrc={resolveSrc}
              downloadName={downloadName}
              onPlay={onPlay}
              onEdit={onEdit}
              onDelete={onDeleteFolder ? (item) => onDeleteFolder(item.projectId) : undefined}
              onCreate={onCreate}
              createLocked={createLocked}
              createNotice={createNotice}
              showCreate={!inFolder}
            />
          )}
        </div>
      </div>

      <MobileNav zone={zone} onVideos={() => onZone("videos")} onDrafts={() => onZone("drafts")} onProducts={() => onZone("products")} onStories={() => onZone("stories")} onClone={() => onZone("clone")} onTeams={() => onZone("teams")} onCreate={onCreate} onSong={onCreateSong} onAccount={onAccount} createLocked={createLocked} />

      {creditsOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" className="no-press absolute inset-0 bg-black/60" aria-label="Close credits" onClick={() => setCreditsOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] p-4 shadow-2xl" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-medium">Credits</p>
              <button type="button" onClick={() => setCreditsOpen(false)} className="no-press min-h-11 px-3 text-sm text-[var(--cf-muted)]">
                Close
              </button>
            </div>
            <CreditsWidget credits={credits} onBuy={() => { setCreditsOpen(false); onCredits(); }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Avatar({ profile, compact = false }: { profile?: LibraryProfile | null; compact?: boolean }) {
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-black/[0.06] ${compact ? "h-7 w-7 text-xs" : "h-9 w-9 text-sm"}`}>
      {profile?.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={profile.avatarUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        (profile?.displayName || "A").slice(0, 1).toUpperCase()
      )}
    </span>
  );
}

function FolderBoard({
  videos,
  generating,
  view,
  resolveSrc,
  downloadName,
  onPlay,
  onEdit,
}: {
  videos: LibraryVideo[];
  generating: LibraryGenerating[];
  view: LibraryView;
  resolveSrc: (path?: string) => string;
  downloadName: (item: LibraryVideo) => string;
  onPlay: (item: LibraryVideo) => void;
  onEdit: (item: LibraryVideo) => void;
}) {
  const original = videos.filter((item) => item.badge !== "Edit" && item.badge !== "Scene" && item.badge !== "Part");
  const parts = videos.filter((item) => item.badge === "Part");
  const edits = videos.filter((item) => item.badge === "Edit");
  const scenes = videos.filter((item) => item.badge === "Scene");
  const sections = [
    { title: "Original", videos: original, generating: [] as LibraryGenerating[] },
    { title: "Scenes", videos: parts, generating: [] as LibraryGenerating[] },
    { title: "Edits", videos: edits, generating: generating.filter((item) => item.kind !== "scene") },
    { title: "New scenes", videos: scenes, generating: generating.filter((item) => item.kind === "scene") },
  ].filter((section) => section.title !== "Scenes" || section.videos.length > 0);
  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      {sections.map((section) => (
        <section key={section.title}>
          <h3 className="mb-3 text-sm font-semibold">{section.title}</h3>
          {section.videos.length || section.generating.length ? (
            <VideoGrid
              videos={section.videos}
              generating={section.generating}
              view={view}
              resolveSrc={resolveSrc}
              downloadName={downloadName}
              onPlay={onPlay}
              onEdit={onEdit}
              onCreate={() => undefined}
              showCreate={false}
            />
          ) : (
            <p className="text-sm text-[var(--cf-muted)]">{section.title === "Original" ? "The original video is not here yet." : `No ${section.title.toLowerCase()} yet.`}</p>
          )}
        </section>
      ))}
    </div>
  );
}

function timeAgo(iso: string) {
  const delta = Date.now() - new Date(iso || 0).getTime();
  const mins = Math.max(1, Number.isFinite(delta) ? Math.round(delta / 60000) : 1);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function TeamIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="6" cy="5.2" r="1.7" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11" cy="6" r="1.4" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.8 12.2c.4-1.7 1.7-2.6 3.2-2.6s2.8.9 3.2 2.6M9.2 9.8c1 .2 1.8.8 2.2 1.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function DraftIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 2.5h5.2L12.5 5.8V13a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5v-10A.5.5 0 0 1 4 2.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M9 2.8V6h3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function ProductIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 5.5 8 3l5 2.5v6L8 14.5 3 11.5v-6Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M3.2 5.7 8 8.2l4.8-2.5M8 8.2V14" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function CloneIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3.5" width="8.5" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="5.5" y="6.5" width="8.5" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function StoryIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 3.2h6.2L12.5 6.5V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3.7a.5.5 0 0 1 .5-.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 8h5M5 10.5h3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function FilmIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.8 6.2 10 8l-3.2 1.8V6.2Z" fill="currentColor" />
    </svg>
  );
}

function SongIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6 12.2V3.2l7-1.2v8.4" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="4.4" cy="12.2" r="1.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11.4" cy="10.4" r="1.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.4 10.4 13 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
      <rect x="9" y="9" width="5" height="5" rx="1" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function ListIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 4.5h10M3 8h10M3 11.5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
