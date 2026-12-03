"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createClient } from "@/lib/supabase/client";
import { DialogueLanguagePicker } from "@/components/DialogueLanguagePicker";
import { isDialogueLanguage, type AgentMode, type AspectRatio, type Character, type DialogueLanguage, type Project, type ReferenceAsset, type ScriptCastMember, type SongBeat, type SongPerformance, type VideoModel, type VisualStyle, type WorkflowStep } from "@/lib/types";
import { isUnseenVoice } from "@/lib/refs";
import { activeTask } from "@/lib/tasks";
import { DurationField } from "@/components/DurationField";
import { clampTotalDuration } from "@/lib/ids";
import { isScriptTooLongMessage } from "@/lib/timing";
import { durableVideoSrc, isProviderContentUrl, MAX_CONCURRENT_RENDERS, RENDER_WAIT_MESSAGE, projectAwaitingVideo, projectDeliveredSrc, projectIsGenerating } from "@/lib/video-jobs";
import { Brand } from "@/components/Brand";
import { downloadHref, videoDownloadName } from "@/components/library/download";
import { generationCreditCost } from "@/lib/credits";
import { draftKind, draftStepLabel, isDraftProject } from "@/lib/drafts";
import { CreditsShop } from "@/components/library/CreditsShop";
import { CreditsWidget, refreshWorkflowMinutes, usePlanCredits } from "@/components/library/CreditsWidget";
import { LibraryShell } from "@/components/library/LibraryShell";
import { SavedProductPicker } from "@/components/library/ProductsPanel";
import type { LibraryDraft, LibraryGenerating, LibraryZone } from "@/components/library/types";
import { MembershipPanel } from "@/components/library/MembershipPanel";
import { KieKeyCard, KieKeyGate, SidebarApiKeys } from "@/components/KieKeyGate";
import { WhopPay } from "@/components/WhopPay";
import { IMAGE_TOO_SMALL, MIN_IMAGE_PIXELS } from "@/lib/images";
import { realisticProseCast, realisticSongCast } from "@/lib/realistic-prose";
import { CONTACT_EMAIL } from "@/lib/site";
import { castChipLabel } from "@/lib/cast-label";
import { VideoEditor } from "@/components/VideoEditor";
import type { VideoEditMode } from "@/lib/video-edit-prompt";

function stillFor(src: string, frame?: string) {
  if (frame) return frame;
  if (!src) return "";
  return `/api/thumb?src=${encodeURIComponent(src)}`;
}

function assetSrc(publicPath?: string) {
  if (!publicPath) return "";
  if (publicPath.startsWith("/api/thumb")) return publicPath;
  if (/^https:\/\/openrouter\.ai\/api\/v1\/videos\//i.test(publicPath)) {
    return `/api/video?url=${encodeURIComponent(publicPath)}`;
  }
  if (/^https?:\/\//i.test(publicPath)) return publicPath;
  const relative = publicPath.replace(/^\/(?:generated|api\/media)\//, "").replace(/^\//, "");
  return `/api/media/${relative}`;
}

async function prepareImageFile(file: File) {
  const type = (file.type || "").toLowerCase();
  const heic = type.includes("heic") || type.includes("heif") || /\.(heic|heif)$/i.test(file.name);
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    bitmap = null;
  }
  if (!bitmap) {
    if (heic) throw new Error("Use a JPG or PNG photo.");
    if (file.size > 3_500_000) throw new Error("That photo is too large. Try a smaller JPG or PNG.");
    if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(type) && type !== "") {
      throw new Error("Use a JPG, PNG, WEBP, or GIF photo.");
    }
    return file;
  }
  if (bitmap.width * bitmap.height < MIN_IMAGE_PIXELS) {
    bitmap.close();
    throw new Error(IMAGE_TOO_SMALL);
  }
  const max = 2048;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) return file;
  const stem = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${stem}.jpg`, { type: "image/jpeg" });
}

type Profile = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  credits: number;
  plan: string;
};

type HistoryVideo = {
  key: string;
  projectId: string;
  title: string;
  src: string;
  poster?: string;
  duration: number;
  index: number;
  parts: number;
  aspectRatio: AspectRatio;
  createdAt: string;
  badge?: string;
};

const STEPS: Array<{ id: WorkflowStep; label: string }> = [
  { id: "script", label: "Script" },
  { id: "structure", label: "Structure" },
  { id: "setup", label: "Setup" },
  { id: "cast", label: "Cast" },
  { id: "produce", label: "Generate" },
];

function songMode(project: Project) {
  return Boolean(project.song) || project.workflowStep === "song";
}

function stepsFor(project: Project) {
  if (songMode(project)) {
    return [
      { id: "song" as const, label: "Song" },
      { id: "setup" as const, label: "Setup" },
      { id: "cast" as const, label: "Cast" },
      { id: "produce" as const, label: "Generate" },
    ];
  }
  if (project.storyMode === "automatic") return STEPS.filter((step) => step.id !== "structure");
  return STEPS;
}

function stepIndex(project: Project, step?: string) {
  return stepsFor(project).findIndex((item) => item.id === (step || (songMode(project) ? "song" : "script")));
}

function stepReachable(project: Project, step: WorkflowStep) {
  if (step === "song") return songMode(project);
  if (step === "script") return !project.song;
  if (step === "structure") return !project.song && project.storyMode !== "automatic" && Boolean((project.scriptSource || project.scriptText).trim());
  if (step === "setup") {
    if (project.song) return Boolean(project.song);
    return Boolean(project.scriptText.trim());
  }
  if (step === "cast") return project.scenes.length > 0;
  return Boolean(projectDeliveredSrc(project));
}

function viewUrl(view: {
  pane: "library" | "studio";
  projectId?: string;
  step?: string;
  zone?: LibraryZone;
  panel?: "account" | "membership" | "credits" | null;
  folderId?: string;
}) {
  const params = new URLSearchParams();
  if (view.pane === "studio" && view.projectId) {
    params.set("p", view.projectId);
    if (view.step) params.set("step", view.step);
  } else if (view.zone && view.zone !== "videos") {
    params.set("zone", view.zone);
  } else if (view.pane === "library" && view.folderId) {
    params.set("folder", view.folderId);
  }
  if (view.panel) params.set("panel", view.panel);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}`;
}

function zoneFromSearch(params: URLSearchParams): LibraryZone {
  const zone = params.get("zone");
  if (zone === "drafts" || zone === "products" || zone === "stories" || zone === "clone" || zone === "teams") return zone;
  return "videos";
}

function draftKey(projectId: string) {
  return `script-draft:${projectId}`;
}

function readDraft(projectId: string) {
  try {
    return window.localStorage.getItem(draftKey(projectId)) || "";
  } catch {
    return "";
  }
}

function writeDraft(projectId: string, text: string) {
  try {
    if (text.trim()) window.localStorage.setItem(draftKey(projectId), text);
    else window.localStorage.removeItem(draftKey(projectId));
  } catch {
    // Private mode or a full quota only loses the unsaved draft.
  }
}

function videoEditLive(project?: { videoEdit?: { status?: string } } | null) {
  const status = project?.videoEdit?.status;
  return status === "preparing" || status === "generating" || status === "splicing";
}

function shownProduceStatus(status: string, produceError?: string) {
  const text = status === "Stopped." ? "" : status;
  const fallback = produceError === "Stopped." ? "" : produceError || "";
  return text || fallback;
}

function videoMadeAt(project: Project, src: string) {
  const match = (project.archivedVideos || []).find((item) => item.publicPath === src && item.createdAt);
  return match?.createdAt || project.createdAt || "";
}

function applyProjectSync(previous: Project[], changed: Project[], removedIds: string[]) {
  const removed = new Set(removedIds);
  const incoming = new Map(changed.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const list: Project[] = [];
  for (const item of previous) {
    if (removed.has(item.id)) continue;
    list.push(incoming.get(item.id) || item);
    seen.add(item.id);
  }
  for (const item of changed) {
    if (!seen.has(item.id)) list.push(item);
  }
  list.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  return mergeListedProjects(previous, list);
}

function mergeListedProjects(previous: Project[], incoming: Project[]) {
  if (!previous.length) return incoming;
  const byId = new Map(previous.map((item) => [item.id, item]));
  return incoming.map((item) => {
    const local = byId.get(item.id);
    if (!local) return item;
    const listedStub = !item.scriptText || item.scriptText === "1";
    const scriptText = listedStub && local.scriptText && local.scriptText !== "1" ? local.scriptText : item.scriptText;
    const scriptSource = local.scriptSource || item.scriptSource;
    if (!local.scenes.length) {
      if (!listedStub && !local.scriptSource) return item;
      return {
        ...item,
        scriptText,
        scriptName: local.scriptName || item.scriptName,
        scriptSource,
        storyBrief: local.storyBrief || item.storyBrief,
      };
    }
    return {
      ...item,
      scriptText: listedStub ? scriptText : local.scriptText || item.scriptText,
      scriptName: local.scriptName || item.scriptName,
      scriptSource,
      storyBrief: local.storyBrief,
      scenes: local.scenes,
      messages: local.messages,
      pendingQuestions: local.pendingQuestions,
      characters: local.characters,
      song: local.song || item.song,
      batches: item.batches.map((batch) => {
        const prior = local.batches.find((row) => row.id === batch.id);
        if (!prior?.videoPrompt && !prior?.framePrompt) return batch;
        return {
          ...batch,
          videoPrompt: prior.videoPrompt,
          framePrompt: prior.framePrompt,
          pacingNotes: prior.pacingNotes,
          cameraPlan: prior.cameraPlan,
        };
      }),
    };
  });
}

function historyFromProjects(projects: Project[]): HistoryVideo[] {
  const videos: HistoryVideo[] = [];
  for (const project of projects) {
    const src = projectDeliveredSrc(project);
    if (!src || isProviderContentUrl(src)) continue;
    const frame = project.batches.find((batch) => batch.framePublicPath)?.framePublicPath;
    videos.push({
      key: `${project.id}-folder`,
      projectId: project.id,
      title: project.title || "Untitled video",
      src,
      poster: stillFor(src, frame),
      duration: project.batches.reduce((sum, batch) => sum + (batch.duration || 0), 0) || project.targetDurationSeconds || 0,
      index: 1,
      parts: 1,
      aspectRatio: project.aspectRatio,
      createdAt: project.updatedAt || videoMadeAt(project, src),
      badge: "Folder",
    });
  }
  return videos.sort((a, b) => {
    const left = new Date(a.createdAt).getTime();
    const right = new Date(b.createdAt).getTime();
    return (Number.isFinite(right) ? right : 0) - (Number.isFinite(left) ? left : 0);
  });
}

function folderItems(project: Project): HistoryVideo[] {
  const original = projectDeliveredSrc(project);
  const poster = project.batches.find((batch) => batch.framePublicPath)?.framePublicPath;
  const baseDuration = project.batches.reduce((sum, batch) => sum + (batch.duration || 0), 0) || project.targetDurationSeconds || 0;
  const items: HistoryVideo[] = [];
  const seen = new Set<string>();
  if (original && !isProviderContentUrl(original)) {
    seen.add(original);
    items.push({
      key: `${project.id}-original`,
      projectId: project.id,
      title: "Original",
      src: original,
      poster: stillFor(original, poster),
      duration: baseDuration,
      index: 1,
      parts: 1,
      aspectRatio: project.aspectRatio,
      createdAt: videoMadeAt(project, original) || project.createdAt || "",
      badge: "Video",
    });
  }
  const clips = (project.clips || []).filter((clip) => clip.publicPath && !seen.has(clip.publicPath) && !isProviderContentUrl(clip.publicPath));
  const edits = clips.filter((clip) => clip.kind !== "scene").sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  const scenes = clips.filter((clip) => clip.kind === "scene").sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  const parts = [...project.batches].sort((a, b) => a.index - b.index);
  for (const batch of parts) {
    const src = durableVideoSrc(batch);
    if (!src || seen.has(src)) continue;
    seen.add(src);
    items.push({
      key: `${project.id}-part-${batch.id}`,
      projectId: project.id,
      title: partTitle(batch),
      src,
      poster: stillFor(src, batch.framePublicPath || poster),
      duration: batch.duration || 0,
      index: batch.index,
      parts: parts.length,
      aspectRatio: project.aspectRatio,
      createdAt: batch.readyAt || batch.storedAt || project.createdAt || "",
      badge: "Part",
    });
  }
  edits.forEach((clip, index) => items.push(folderClip(project, clip, `Edit ${index + 1}`, "Edit", poster)));
  scenes.forEach((clip, index) => items.push(folderClip(project, clip, `New scene ${index + 1}`, "Scene", poster)));
  return items;
}

function partTitle(batch: Project["batches"][number]) {
  const indexes = [...(batch.sceneIndexes || [])].filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (indexes.length > 1) return `Scenes ${indexes[0]}-${indexes[indexes.length - 1]}`;
  if (indexes.length === 1) return `Scene ${indexes[0]}`;
  return `Scene ${batch.index}`;
}

function folderClip(project: Project, clip: NonNullable<Project["clips"]>[number], title: string, badge: string, poster?: string): HistoryVideo {
  return {
    key: clip.id,
    projectId: project.id,
    title,
    src: clip.publicPath,
    poster: stillFor(clip.publicPath, poster),
    duration: clip.duration,
    index: 1,
    parts: 1,
    aspectRatio: project.aspectRatio,
    createdAt: clip.createdAt,
    badge,
  };
}

function slotsOf(project: Project, kind: ReferenceAsset["kind"]) {
  return project.references.filter((item) => item.kind === kind);
}

function isFileScript(name?: string) {
  if (!name) return false;
  if (/^(pasted-script|guion-pegado)\.txt$/i.test(name)) return false;
  return /\.(pdf|docx?|txt|md)$/i.test(name);
}

async function registerNotifyWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

async function showReadyNotification(title: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options: NotificationOptions = {
    body: `${title || "Your video"} has finished generating.`,
    tag: "distribute-to-ready",
  };
  try {
    const registration = await navigator.serviceWorker?.ready;
    if (registration?.showNotification) {
      await registration.showNotification("Your video is ready", options);
      return;
    }
  } catch {
    // Fall through to the page notification.
  }
  new Notification("Your video is ready", options);
}

function lookSrc(character: Pick<Character, "portraitPublicPath" | "portraitRemoteUrl" | "portraitFileName" | "id">) {
  const chosen =
    [character.portraitPublicPath, character.portraitRemoteUrl].find((item) => item && /^https?:\/\//i.test(item)) ||
    character.portraitPublicPath ||
    character.portraitRemoteUrl ||
    "";
  if (!chosen) return "";
  return `${assetSrc(chosen)}?v=${encodeURIComponent(character.portraitFileName || character.id)}`;
}

function lookFallbackSrc(character: Pick<Character, "portraitPublicPath" | "portraitRemoteUrl">) {
  const primary =
    [character.portraitPublicPath, character.portraitRemoteUrl].find((item) => item && /^https?:\/\//i.test(item)) ||
    character.portraitPublicPath ||
    "";
  const fallback = character.portraitRemoteUrl || "";
  return fallback && fallback !== primary ? fallback : "";
}

function missingCastLooks(project: Project) {
  if (realisticProseCast(project)) return [];
  const words = realisticSongCast(project);
  return project.characters.filter(
    (character) =>
      !character.isExtra &&
      !isUnseenVoice(character) &&
      !lookSrc(character) &&
      !(words && character.wordsOnly),
  );
}

function songLookPairs(project: Project) {
  const leads = project.characters.filter((character) => !character.isExtra && !isUnseenVoice(character));
  const slots = slotsOf(project, "character");
  const used = new Set<string>();
  return leads.flatMap((character) => {
    const name = character.name.trim().toLowerCase();
    let slot = slots.find((item) => !used.has(item.id) && item.label.trim().toLowerCase() === name);
    if (!slot) slot = slots.find((item) => !used.has(item.id) && /^character\s*\d+$/i.test(item.label.trim()));
    if (!slot) slot = slots.find((item) => !used.has(item.id));
    if (!slot) return [];
    used.add(slot.id);
    return [{ character, slot }];
  });
}

async function fetchCast(projectId: string, signal: AbortSignal, prepareSong = false) {
  const res = await fetch("/api/cast", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(prepareSong ? { projectId, prepareSong: true } : { projectId }),
    signal,
  });
  const json = (await res.json()) as { project?: Project; error?: string };
  return { ...json, status: res.status };
}

async function loadProjectById(projectId: string, signal: AbortSignal) {
  const res = await fetch(`/api/projects?id=${encodeURIComponent(projectId)}`, { signal });
  const json = (await res.json()) as Project | { error?: string };
  if (json && "id" in json && json.id) return json as Project;
  return null;
}

async function requestCastLooks(projectId: string, signal: AbortSignal, prepareSong = false) {
  let json: { project?: Project; error?: string; status?: number };
  try {
    json = await fetchCast(projectId, signal, prepareSong);
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    const recovered = await loadProjectById(projectId, signal);
    json = recovered
      ? { project: recovered }
      : { error: error instanceof Error ? error.message : "Couldn't cast those characters." };
  }
  if (json.status !== 409 && json.project && missingCastLooks(json.project).length) {
    try {
      const retry = await fetchCast(projectId, signal);
      if (retry.project) json = retry;
    } catch (error) {
      if ((error as Error).name === "AbortError") throw error;
      const recovered = await loadProjectById(projectId, signal);
      if (recovered) json = { project: recovered };
    }
  }
  return json;
}

export function StudioApp() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [scriptDraft, setScriptDraft] = useState("");
  const [status, setStatus] = useState("");
  const [lengthNotice, setLengthNotice] = useState("");
  const dismissedLengthNotice = useRef("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyOwner, setBusyOwner] = useState<string | null>(null);
  const busyOwnerRef = useRef<string | null>(null);
  const [songUploadName, setSongUploadName] = useState("");
  const [uploadingSlotId, setUploadingSlotId] = useState("");
  const [readingPageId, setReadingPageId] = useState("");
  const [useVideoSlotId, setUseVideoSlotId] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [panel, setPanel] = useState<"account" | "membership" | "credits" | null>(null);
  const panelRef = useRef(panel);
  const [expanded, setExpanded] = useState<{ src: string; poster?: string; label?: string; downloadName?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const songRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const castKickRef = useRef("");
  const castTriesRef = useRef(0);
  const castingRef = useRef(false);
  const abortOwnerRef = useRef<string | null>(null);
  const projectsRef = useRef<Project[]>([]);
  const refInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const pickedLabels = useRef<Record<string, string>>({});
  const useVideoInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const projectRef = useRef<Project | null>(null);
  const settingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyReadyRef = useRef(false);
  const [notifyReady, setNotifyReady] = useState(false);
  const [notifyHint, setNotifyHint] = useState("");
  const [pane, setPane] = useState<"library" | "studio">("library");
  const [libraryZone, setLibraryZone] = useState<LibraryZone>("videos");
  const [folderId, setFolderId] = useState("");
  const [playbackSrc, setPlaybackSrc] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [generatingIds, setGeneratingIds] = useState<string[]>([]);
  const busyRef = useRef(false);
  const structureDraftRef = useRef("");
  const poppingRef = useRef(false);
  const urlReadyRef = useRef(false);
  const openedGenerating = useRef("");

  function markGenerating(projectId: string, active: boolean) {
    window.setTimeout(refreshWorkflowMinutes, active ? 4000 : 0);
    setGeneratingIds((current) => {
      if (active) return current.includes(projectId) ? current : [...current, projectId];
      return current.filter((id) => id !== projectId);
    });
  }

  projectsRef.current = projects;
  const task = activeTask(project);
  const viewBusy = busy && (!busyOwner || busyOwner === project?.id);
  const working = viewBusy || Boolean(task);
  busyRef.current = working;

  useEffect(() => {
    void boot();
    void registerNotifyWorker();
  }, []);

  useEffect(() => {
    startCastLooks();
  }, [project?.id, project?.workflowStep, project?.pendingTask?.startedAt]);

  useEffect(() => {
    let cancelled = false;

    async function syncProjects() {
      if (cancelled || document.visibilityState === "hidden") return;
      try {
        const previous = projectsRef.current;
        let list: Project[];
        if (previous.length) {
          const res = await fetch("/api/projects/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              known: previous.map((item) => ({ id: item.id, updatedAt: item.updatedAt })),
              live: previous.filter((item) => projectIsGenerating(item)).map((item) => item.id),
              edits: previous.filter((item) => videoEditLive(item)).map((item) => item.id),
            }),
          });
          if (res.status === 401) return;
          if (res.ok) {
            const body = (await res.json()) as { projects?: Project[]; removed?: string[] };
            list = applyProjectSync(previous, Array.isArray(body.projects) ? body.projects : [], body.removed || []);
          } else {
            const full = await fetch("/api/projects");
            if (!full.ok) return;
            list = mergeListedProjects(previous, (await full.json()) as Project[]);
          }
        } else {
          const res = await fetch("/api/projects");
          if (!res.ok) return;
          list = mergeListedProjects(previous, (await res.json()) as Project[]);
        }
        if (cancelled || !Array.isArray(list)) return;
        setProjects(list);
        const currentId = projectRef.current?.id;
        const latest = currentId ? list.find((item) => item.id === currentId) : undefined;
        if (!latest) {
          const watching = projectRef.current;
          if (
            currentId &&
            watching?.id === currentId &&
            (projectIsGenerating(watching) || projectAwaitingVideo(watching))
          ) {
            const recovered = await loadProjectById(currentId, new AbortController().signal).catch(() => null);
            if (recovered && !cancelled) remember(recovered);
          }
          return;
        }
        const hadVideo = Boolean(projectDeliveredSrc(projectRef.current));
        const hadTask = Boolean(activeTask(projectRef.current));
        remember(latest);
        const taskError = latest.taskError || "";
        const tooLong = isScriptTooLongMessage(taskError);
        if (tooLong && dismissedLengthNotice.current !== taskError) setLengthNotice(taskError);
        if (hadTask && !activeTask(latest)) {
          setStatus(tooLong ? "" : taskError);
        }
        if (
          busyOwnerRef.current === latest.id &&
          !activeTask(latest) &&
          latest.taskError &&
          !latest.scenes.length
        ) {
          unlockBusy(latest.id);
          setStatus(tooLong ? "" : taskError);
        }
        const hasVideo = Boolean(projectDeliveredSrc(latest));
        if (!hadVideo && hasVideo && notifyReadyRef.current) {
          void showReadyNotification(latest.title || "New video");
        }
        if (hasVideo) {
          markGenerating(latest.id, false);
          if (!projectAwaitingVideo(latest)) setStatus("");
        } else if (projectAwaitingVideo(latest) && !busy) setStatus("Generating your video…");
        setGeneratingIds((current) =>
          current.filter((id) => {
            const item = list.find((project) => project.id === id);
            return Boolean(item && (projectIsGenerating(item) || projectAwaitingVideo(item)));
          }),
        );
      } catch {
        // Keep the last snapshot until the next poll.
      }
    }

    function onResume() {
      if (document.visibilityState === "visible") void syncProjects();
    }

    window.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    const timer = window.setInterval(() => {
      if (
        busy ||
        generatingIds.length ||
        activeTask(projectRef.current) ||
        projectAwaitingVideo(projectRef.current) ||
        projectIsGenerating(projectRef.current) ||
        projectsRef.current.some((item) => projectIsGenerating(item) || videoEditLive(item))
      ) {
        void syncProjects();
      }
    }, activeTask(projectRef.current) || projectsRef.current.some((item) => videoEditLive(item)) ? 4000 : 8000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
    };
  }, [project?.id, busy, generatingIds.length, Boolean(activeTask(project)), project?.videoEdit?.status]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 280)}px`;
  }, [scriptDraft]);

  useEffect(() => {
    if (!project) return;
    const listedOnly = project.scriptText === "1" && project.scenes.length === 0;
    const pastedSource = project.scriptSource?.trim() && !isFileScript(project.scriptName) && !project.song ? project.scriptSource : "";
    setScriptDraft(
      readDraft(project.id) || (listedOnly || isFileScript(project.scriptName) || project.song ? "" : pastedSource || project.scriptText || ""),
    );
  }, [project?.id]);

  useEffect(() => {
    const current = projectRef.current;
    if (!current || (current.workflowStep || "script") !== "script") return;
    writeDraft(current.id, scriptDraft === current.scriptText ? "" : scriptDraft);
  }, [scriptDraft]);

  function remember(next: Project) {
    projectRef.current = next;
    setProject(next);
    setProjects((current) => {
      const rest = current.filter((item) => item.id !== next.id);
      return [next, ...rest];
    });
  }

  function adopt(next: Project) {
    if (projectRef.current?.id === next.id) {
      remember(next);
      return;
    }
    setProjects((current) => {
      if (!current.some((item) => item.id === next.id)) return [next, ...current];
      return current.map((item) => (item.id === next.id ? next : item));
    });
  }

  function lockBusy(ownerId: string) {
    busyOwnerRef.current = ownerId;
    setBusyOwner(ownerId);
    setBusy(true);
  }

  function startCastLooks(force = false) {
    const current = projectRef.current;
    if (!current || current.song || busyRef.current || castingRef.current) return;
    const stepNow = current.workflowStep === "review" ? "cast" : current.workflowStep;
    if (stepNow !== "cast" || activeTask(current) || !missingCastLooks(current).length) return;
    if (castKickRef.current !== current.id) {
      castKickRef.current = current.id;
      castTriesRef.current = 0;
    }
    if (force) castTriesRef.current = 0;
    if (castTriesRef.current >= 2) return;
    castTriesRef.current += 1;
    castingRef.current = true;
    lockBusy(current.id);
    setStatus("Casting the characters…");
    void requestCastLooks(current.id, new AbortController().signal)
      .then((json) => {
        if (projectRef.current?.id !== current.id) return;
        if (json.project) remember(json.project);
        const missing = json.project ? missingCastLooks(json.project) : missingCastLooks(current);
        if (json.status === 409) {
          setStatus("Casting the characters…");
          return;
        }
        setStatus(missing.length ? json.error || `Couldn't load ${missing.map((character) => character.name).join(", ")}.` : "");
      })
      .catch((error: unknown) => {
        if (projectRef.current?.id !== current.id) return;
        setStatus((error as Error).name === "AbortError" ? "Stopped." : error instanceof Error ? error.message : "Couldn't cast those characters.");
      })
      .finally(() => {
        castingRef.current = false;
        unlockBusy(current.id);
      });
  }

  function unlockBusy(ownerId: string) {
    if (busyOwnerRef.current !== ownerId) return;
    busyOwnerRef.current = null;
    setBusyOwner(null);
    setBusy(false);
  }

  function renderingOthers(exceptId: string) {
    const ids = new Set<string>();
    for (const item of projectsRef.current) {
      if (item.id !== exceptId && projectIsGenerating(item)) ids.add(item.id);
    }
    for (const id of generatingIds) {
      if (id !== exceptId) ids.add(id);
    }
    return ids.size;
  }

  async function persistLatestSettings() {
    if (settingsTimer.current) {
      clearTimeout(settingsTimer.current);
      settingsTimer.current = null;
    }
    const current = projectRef.current;
    if (!current) return;
    await fetch("/api/projects", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: current.id,
        style: current.style,
        dialogueLanguage: current.dialogueLanguage || "english",
        aspectRatio: current.aspectRatio,
        videoModel: current.videoModel || "seedance-2.5",
        targetDurationSeconds: current.targetDurationSeconds,
      }),
    });
  }

  async function boot() {
    const [projectsRes, meRes] = await Promise.all([fetch("/api/projects"), fetch("/api/me")]);
    if (meRes.ok) setProfile((await meRes.json()) as Profile);
    const list = mergeListedProjects(projectsRef.current, (await projectsRes.json()) as Project[]);
    const wanted = new URLSearchParams(window.location.search).get("p");
    const restored = wanted ? list.find((item) => item.id === wanted) : undefined;
    if (restored) {
      setProjects(list);
      void selectProject(restored);
      return;
    }
    if (list[0]) {
      projectRef.current = list[0];
      setProjects(list);
      setProject(list[0]);
      return;
    }
    const created = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ style: "pixar" }),
    });
    const fresh = (await created.json()) as Project;
    projectRef.current = fresh;
    setProjects([fresh]);
    setProject(fresh);
  }

  async function createNew() {
    if (renderingOthers("") >= MAX_CONCURRENT_RENDERS) {
      setStatus(RENDER_WAIT_MESSAGE);
      return;
    }
    const created = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ style: project?.style || "pixar", aspectRatio: project?.aspectRatio || "16:9" }),
    });
    remember((await created.json()) as Project);
    setScriptDraft("");
    setStatus("");
    setPane("studio");
    setSidebarOpen(false);
  }

  async function createSong() {
    if (renderingOthers("") >= MAX_CONCURRENT_RENDERS) {
      setStatus(RENDER_WAIT_MESSAGE);
      return;
    }
    const created = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        style: project?.style || "pixar",
        aspectRatio: project?.aspectRatio || "16:9",
        workflowStep: "song",
      }),
    });
    const next = (await created.json()) as Project;
    next.workflowStep = "song";
    remember(next);
    setScriptDraft("");
    setStatus("");
    setPane("studio");
    setSidebarOpen(false);
  }

  async function patchProject(payload: Record<string, unknown>) {
    const current = projectRef.current;
    if (!current) return current;
    await persistLatestSettings();
    const latest = projectRef.current ?? current;
    const res = await fetch("/api/projects", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: latest.id,
        style: latest.style,
        dialogueLanguage: latest.dialogueLanguage || "english",
        aspectRatio: latest.aspectRatio,
        targetDurationSeconds: latest.targetDurationSeconds,
        ...payload,
      }),
    });
    const json = (await res.json()) as Project;
    const live = projectRef.current;
    const merged = {
      ...json,
      ...(live && live.id === json.id
        ? {
            style: live.style,
            dialogueLanguage: live.dialogueLanguage,
            aspectRatio: live.aspectRatio,
            targetDurationSeconds: live.targetDurationSeconds,
          }
        : {}),
    };
    remember(merged);
    return merged;
  }

  async function refreshProfile() {
    const meRes = await fetch("/api/me");
    if (meRes.ok) setProfile((await meRes.json()) as Profile);
  }

  async function run(mode: AgentMode, options?: { fitToDuration?: boolean }) {
    const started = projectRef.current;
    if (!started) return;
    if (mode !== "produce" && busy && busyOwnerRef.current === started.id) return;
    const note = (text: string) => {
      if (projectRef.current?.id !== started.id) return;
      if (isScriptTooLongMessage(text)) {
        setLengthNotice(text);
        setStatus("");
        return;
      }
      setStatus(text);
    };
    if (mode === "produce") {
      if (renderingOthers(started.id) >= MAX_CONCURRENT_RENDERS) {
        setStatus(RENDER_WAIT_MESSAGE);
        return;
      }
      markGenerating(started.id, true);
      setLibraryZone("videos");
      setPane("library");
      setStatus("Generating your video…");
    } else if (mode === "plan") {
      dismissedLengthNotice.current = "";
      setLengthNotice("");
      lockBusy(started.id);
      setStatus("Fitting the story to the length…");
    } else {
      lockBusy(started.id);
      setStatus("");
    }
    const controller = mode === "produce" ? null : new AbortController();
    if (controller && (!abortRef.current || abortOwnerRef.current === started.id)) {
      abortRef.current?.abort();
      abortRef.current = controller;
      abortOwnerRef.current = started.id;
    }
    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: started.id, mode, fitToDuration: options?.fitToDuration === true }),
        signal: controller?.signal,
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string } | null;
        if (mode === "produce") markGenerating(started.id, false);
        if (projectRef.current?.id === started.id) {
          if (mode === "produce") setPane("studio");
          setStatus(json?.error || "Couldn't start that.");
        }
        await refreshProfile();
        return;
      }
      if (mode === "produce") void refreshProfile();
      if (!res.body) {
        if (mode === "produce") markGenerating(started.id, true);
        note(mode === "produce" ? "Generating your video…" : "No response from the server.");
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let lastError = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() || "";
        for (const chunk of chunks) {
          const line = chunk.replace(/^data: /, "").trim();
          if (!line) continue;
          const event = JSON.parse(line) as { type: string; text?: string; project?: Project };
          if (event.type === "status" && event.text) {
            if (mode === "produce") note(/couldn't|failed|error|stopped/i.test(event.text) ? event.text : "Generating your video…");
            else if (mode === "plan") note("Fitting the story to the length…");
          }
          if (event.type === "project" && event.project) adopt(event.project);
          if (event.type === "error" && event.text) {
            lastError = event.text;
            note(event.text);
          }
        }
      }
      if (!lastError) {
        const refreshed = await loadProjectById(started.id, controller?.signal || new AbortController().signal);
        if (refreshed) adopt(refreshed);
        if (mode === "produce") {
          const latest = refreshed || projectsRef.current.find((item) => item.id === started.id) || started;
          const videoReady = Boolean(projectDeliveredSrc(latest));
          if (videoReady) {
            markGenerating(started.id, false);
            note("");
          } else {
            markGenerating(started.id, true);
            note("Generating your video…");
          }
          if (notifyReadyRef.current && videoReady) void showReadyNotification(latest.title || "New video");
        } else if (mode === "plan" && projectRef.current?.id === started.id) {
          const latest = refreshed || projectRef.current;
          markGenerating(started.id, false);
          setPane("studio");
          if (!latest.song && latest.scenes.length && !realisticProseCast(latest)) {
            note("Casting the characters…");
            const cast = await requestCastLooks(started.id, controller?.signal || new AbortController().signal);
            if (projectRef.current?.id !== started.id) return;
            if (cast.project) adopt(cast.project);
            const missing = cast.project ? missingCastLooks(cast.project) : missingCastLooks(latest);
            if (cast.status === 409) setStatus("Casting the characters…");
            else setStatus(missing.length ? cast.error || `Couldn't load ${missing.map((character) => character.name).join(", ")}.` : "");
          } else {
            setStatus("");
          }
        } else if (projectRef.current?.id === started.id) {
          markGenerating(started.id, false);
          setStatus("");
          setPane("studio");
        } else {
          markGenerating(started.id, false);
        }
      }
    } catch (error) {
      if (mode === "produce") {
        const recovered = await loadProjectById(started.id, new AbortController().signal).catch(() => null);
        if (recovered) adopt(recovered);
        const job = recovered || (projectRef.current?.id === started.id ? projectRef.current : null);
        if (job && projectDeliveredSrc(job)) {
          markGenerating(started.id, false);
          note("");
        } else if (job && (projectIsGenerating(job) || projectAwaitingVideo(job))) {
          markGenerating(started.id, true);
          note("Generating your video…");
        } else {
          markGenerating(started.id, false);
          if (projectRef.current?.id === started.id) setPane("studio");
          note(error instanceof Error && error.name !== "AbortError" ? error.message : "Couldn't start that.");
        }
      } else if (projectRef.current?.id === started.id) {
        markGenerating(started.id, false);
        setStatus((error as Error).name === "AbortError" ? "Stopped." : error instanceof Error ? error.message : "Request failed.");
        setPane("studio");
      } else {
        markGenerating(started.id, false);
      }
      const recovered = await loadProjectById(started.id, new AbortController().signal).catch(() => null);
      if (recovered) adopt(recovered);
    } finally {
      if (controller && abortRef.current === controller) {
        abortRef.current = null;
        abortOwnerRef.current = null;
      }
      if (mode !== "produce") unlockBusy(started.id);
    }
  }

  async function selectProject(item: Project, src = "") {
    projectRef.current = item;
    setProject(item);
    setPlaybackSrc(src);
    setStatus(projectAwaitingVideo(item) ? "Generating your video…" : "");
    const producing =
      item.workflowStep === "produce" &&
      !projectDeliveredSrc(item) &&
      (projectIsGenerating(item) || generatingIds.includes(item.id));
    if (producing) setLibraryZone("videos");
    setPane(producing ? "library" : "studio");
    setSidebarOpen(false);
    try {
      const latest = await loadProjectById(item.id, new AbortController().signal);
      if (latest) remember(latest);
      const current = projectRef.current;
      if (src && current?.id === item.id && projectDeliveredSrc(current) && current.workflowStep !== "produce") {
        await patchProject({ workflowStep: "produce" });
      }
    } catch {
      // Keep the cached project until the next sync.
    }
  }

  async function goToStep(target: WorkflowStep, fromHistory = false) {
    const current = projectRef.current;
    if (!current) return;
    const steps = stepsFor(current);
    const from = stepIndex(current, current.workflowStep);
    const to = stepIndex(current, target);
    const backward = to >= 0 && to < from;
    const forward = to > from && steps.slice(from + 1, to + 1).every((item) => stepReachable(current, item.id));
    const generatingNow = !projectDeliveredSrc(current) && projectIsGenerating(current);
    if (busyRef.current || generatingNow || !(backward || (fromHistory && forward))) {
      if (fromHistory) {
        window.history.replaceState(
          null,
          "",
          viewUrl({
            pane: "studio",
            projectId: current.id,
            step: current.workflowStep || "script",
            panel: panelRef.current,
          }),
        );
      }
      return;
    }
    if ((current.workflowStep || "script") === "structure" && target === "script" && structureDraftRef.current.trim()) {
      await saveStructure(structureDraftRef.current, "script");
      return;
    }
    setStatus("");
    await patchProject({ workflowStep: target });
  }

  async function onUploadScript(file: File) {
    if (!project) return;
    setBusy(true);
    setStatus(`Reading ${file.name}…`);
    const form = new FormData();
    form.set("projectId", project.id);
    form.set("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: form });
    const json = (await res.json()) as { project?: Project; error?: string };
    if (json.project) {
      remember(json.project);
      setScriptDraft("");
      setStatus("");
    } else {
      setStatus(json.error || "Couldn't read that file.");
    }
    setBusy(false);
  }

  async function onUploadRef(slot: ReferenceAsset, file: File) {
    if (!project) return;
    setUploadingSlotId(slot.id);
    setBusy(true);
    setStatus("");
    try {
      const image = await prepareImageFile(file);
      const form = new FormData();
      form.set("projectId", project.id);
      form.set("kind", slot.kind);
      form.set("slotId", slot.id);
      form.set("notes", slot.notes);
      // A photo picked for a named character keeps that name on its slot, so it
      // stays with that character when filled slots move to the front.
      const label = pickedLabels.current[slot.id];
      if (label) form.set("label", label);
      form.set("file", image);
      const res = await fetch("/api/refs", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
      if (json.project) {
        remember(json.project);
        setStatus("");
      } else if (res.status === 413) {
        setStatus("That photo is too large. Try a smaller JPG or PNG.");
      } else {
        setStatus(json.error || "Couldn't upload that image.");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Couldn't upload that image.");
    }
    setUploadingSlotId("");
    setBusy(false);
  }

  async function onClearRef(slot: ReferenceAsset) {
    if (!project) return;
    setBusy(true);
    setStatus("");
    const res = await fetch(`/api/refs?projectId=${encodeURIComponent(project.id)}&slotId=${encodeURIComponent(slot.id)}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
    if (json.project) remember(json.project);
    else setStatus(json.error || "Couldn't remove that image.");
    setBusy(false);
  }

  function pickRef(slot: ReferenceAsset, label?: string) {
    const input = refInputs.current[slot.id];
    if (!input) return;
    if (label) pickedLabels.current[slot.id] = label;
    else delete pickedLabels.current[slot.id];
    input.value = "";
    input.click();
  }

  function pickUseVideo(slot: ReferenceAsset) {
    const input = useVideoInputs.current[slot.id];
    if (!input) return;
    input.value = "";
    input.click();
  }

  async function onUploadUseVideo(slot: ReferenceAsset, file: File) {
    if (!project) return;
    setUseVideoSlotId(slot.id);
    setBusy(true);
    setStatus("");
    try {
      const form = new FormData();
      form.set("projectId", project.id);
      form.set("slotId", slot.id);
      form.set("file", file);
      const res = await fetch("/api/product-video", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
      if (json.project) {
        remember(json.project);
        setStatus("");
      } else if (res.status === 413) {
        setStatus(json.error || "That video is too large. Keep it under 20 seconds.");
      } else {
        setStatus(json.error || "Couldn't read that product video.");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Couldn't read that product video.");
    }
    setUseVideoSlotId("");
    setBusy(false);
  }

  async function onClearUseVideo(slot: ReferenceAsset) {
    if (!project) return;
    setBusy(true);
    setStatus("");
    const res = await fetch(
      `/api/product-video?projectId=${encodeURIComponent(project.id)}&slotId=${encodeURIComponent(slot.id)}`,
      { method: "DELETE" },
    );
    const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
    if (json.project) remember(json.project);
    else setStatus(json.error || "Couldn't remove that video.");
    setBusy(false);
  }

  async function onLabelRef(slot: ReferenceAsset, label: string) {
    if (!project) return;
    const next = label.trim();
    if (!next || next === slot.label) return;
    const res = await fetch("/api/refs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: project.id, slotId: slot.id, label: next }),
    });
    const json = (await res.json()) as { project?: Project; error?: string };
    if (json.project) remember(json.project);
  }

  async function onLookRef(slot: ReferenceAsset, lookNotes: string) {
    if (!project) return;
    const next = lookNotes.trim();
    if (next === (slot.lookNotes || "").trim()) return;
    const res = await fetch("/api/refs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: project.id, slotId: slot.id, lookNotes: next }),
    });
    const json = (await res.json()) as { project?: Project; error?: string };
    if (json.project) remember(json.project);
  }

  async function onProductPage(slot: ReferenceAsset, url: string) {
    if (!project) return;
    const next = url.trim();
    if (next === (slot.pageUrl || "").trim()) return;
    setReadingPageId(slot.id);
    setStatus("");
    const res = await fetch("/api/product-page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: project.id, slotId: slot.id, url: next }),
    });
    const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
    if (json.project) remember(json.project);
    else setStatus(json.error || "Couldn't read that product page.");
    setReadingPageId("");
  }

  async function onUploadSong(file: File) {
    if (!project) return;
    setSongUploadName(file.name);
    setBusy(true);
    setStatus("");
    const form = new FormData();
    form.set("projectId", project.id);
    form.set("file", file);
    try {
      const res = await fetch("/api/song", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
      if (json.project) {
        remember(json.project);
        setScriptDraft("");
        setStatus("");
      } else {
        setStatus(json.error || "Couldn't read that song.");
      }
    } catch {
      setStatus("Couldn't read that song.");
    }
    setSongUploadName("");
    setBusy(false);
  }

  async function sendSongBrief(body: FormData | { text: string }) {
    if (!project) return null;
    const init: RequestInit =
      body instanceof FormData
        ? { method: "POST", body }
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId: project.id, ...body }) };
    try {
      const res = await fetch("/api/song/brief", init);
      const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
      if (json.project) {
        remember(json.project);
        return json.project;
      }
      setStatus(json.error || "Couldn't match the brief to the song.");
    } catch {
      setStatus("Couldn't match the brief to the song.");
    }
    return null;
  }

  async function onUploadSongBrief(file: File) {
    if (!project || busy) return;
    setBusy(true);
    setStatus("Matching the brief to the song…");
    const form = new FormData();
    form.set("projectId", project.id);
    form.set("file", file);
    const next = await sendSongBrief(form);
    if (next) setStatus("");
    setBusy(false);
  }

  async function continueFromSong(brief: string, performance: SongPerformance, songBrief: string) {
    if (!project || busy) return;
    if (!project.song) {
      setStatus("Upload a song first.");
      return;
    }
    setBusy(true);
    const nextBrief = songBrief.trim();
    const saved = project.song.brief?.trim() || "";
    if (nextBrief !== saved || (nextBrief && !project.song.beats?.length)) {
      setStatus(nextBrief ? "Matching the brief to the song…" : "");
      const next = await sendSongBrief({ text: nextBrief });
      if (!next) {
        setBusy(false);
        return;
      }
      setStatus("");
    }
    await patchProject({ songBrief: brief.trim(), songPerformance: performance, workflowStep: "setup" });
    setBusy(false);
  }

  async function continueFromScript(mode: "manual" | "automatic" = "manual") {
    if (!project || busy) return;
    const text = scriptDraft.trim();
    const uploaded = mode === "manual" && isFileScript(project.scriptName) && Boolean((project.scriptSource || project.scriptText).trim());
    if (mode === "automatic") {
      if (!text) {
        setStatus("Write a short concept first.");
        return;
      }
      setBusy(true);
      setStatus("");
      const saved = await fetch("/api/script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, text, name: "concept.txt", storyMode: "automatic" }),
      });
      const json = (await saved.json().catch(() => ({}))) as { project?: Project; error?: string };
      if (!json.project) {
        setStatus(json.error || "Couldn't save that concept.");
        setBusy(false);
        return;
      }
      remember(json.project);
      writeDraft(json.project.id, "");
      await patchProject({ workflowStep: "setup" });
      setStatus("");
      setBusy(false);
      return;
    }
    if (!text && !uploaded) {
      setStatus("Paste or upload a script first.");
      return;
    }
    setBusy(true);
    setStatus("Reading the document…");
    const source = text || project.scriptSource || project.scriptText;
    const saved = await fetch("/api/script/structure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: project.id,
        text: source,
        name: uploaded && !text ? project.scriptName : "pasted-script.txt",
        storyMode: "manual",
      }),
    });
    const json = (await saved.json().catch(() => ({}))) as { project?: Project; error?: string };
    if (!json.project) {
      setStatus(json.error || "Couldn't read that document.");
      setBusy(false);
      return;
    }
    remember(json.project);
    writeDraft(json.project.id, "");
    setStatus("");
    setBusy(false);
  }

  async function saveStructure(text: string, next: "script" | "setup") {
    const current = projectRef.current;
    if (!current || busy) return;
    const screenplay = text.trim();
    if (!screenplay) {
      setStatus("The structure is empty.");
      return;
    }
    setBusy(true);
    setStatus("");
    const saved = await fetch("/api/script", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: current.id, text: screenplay, name: current.scriptName || "pasted-script.txt", quoteDialogue: true }),
    });
    const json = (await saved.json().catch(() => ({}))) as { project?: Project; error?: string };
    if (!json.project) {
      setStatus(json.error || "Couldn't save that structure.");
      setBusy(false);
      return;
    }
    remember(json.project);
    if (next === "script") {
      await patchProject({ workflowStep: "script" });
      setBusy(false);
      return;
    }
    const roster = await fetch("/api/cast-roster", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: current.id }),
    });
    const found = (await roster.json()) as { project?: Project; error?: string };
    if (found.project) remember(found.project);
    else {
      setStatus(found.error || "Couldn't read the characters.");
      await patchProject({ workflowStep: "setup" });
    }
    setBusy(false);
  }

  async function clearScriptFile() {
    if (!project || busy) return;
    setBusy(true);
    await patchProject({ clearScript: true });
    setScriptDraft("");
    setBusy(false);
  }

  async function continueFromSetup() {
    const current = projectRef.current;
    if (!current || busy) return;
    const seconds = current.targetDurationSeconds || 15;
    if (current.song) await patchProject({ workflowStep: "setup" });
    else await patchProject({ targetDurationSeconds: seconds, workflowStep: "setup" });
    await run("plan");
  }

  async function continueFromSongLooks() {
    if (!project || busy) return;
    setBusy(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setPane("studio");
      const json = await requestCastLooks(project.id, controller.signal, true);
      if (json.project) {
        remember(json.project);
        const missing = missingCastLooks(json.project);
        setStatus(missing.length ? `Couldn't load ${missing.map((character) => character.name).join(", ")}.` : "");
      } else {
        setStatus(json.error || "Couldn't cast those characters.");
      }
    } catch (error) {
      if ((error as Error).name === "AbortError") setStatus("Stopped.");
      else setStatus(error instanceof Error ? error.message : "Couldn't cast those characters.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  }

  async function reviseCastLook(characterId: string, notes: string) {
    if (!project || busy) return;
    setBusy(true);
    abortRef.current?.abort();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/cast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, characterId, notes }),
        signal: controller.signal,
      });
      const json = (await res.json()) as { project?: Project; error?: string };
      if (json.project) {
        remember(json.project);
        setStatus("");
      } else {
        setStatus(json.error || "Couldn't update that look.");
      }
    } catch (error) {
      if ((error as Error).name === "AbortError") setStatus("Stopped.");
      else setStatus(error instanceof Error ? error.message : "Couldn't update that look.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  }

  async function continueFromCast(descriptions?: Array<{ id: string; description: string }>) {
    if (!project || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/cast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: project.id, confirm: true, descriptions }),
      });
      const json = (await res.json()) as { project?: Project; error?: string };
      if (json.project) remember(json.project);
      else {
        setStatus(json.error || "Couldn't save those looks.");
        setBusy(false);
        return;
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Couldn't save those looks.");
      setBusy(false);
      return;
    }
    setBusy(false);
    await beginProduce();
  }

  async function submitVideoEdit(input: { mode: VideoEditMode; start: number; end: number; note: string; characters?: string[]; outputSeconds?: number; referenceFragment?: boolean }) {
    const current = projectRef.current;
    if (!current) return;
    setEditBusy(true);
    setEditError("");
    try {
      const response = await fetch("/api/video-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: current.id,
          ...input,
          sourcePath: playbackSrc || projectDeliveredSrc(current),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as { error?: string; project?: Project };
      if (json.project && projectRef.current?.id === current.id) remember(json.project);
      if (!response.ok) setEditError(json.error || "Couldn't start that edit.");
      else {
        setFolderId(current.id);
        setLibraryZone("videos");
        setPane("library");
        setSidebarOpen(false);
        void refreshWorkflowMinutes();
      }
    } catch {
      setEditError("Couldn't start that edit.");
    } finally {
      setEditBusy(false);
    }
  }

  async function beginProduce() {
    const current = projectRef.current;
    if (!current) return;
    setLibraryZone("videos");
    setPane("library");
    await run("produce");
  }

  function applySettings(patch: { style?: VisualStyle; aspectRatio?: AspectRatio; targetDurationSeconds?: number; dialogueLanguage?: DialogueLanguage; videoModel?: VideoModel }) {
    const current = projectRef.current;
    if (!current) return;
    const next = { ...current, ...patch };
    remember(next);
    if (settingsTimer.current) clearTimeout(settingsTimer.current);
    settingsTimer.current = setTimeout(() => {
      settingsTimer.current = null;
      void persistLatestSettings();
    }, 160);
  }

  function changeStyle(style: VisualStyle) {
    if (projectRef.current?.style === style) return;
    applySettings({ style });
  }

  function changeLanguage(dialogueLanguage: DialogueLanguage) {
    if ((projectRef.current?.dialogueLanguage || "english") === dialogueLanguage) return;
    applySettings({ dialogueLanguage });
  }

  function changeAspect(aspectRatio: AspectRatio) {
    if (projectRef.current?.aspectRatio === aspectRatio) return;
    applySettings({ aspectRatio });
  }

  function changeVideoModel(videoModel: VideoModel) {
    if ((projectRef.current?.videoModel || "seedance-2.5") === videoModel) return;
    applySettings({ videoModel });
  }

  function changeDuration(seconds: number) {
    const next = clampTotalDuration(seconds);
    if (projectRef.current?.targetDurationSeconds === next) return;
    applySettings({ targetDurationSeconds: next });
  }

  async function logout() {
    document.cookie = "cf-signed-out=1; Path=/; Max-Age=2592000; SameSite=Lax";
    try {
      await createClient().auth.signOut();
    } catch {
      // The session is already gone. Still leave the studio.
    }
    window.location.replace("/");
  }

  async function enableReadyNotify() {
    if (typeof Notification === "undefined") {
      setNotifyHint("Notifications are not supported in this browser.");
      return;
    }
    await registerNotifyWorker();
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      notifyReadyRef.current = false;
      setNotifyReady(false);
      setNotifyHint("Allow notifications in your browser to get pinged when the video is ready.");
      return;
    }
    notifyReadyRef.current = true;
    setNotifyReady(true);
    setNotifyHint("We'll notify you when the video is ready.");
  }

  const history = useMemo(() => historyFromProjects(projects), [projects]);
  const openFolder = useMemo(() => projects.find((item) => item.id === folderId) || null, [projects, folderId]);
  const folderVideos = useMemo(() => (openFolder ? folderItems(openFolder) : []), [openFolder]);
  const folderGenerating = useMemo<LibraryGenerating[]>(() => {
    if (!openFolder || !videoEditLive(openFolder) || !openFolder.videoEdit) return [];
    const job = openFolder.videoEdit;
    const scene = job.mode === "add";
    const number = (openFolder.clips || []).filter((clip) => (clip.kind === "scene") === scene).length + 1;
    const title = scene ? `New scene ${number}` : `Edit ${number}`;
    const seconds = scene ? job.outputSeconds || 8 : Math.max(4, Math.round((job.end || 0) - (job.start || 0)));
    const kind = scene ? "scene" : "edit";
    return [{ projectId: openFolder.id, title, duration: seconds, label: "Generating...", kind }];
  }, [openFolder]);
  const drafts = useMemo<LibraryDraft[]>(
    () =>
      projects
        .filter(isDraftProject)
        .map((item) => ({
          id: item.id,
          title: item.title || "Untitled video",
          kind: draftKind(item),
          step: draftStepLabel(item),
          updatedAt: item.updatedAt || item.createdAt,
        }))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [projects],
  );

  async function removeFolder(projectId: string) {
    const target = projects.find((item) => item.id === projectId);
    if (target?.ownerId && profile?.id && target.ownerId !== profile.id) {
      setStatus("Couldn't delete that folder. Only the owner can.");
      throw new Error("Couldn't delete that folder. Only the owner can.");
    }
    const res = await fetch(`/api/projects?id=${encodeURIComponent(projectId)}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      const message = json.error || "Couldn't delete that folder.";
      setStatus(message);
      throw new Error(message);
    }
    writeDraft(projectId, "");
    setGeneratingIds((current) => current.filter((id) => id !== projectId));
    const rest = projects.filter((item) => item.id !== projectId);
    setProjects(rest);
    if (folderId === projectId) setFolderId("");
    if (projectRef.current?.id !== projectId) {
      setStatus("");
      return;
    }
    const next = rest[0];
    if (next) {
      projectRef.current = next;
      setProject(next);
      setScriptDraft(next.scriptText || "");
      setStatus("");
      return;
    }
    const created = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ style: "pixar" }),
    });
    const fresh = (await created.json().catch(() => null)) as Project | null;
    if (fresh?.id) {
      projectRef.current = fresh;
      setProjects([fresh]);
      setProject(fresh);
      setScriptDraft("");
    }
    setStatus("");
  }

  function leaveStudio(zone: LibraryZone) {
    const current = projectRef.current;
    const next = zone === "videos" && current && isDraftProject(current) ? "drafts" : zone;
    if (next === "videos" && current && projectDeliveredSrc(current)) setFolderId(current.id);
    else setFolderId("");
    setLibraryZone(next);
    setPane("library");
    setSidebarOpen(false);
  }
  const generating = useMemo(
    () =>
      projects
        .filter((item) => !projectDeliveredSrc(item))
        .filter((item) => generatingIds.includes(item.id) || projectIsGenerating(item))
        .map((item) => ({
          projectId: item.id,
          title: item.title || "Untitled video",
          duration: item.targetDurationSeconds || item.batches.reduce((sum, batch) => sum + (batch.duration || 0), 0) || 15,
          aspectRatio: item.aspectRatio,
        })),
    [projects, generatingIds],
  );
  const credits = profile?.credits ?? 0;

  useEffect(() => {
    const current = projectRef.current;
    if (!current) return;
    const marked = generatingIds.includes(current.id);
    if (current.workflowStep !== "produce" && !marked) return;
    if (projectDeliveredSrc(current)) {
      if (openedGenerating.current === current.id) openedGenerating.current = "";
      return;
    }
    const active = generatingIds.includes(current.id) || projectIsGenerating(current);
    if (!active) {
      if (openedGenerating.current === current.id) openedGenerating.current = "";
      return;
    }
    setPane("library");
    if (openedGenerating.current === current.id) return;
    openedGenerating.current = current.id;
    setLibraryZone("videos");
  }, [generatingIds, project?.id, project?.workflowStep, project?.joinedVideoPublicPath, project?.batches]);

  panelRef.current = panel;

  function closePanel() {
    if (new URLSearchParams(window.location.search).get("panel")) {
      window.history.back();
      return;
    }
    setPanel(null);
  }

  useEffect(() => {
    if (!project) return;
    const here = `${window.location.pathname}${window.location.search}`;
    const target = viewUrl({
      pane,
      projectId: project.id,
      step: project.workflowStep || "script",
      zone: libraryZone,
      panel,
      folderId,
    });
    if (!urlReadyRef.current) {
      urlReadyRef.current = true;
      const params = new URLSearchParams(window.location.search);
      const open = params.get("panel");
      let syncing = false;
      if ((open === "account" || open === "membership" || open === "credits") && open !== panel) {
        setPanel(open);
        syncing = true;
      }
      if (!params.get("p")) {
        const zone = zoneFromSearch(params);
        const folder = params.get("folder") || "";
        if (zone !== libraryZone) {
          setLibraryZone(zone);
          syncing = true;
        }
        if (folder !== folderId) {
          setFolderId(folder);
          syncing = true;
        }
      }
      if (syncing) return;
      if (target !== here) window.history.replaceState(null, "", target);
      return;
    }
    const replace = poppingRef.current;
    poppingRef.current = false;
    if (target === here) return;
    if (replace) window.history.replaceState(null, "", target);
    else window.history.pushState(null, "", target);
  }, [pane, project?.id, project?.workflowStep, libraryZone, panel, folderId]);

  useEffect(() => {
    function onPopState() {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("p");
      const open = params.get("panel");
      poppingRef.current = true;
      window.setTimeout(() => {
        poppingRef.current = false;
      }, 2000);
      setPanel(open === "account" || open === "membership" || open === "credits" ? open : null);
      setLibraryZone(zoneFromSearch(params));
      setFolderId(params.get("folder") || "");
      const found = id ? projectsRef.current.find((item) => item.id === id) : undefined;
      if (!found) {
        setPane("library");
        return;
      }
      if (projectRef.current?.id !== found.id) {
        void selectProject(found);
        return;
      }
      setPane("studio");
      const wanted = params.get("step") as WorkflowStep | null;
      if (wanted && wanted !== (projectRef.current.workflowStep || "script")) void goToStep(wanted, true);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  if (!project) {
    return <div className="grid h-screen place-items-center text-[var(--muted)]">Loading…</div>;
  }

  const step = (project.workflowStep === "review" ? "cast" : project.workflowStep) || "script";
  const taskLabel =
    task?.kind === "plan"
      ? "Reading the story, then building the scenes… you can refresh, it keeps going."
      : task?.kind === "cast"
        ? "Casting characters… you can refresh, it keeps going."
        : "";
  const charactersSlots = slotsOf(project, "character");
  const products = slotsOf(project, "product");
  const locations = slotsOf(project, "location");
  const logos = slotsOf(project, "logo");
  const allSlots = [...charactersSlots, ...products, ...locations, ...logos];
  function downloadNameFor(item: { projectId: string; title: string; badge?: string }) {
    const projectTitle = projects.find((entry) => entry.id === item.projectId)?.title || item.title;
    const label = item.badge === "Folder" || item.badge === "Video" ? "" : item.title;
    return videoDownloadName(projectTitle, label);
  }

  return (
    <div className="library-shell relative flex h-dvh overflow-hidden" data-style={project.style}>
      {pane === "library" ? (
        <LibraryShell
          zone={libraryZone}
          videos={history}
          drafts={drafts}
          generating={generating}
          credits={credits}
          profile={profile}
          error={status && !busy && /couldn't|failed|error|stopped|request failed/i.test(status) ? status : ""}
          onZone={(next) => {
            setLibraryZone(next);
            setFolderId("");
          }}
          folder={
            folderId && libraryZone === "videos"
              ? {
                  projectId: folderId,
                  title: openFolder?.title || "Project",
                  videos: folderVideos,
                  generating: folderGenerating,
                  error: openFolder?.videoEdit?.status === "error" ? openFolder.videoEdit.error || "" : "",
                }
              : null
          }
          onDeleteFolder={(projectId) => removeFolder(projectId)}
          onFolderBack={() => setFolderId("")}
          onOpenDraft={(projectId) => {
            const found = projects.find((entry) => entry.id === projectId);
            if (found) void selectProject(found);
          }}
          onPlay={(item) => {
            if (!folderId && item.badge === "Folder") {
              setFolderId(item.projectId);
              setLibraryZone("videos");
              return;
            }
            setExpanded({
              src: assetSrc(item.src),
              poster: item.poster ? assetSrc(item.poster) : undefined,
              label: item.title,
              downloadName: downloadNameFor(item),
            });
          }}
          onEdit={(item) => {
            if (!folderId && item.badge === "Folder") {
              setFolderId(item.projectId);
              setLibraryZone("videos");
              return;
            }
            const found = projects.find((entry) => entry.id === item.projectId);
            if (found) void selectProject(found, item.src);
          }}
          onCreate={() => void createNew()}
          onCreateSong={() => void createSong()}
          onOpenStory={(next) => {
            remember(next);
            setScriptDraft(next.scriptText || "");
            setStatus("");
            setPane("studio");
            setSidebarOpen(false);
          }}
          createLocked={generating.length >= MAX_CONCURRENT_RENDERS}
          createNotice={RENDER_WAIT_MESSAGE}
          onAccount={() => setPanel("account")}
          onMembership={() => setPanel("membership")}
          onCredits={() => setPanel("credits")}
          onLogout={() => void logout()}
          resolveSrc={assetSrc}
          downloadName={downloadNameFor}
        />
      ) : (
      <div className="studio-dark relative flex min-h-0 min-w-0 flex-1">
      {sidebarOpen ? (
        <button
          type="button"
          className="no-press fixed inset-0 z-30 bg-black/60 md:hidden"
          aria-label="Close menu"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-[var(--cf-line)] bg-[rgba(255,255,255,0.86)] backdrop-blur-xl transition-transform duration-300 md:static md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-4">
          <Brand tone="accent" />
          <button type="button" className="no-press rounded-xl px-2 py-1 text-sm text-[var(--cf-muted)] md:hidden" onClick={() => setSidebarOpen(false)}>
            Close
          </button>
        </div>

        <div className="flex flex-col gap-2 px-3">
          <button
            type="button"
            onClick={() => void createNew()}
            disabled={generating.length >= MAX_CONCURRENT_RENDERS}
            className="btn-primary cf-create flex min-h-11 w-full items-center gap-3 rounded-xl bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] px-3 text-sm font-semibold text-white shadow-[0_10px_28px_rgba(61,90,254,0.32)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="cf-plus">
              <PlusIcon />
            </span>
            Create a video
          </button>
          <button
            type="button"
            onClick={() => void createSong()}
            disabled={generating.length >= MAX_CONCURRENT_RENDERS}
            className={`no-press flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
              step === "song" || project.song
                ? "border-[#3d5afe]/40 bg-[linear-gradient(135deg,rgba(61,90,254,0.2),rgba(61,90,254,0.12))] text-[var(--cf-ink)] shadow-[0_0_24px_rgba(61,90,254,0.16)]"
                : "border-black/[0.08] bg-black/[0.04] text-[var(--cf-ink)] hover:bg-black/[0.06]"
            }`}
          >
            <SongNavIcon />
            Create a suno video
          </button>
          {generating.length >= MAX_CONCURRENT_RENDERS ? (
            <p className="rounded-xl border border-[#3d5afe]/40 bg-[#3d5afe]/10 px-3 py-2 text-xs text-[#2a3fcf]">{RENDER_WAIT_MESSAGE}</p>
          ) : null}
        </div>

        <nav className="mt-4 flex min-h-0 flex-1 flex-col gap-1 border-t border-[var(--cf-line)] px-3 pt-3" aria-label="Studio">
          <button
            type="button"
            onClick={() => leaveStudio("videos")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            <VideosIcon />
            Your videos
          </button>
          <button
            type="button"
            onClick={() => leaveStudio("products")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            <ProductNavIcon />
            Products
          </button>
          <button
            type="button"
            onClick={() => leaveStudio("stories")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            <StoryNavIcon />
            Stories
          </button>
          <button
            type="button"
            onClick={() => leaveStudio("clone")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            <CloneNavIcon />
            Clone
          </button>
          <button
            type="button"
            onClick={() => leaveStudio("drafts")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            <DraftNavIcon />
            Drafts
          </button>
          <button
            type="button"
            onClick={() => leaveStudio("teams")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            <TeamsNavIcon />
            Teams
          </button>
        </nav>

        <div className="px-3 pb-2">
          <SidebarApiKeys />
          <CreditsWidget credits={credits} onBuy={() => setPanel("credits")} />
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => setPanel("account")}
            className="no-press flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-black/[0.04]"
          >
            <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-black/[0.06] text-sm">
              {profile?.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profile.avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                (profile?.displayName || "A").slice(0, 1).toUpperCase()
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{profile?.displayName || "Your account"}</span>
              <span className="block truncate text-[11px] text-[var(--cf-muted)]">{profile?.email || "Account"}</span>
            </span>
          </button>
        </div>
      </aside>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--cf-bg)]">
        <header className="sticky top-0 z-20 border-b border-[var(--cf-line)] bg-[#f7f8fa] px-3 py-4 md:px-6">
          <div className="pointer-events-none absolute -top-16 left-10 h-40 w-80 rounded-full bg-[radial-gradient(circle,rgba(61,90,254,0.22),transparent_68%)] blur-3xl" />
          <div className="relative flex items-center gap-2 md:gap-3">
            <button type="button" className="no-press grid size-11 shrink-0 place-items-center rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] md:hidden" aria-label="Open menu" onClick={() => setSidebarOpen(true)}>
              <MenuIcon />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="display truncate text-2xl leading-none font-semibold tracking-[-0.045em] md:text-[32px]">{project.title}</h2>
            </div>
            {stepIndex(project, step) >= 1 && isDraftProject(project) ? (
              <button
                type="button"
                disabled={working}
                onClick={() => leaveStudio("drafts")}
                className="no-press shrink-0 rounded-xl border border-black/10 bg-black/[0.04] px-2.5 py-2 text-xs hover:bg-black/[0.06] disabled:opacity-40 sm:px-3 sm:text-sm"
              >
                Save to drafts
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => leaveStudio("videos")}
              className="no-press shrink-0 rounded-xl border border-[var(--cf-line)] bg-[var(--cf-surface)] px-2.5 py-2 text-xs hover:bg-black/[0.04] sm:px-3 sm:text-sm"
            >
              <span className="sm:hidden">Library</span>
              <span className="hidden sm:inline">Your videos</span>
            </button>
          </div>
        </header>
            <StepBar
              steps={stepsFor(project)}
              current={step}
              locked={working || (!projectDeliveredSrc(project) && projectIsGenerating(project))}
              onJump={(target) => void goToStep(target)}
            />
            {payOpen && project ? (
              <WhopPay
                projectId={project.id}
                email={profile?.email}
                onClose={() => setPayOpen(false)}
                onPaid={(next) => {
                  remember(next);
                  setPayOpen(false);
                  setLibraryZone("videos");
                  setPane("library");
                  void run("produce");
                }}
              />
            ) : null}
            <div className="scroll-thin relative mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-y-auto overscroll-y-contain px-3 pb-24 md:px-6">
          {status === "Reading the document…" ? (
            <div className="absolute inset-0 z-10 grid place-items-center bg-[var(--bg)]/75 p-6">
              <div className="w-full max-w-sm rounded-3xl border border-[var(--line)] bg-white px-6 py-8 text-center shadow-[0_12px_40px_rgba(28,25,23,0.08)]">
                <div className="relative mx-auto grid size-16 place-items-center" aria-hidden="true">
                  <span className="absolute inset-0 rounded-full border border-black/[0.08]" />
                  <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-[#3d5afe] border-r-[#5b6cff] [animation-duration:1.1s]" />
                  <span className="size-2.5 rounded-full bg-[#3d5afe] shadow-[0_0_18px_rgba(61,90,254,0.85)]" />
                </div>
                <p className="display mt-5 text-2xl">Building the structure</p>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Reading your file and building the video structure.</p>
                <p className="mt-1 text-sm text-[var(--ink)]">This takes about 2 minutes, depending on the file size.</p>
                <div className="relative mx-auto mt-5 h-1 w-40 overflow-hidden rounded-full bg-black/[0.06]">
                  <span className="story-sweep absolute inset-y-0 left-0 w-16 rounded-full bg-[linear-gradient(90deg,#3d5afe,#5b6cff)]" />
                </div>
              </div>
            </div>
          ) : null}
          {working && step === "setup" ? (
            <div className="absolute inset-0 z-10 grid place-items-center bg-[var(--bg)]/75 p-6">
              <div className="w-full max-w-sm rounded-3xl border border-[var(--line)] bg-white px-6 py-8 text-center shadow-[0_12px_40px_rgba(28,25,23,0.08)]">
                <div className="relative mx-auto grid size-16 place-items-center" aria-hidden="true">
                  <span className="absolute inset-0 rounded-full border border-black/[0.08]" />
                  <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-[#3d5afe] border-r-[#5b6cff] [animation-duration:1.1s]" />
                  <span className="size-2.5 rounded-full bg-[#3d5afe] shadow-[0_0_18px_rgba(61,90,254,0.85)]" />
                </div>
                <p className="display mt-5 text-2xl">Fitting the story</p>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                  {project.song
                    ? "The story is read once. The scenes follow the song."
                    : "The story is read once. Then the scenes are built."}
                </p>
                <p className="mt-1 text-sm text-[var(--ink)]">This takes up to a minute.</p>
                <div className="relative mx-auto mt-5 h-1 w-40 overflow-hidden rounded-full bg-black/[0.06]">
                  <span className="story-sweep absolute inset-y-0 left-0 w-16 rounded-full bg-[linear-gradient(90deg,#3d5afe,#5b6cff)]" />
                </div>
              </div>
            </div>
          ) : null}
          {step === "script" ? (
            <ScriptStep
              key={project.id}
              scriptName={project.scriptName}
              fileAttached={isFileScript(project.scriptName)}
              value={scriptDraft}
              busy={working}
              textareaRef={textareaRef}
              onChange={setScriptDraft}
              onPickFile={() => fileRef.current?.click()}
              onClearFile={() => void clearScriptFile()}
              initialMode={project.storyMode}
              onContinue={(mode) => void continueFromScript(mode)}
              reading={status === "Reading the document…"}
            />
          ) : null}

          {step === "structure" ? (
            <StructureStep
              key={project.id}
              value={project.scriptText === "1" ? "" : project.scriptText}
              recommendedSeconds={project.recommendedDurationSeconds}
              busy={working}
              onBack={(text) => void saveStructure(text, "script")}
              onContinue={(text) => void saveStructure(text, "setup")}
              onDraft={(text) => {
                structureDraftRef.current = text;
              }}
            />
          ) : null}

          {step === "song" ? (
            <SongStep
              key={project.id}
              songName={project.song?.fileName || ""}
              songAttached={Boolean(project.song)}
              durationSeconds={project.song?.durationSeconds}
              brief={project.song?.productBrief || ""}
              songBrief={project.song?.brief || ""}
              songBriefName={project.song?.briefName || ""}
              beats={project.song?.beats || []}
              onUploadBrief={(file) => void onUploadSongBrief(file)}
              projectId={project.id}
              selectedProductIds={products.map((slot) => slot.savedProductId || "").filter(Boolean)}
              busy={working}
              uploadingName={songUploadName}
              onPickSong={() => songRef.current?.click()}
              onClearSong={() => void patchProject({ clearSong: true })}
              onProductsChanged={(next) => remember(next)}
              onOpenProducts={() => leaveStudio("products")}
              onUseScript={() => void (project.song ? clearScriptFile() : patchProject({ workflowStep: "script" }))}
              onContinue={(brief, songBrief) => void continueFromSong(brief, "voiceover", songBrief)}
            />
          ) : null}

          {step === "setup" ? (
            <SetupStep
              project={project}
              characters={charactersSlots}
              products={products}
              locations={locations}
              logos={logos}
              busy={working}
              onBack={() => void patchProject({ workflowStep: project.song ? "song" : project.storyMode === "automatic" || !project.scriptSource ? "script" : "structure" })}
              onStyle={changeStyle}
              onLanguage={changeLanguage}
              onAspect={changeAspect}
              onVideoModel={changeVideoModel}
              onDuration={(seconds) => void changeDuration(seconds)}
              onPickSlot={(slot) => pickRef(slot)}
              onClearSlot={(slot) => void onClearRef(slot)}
              uploadingSlotId={uploadingSlotId}
              castOptions={project.song ? [] : project.scriptCast || []}
              onLabelSlot={(slot, label) => void onLabelRef(slot, label)}
              onLookSlot={(slot, look) => void onLookRef(slot, look)}
              onProductsChanged={(next) => remember(next)}
              onOpenProducts={() => leaveStudio("products")}
              onContinue={() => void continueFromSetup()}
            />
          ) : null}

          {step === "cast" && project.song && missingCastLooks(project).length > 0 && !working ? (
            <SongLookStep
              pairs={songLookPairs(project)}
              busy={working}
              uploadingSlotId={uploadingSlotId}
              onBack={() => void patchProject({ workflowStep: "setup" })}
              onPick={(slot, name) => pickRef(slot, name)}
              onClear={(slot) => void onClearRef(slot)}
              onLabel={(slot, label) => onLabelRef(slot, label)}
              onLook={(slot, look) => onLookRef(slot, look)}
              onContinue={() => void continueFromSongLooks()}
            />
          ) : null}

          {step === "cast" && !(project.song && missingCastLooks(project).length > 0 && !working) ? (
            <CastStep
              characters={project.characters.filter((character) => !character.isExtra && !isUnseenVoice(character))}
              busy={working}
              creditCost={generationCreditCost(project)}
              credits={credits}
              wordsOnly={realisticProseCast(project)}
              wordsFor={realisticSongCast(project) ? (character) => Boolean(character.wordsOnly) : undefined}
              onBack={() => void patchProject({ workflowStep: "setup" })}
              onRevise={(characterId, notes) => void reviseCastLook(characterId, notes)}
              onCreateLooks={() => startCastLooks(true)}
              onContinue={(descriptions) => void continueFromCast(descriptions)}
            />
          ) : null}

          {step === "produce" ? (
            <ProduceStep
              project={project}
              source={playbackSrc}
              busy={working || generatingIds.includes(project.id)}
              status={status}
              creditCost={generationCreditCost(project)}
              credits={credits}
              notifyReady={notifyReady}
              notifyHint={notifyHint}
              onNotifyMe={() => void enableReadyNotify()}
              onGenerate={() => void beginProduce()}
              onExpand={(item) => setExpanded(item)}
              edit={{
                characters: project.characters.filter((character) => character.name.trim() && !character.isExtra).map((character) => character.name.trim()),
                busy: editBusy || videoEditLive(project),
                message: "",
                error: editError || (project.videoEdit?.status === "error" ? project.videoEdit.error || "" : ""),
                projectId: project.id,
                onSubmit: (input) => void submitVideoEdit(input),
              }}
            />
          ) : null}

          {taskLabel ? <p className="mt-4 text-sm text-[var(--muted)]">{taskLabel}</p> : null}
          {!working && status && step !== "produce" ? <p className="mt-4 text-sm text-[var(--danger)]">{status}</p> : null}
        </div>
      </section>
      </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.doc,.docx"
        disabled={Boolean(scriptDraft.trim())}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file && !scriptDraft.trim()) void onUploadScript(file);
          event.target.value = "";
        }}
      />
      <input
        ref={songRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void onUploadSong(file);
          event.target.value = "";
        }}
      />
      {products.map((slot) => (
        <input
          key={`use-${slot.id}`}
          ref={(node) => {
            useVideoInputs.current[slot.id] = node;
          }}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void onUploadUseVideo(slot, file);
            event.target.value = "";
          }}
        />
      ))}
      {allSlots.map((slot) => (
        <input
          key={slot.id}
          ref={(node) => {
            refInputs.current[slot.id] = node;
          }}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void onUploadRef(slot, file);
            event.target.value = "";
          }}
        />
      ))}

      {panel === "membership" ? <MembershipPanel onClose={closePanel} /> : null}
      <KieKeyGate />

      {lengthNotice ? (
        <div className="studio-dark fixed inset-0 z-50 grid place-items-center bg-black/60 p-3">
          <div className="w-full max-w-md rounded-3xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-5 shadow-2xl">
            <h3 className="display text-2xl">This script is too long</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--cf-ink)]">These lines need more time than this length. Change the structure yourself, or let the AI fit the whole story into it.</p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  dismissedLengthNotice.current = lengthNotice;
                  setLengthNotice("");
                  void patchProject({ workflowStep: "structure" });
                }}
                className="btn-secondary rounded-xl px-5 py-2.5 text-sm font-medium"
              >
                Manually change it
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissedLengthNotice.current = lengthNotice;
                  setLengthNotice("");
                  void run("plan", { fitToDuration: true });
                }}
                className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white"
              >
                Let AI adapt it
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {panel === "credits" ? (
        <div className="studio-dark fixed inset-0 z-50 grid place-items-center bg-black/60 p-3">
          <div className="max-h-[min(92vh,760px)] w-full max-w-md overflow-y-auto rounded-3xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">Membership</p>
                <h3 className="display mt-1 text-2xl">The workflow</h3>
              </div>
              <button type="button" onClick={closePanel} className="text-sm text-[var(--muted)]">
                Close
              </button>
            </div>
            <CreditsShop />
            <p className="mt-4 text-center text-xs text-[var(--muted)]">
              Payments follow the <a href="/terms" className="text-[#3d5afe]">Terms</a>.
            </p>
          </div>
        </div>
      ) : null}

      {panel === "account" ? (
        <div className="studio-dark fixed inset-0 z-50 grid place-items-center bg-black/60 p-3">
          <div className="max-h-[min(92vh,760px)] w-full max-w-md overflow-y-auto rounded-3xl border border-[var(--cf-line)] bg-[var(--cf-surface)] p-5 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">Account</p>
                <h3 className="display mt-1 text-2xl">{profile?.displayName || "Account"}</h3>
                <p className="text-sm text-[var(--muted)]">{profile?.email}</p>
              </div>
              <button type="button" onClick={closePanel} className="text-sm text-[var(--muted)]">
                Close
              </button>
            </div>
            <dl className="mt-5 space-y-3 text-sm">
              <KieKeyCard />
              <div className="rounded-2xl border border-[var(--line)] p-3">
                <p className="px-1 text-[11px] uppercase tracking-[0.16em] text-[var(--muted)]">Membership</p>
                <div className="mt-2">
                  <CreditsShop />
                </div>
              </div>
            </dl>
            <button type="button" onClick={() => void logout()} className="mt-5 w-full rounded-2xl border border-[var(--line)] px-4 py-2.5 text-sm">
              Sign out
            </button>
            <p className="mt-4 text-center text-xs text-[var(--muted)]">
              <a href="/privacy" className="hover:text-[var(--cf-ink)]">Privacy</a>
              <span className="px-2">·</span>
              <a href="/terms" className="hover:text-[var(--cf-ink)]">Terms</a>
              <span className="px-2">·</span>
              <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-[var(--cf-ink)]">{CONTACT_EMAIL}</a>
            </p>
          </div>
        </div>
      ) : null}

      {expanded ? (
        <div
          className="no-press fixed inset-0 z-50 grid place-items-center bg-black/90 p-3 sm:p-8"
          onClick={() => setExpanded(null)}
        >
          <div className="theater-in flex max-h-full w-full max-w-5xl flex-col items-center gap-4" onClick={(event) => event.stopPropagation()}>
            {expanded.label ? <p className="display w-full truncate text-center text-2xl text-white">{expanded.label}</p> : null}
            <video
              src={expanded.src}
              poster={expanded.poster}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="max-h-[min(72vh,860px)] w-full rounded-2xl bg-black object-contain"
            />
            <div className="flex w-full flex-col items-center gap-2 sm:flex-row sm:justify-center sm:gap-3">
              <a
                href={downloadHref(expanded.src, expanded.downloadName || "video.mp4")}
                download={expanded.downloadName || "video.mp4"}
                className="btn-primary inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-medium text-[#111110] sm:w-auto"
              >
                <DownloadIcon />
                Download video
              </a>
              <button
                type="button"
                onClick={() => setExpanded(null)}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-medium text-white sm:w-auto"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StepBar({
  steps,
  current,
  locked,
  onJump,
}: {
  steps: Array<{ id: WorkflowStep; label: string }>;
  current: WorkflowStep;
  locked?: boolean;
  onJump?: (step: WorkflowStep) => void;
}) {
  const index = steps.findIndex((item) => item.id === current);
  return (
    <ol className="mx-auto mb-3 flex w-full max-w-4xl items-center gap-1 overflow-x-auto px-3 md:gap-1.5 md:px-6">
      {steps.map((item, i) => {
        const active = i === index;
        const done = i < index;
        const content = (
          <>
            <span
              className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-medium ${
                active
                  ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white shadow-[0_0_16px_rgba(61,90,254,0.45)]"
                  : done
                    ? "bg-[var(--accent)] text-white"
                    : "bg-black/[0.06] text-[var(--cf-muted)]"
              }`}
            >
              {i + 1}
            </span>
            <span className={`truncate text-[10px] font-medium sm:text-[11px] ${active ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}>{item.label}</span>
          </>
        );
        return (
          <li key={item.id} className="flex min-w-0 flex-1 items-center gap-1.5">
            {done && onJump ? (
              <button
                type="button"
                disabled={locked}
                onClick={() => onJump(item.id)}
                title={`Back to ${item.label}`}
                className="flex min-w-0 items-center gap-1.5 rounded-full hover:opacity-75 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {content}
              </button>
            ) : (
              content
            )}
            {i < steps.length - 1 ? <span className={`hidden h-px flex-1 sm:block ${done ? "bg-[linear-gradient(90deg,#3d5afe,#5b6cff)]" : "bg-black/[0.06]"}`} /> : null}
          </li>
        );
      })}
    </ol>
  );
}


function ScriptStep({
  scriptName,
  fileAttached,
  value,
  busy,
  textareaRef,
  onChange,
  onPickFile,
  onClearFile,
  onContinue,
  reading,
  initialMode,
}: {
  scriptName: string;
  fileAttached: boolean;
  value: string;
  busy: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  onPickFile: () => void;
  onClearFile: () => void;
  onContinue: (mode: "manual" | "automatic") => void;
  reading?: boolean;
  initialMode?: "manual" | "automatic";
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const [mode, setMode] = useState<"manual" | "automatic">(initialMode === "automatic" ? "automatic" : "manual");
  const infoRef = useRef<HTMLDivElement>(null);
  const automatic = mode === "automatic";
  const typing = Boolean(value.trim());
  const uploadLocked = busy || typing;
  const pasteLocked = busy || (!automatic && fileAttached);
  const canContinue = automatic ? typing : fileAttached || typing;

  useEffect(() => {
    if (!infoOpen) return;
    function close(event: MouseEvent) {
      if (infoRef.current && !infoRef.current.contains(event.target as Node)) setInfoOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [infoOpen]);

  return (
    <div className="rise-in flex flex-1 flex-col">
      <div ref={infoRef}>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="display text-3xl md:text-4xl">{automatic ? "Write a concept" : "Add the script"}</h3>
          <button
            type="button"
            aria-label="Script input info"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((open) => !open)}
            className={`grid size-7 place-items-center rounded-full text-[13px] font-semibold ${
              infoOpen
                ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white"
                : "border border-black/10 bg-black/[0.04] text-[var(--cf-muted)] hover:border-[#3d5afe]/70 hover:text-[var(--cf-ink)]"
            }`}
          >
            <InfoIcon />
          </button>
        </div>
        {infoOpen ? (
          <div className="mt-3 w-full max-w-md rounded-2xl border border-[var(--cf-line)] bg-[var(--cf-surface-2)] p-4 text-sm leading-6 shadow-[0_18px_50px_rgba(12,12,12,0.1)]">
            <p>{automatic ? "Automatic takes a short concept. The scenes are written for the length you choose." : "Manual takes the full script: upload a PDF or Word file, or type the text. Not both."}</p>
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              className="btn-secondary mt-3 rounded-full px-3 py-1.5 text-xs font-medium"
            >
              Got it
            </button>
          </div>
        ) : null}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setMode("automatic")}
          className={`rounded-xl px-3 py-2.5 text-sm font-medium ${
            automatic
              ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white"
              : "border border-black/10 bg-black/[0.04] text-[var(--cf-ink)]"
          }`}
        >
          Automatic
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setMode("manual")}
          className={`rounded-xl px-3 py-2.5 text-sm font-medium ${
            automatic
              ? "border border-black/10 bg-black/[0.04] text-[var(--cf-ink)]"
              : "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white"
          }`}
        >
          Manual
        </button>
      </div>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
        {automatic
          ? "A few ideas, not a storyboard. The length you choose is the length, and the scenes are written for it."
          : "Paste the times, the pictures, and the lines. The length you choose is the length. Those pictures and lines are fitted into it."}
      </p>
      {reading ? <p className="mt-3 text-sm text-[var(--ink)]">Reading the document and building the video structure.</p> : null}

      {automatic ? null : (
      <button
        type="button"
        onClick={onPickFile}
        disabled={uploadLocked}
        title={typing ? "Clear the typed text to upload a file." : undefined}
        className={`mt-4 flex min-h-[148px] flex-col items-center justify-center gap-1.5 rounded-[20px] border border-dashed px-5 text-center transition-colors ${
          uploadLocked
            ? "cursor-not-allowed border-black/[0.08] bg-[var(--cf-surface)] text-[var(--cf-muted)] opacity-60"
            : "border-black/10 bg-[var(--cf-surface)] hover:bg-[var(--cf-surface-2)]"
        }`}
      >
        <span className="grid size-10 place-items-center rounded-xl bg-[linear-gradient(135deg,rgba(61,90,254,0.22),rgba(61,90,254,0.16))] text-[var(--cf-ink)]">
          <ScriptIcon />
        </span>
        <span className="text-sm font-medium">{fileAttached ? scriptName : "Upload PDF or Word"}</span>
        <span className="text-xs text-[var(--muted)]">{fileAttached ? "File attached" : ".pdf, .doc, .docx"}</span>
      </button>
      )}
      {!automatic && fileAttached ? (
        <button type="button" disabled={busy} onClick={onClearFile} className="btn-secondary mt-2 self-start rounded-full px-3 py-1.5 text-xs">
          Remove file
        </button>
      ) : null}

      <label className="mt-4 text-xs font-medium text-[var(--muted)]">{automatic ? "The concept" : "or type it here"}</label>
      <textarea
        ref={textareaRef}
        value={value}
        disabled={pasteLocked}
        onChange={(event) => onChange(event.target.value)}
        placeholder={automatic ? "Who it is for, what happens, and the change. A few lines." : fileAttached ? "Remove the file to type the script instead." : "Type or paste the full script or storyboard…"}
        className="mt-1.5 min-h-[140px] max-h-[220px] w-full resize-none overflow-y-auto rounded-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] px-4 py-3 text-sm leading-6 outline-none placeholder:text-[var(--cf-muted)] disabled:cursor-not-allowed disabled:opacity-50"
      />

      <div className="mt-auto flex justify-end pt-6">
        <button
          type="button"
          disabled={busy || !canContinue}
          onClick={() => onContinue(mode)}
          className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40"
        >
          {reading ? "Reading…" : busy ? "Working…" : "Continue"}
        </button>
      </div>
    </div>
  );
}

function StructureStep({
  value,
  recommendedSeconds,
  busy,
  onBack,
  onContinue,
  onDraft,
}: {
  value: string;
  recommendedSeconds?: number;
  busy: boolean;
  onBack: (text: string) => void;
  onContinue: (text: string) => void;
  onDraft: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  const ready = Boolean(text.trim());
  useEffect(() => {
    onDraft(text);
  }, [onDraft, text]);

  return (
    <div className="rise-in flex flex-1 flex-col">
      <h3 className="display text-3xl md:text-4xl">Video structure</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Built from your document. Change any line that should be different, then continue to setup.
      </p>
      {typeof recommendedSeconds === "number" ? (
        <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-[var(--muted)]">
          <span aria-hidden="true" className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-current text-[10px] font-semibold leading-none">i</span>
          <span>Recommended duration: {recommendedClock(recommendedSeconds)}. This length is already set. You can make it shorter or longer in setup.</span>
        </p>
      ) : null}
      <textarea
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        className="mt-4 min-h-[420px] w-full flex-1 resize-y rounded-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] px-4 py-3 text-sm leading-6 outline-none disabled:opacity-60"
      />
      <div className="mt-auto flex items-center justify-between pt-6">
        <BackButton disabled={busy} onClick={() => onBack(text)} />
        <button
          type="button"
          disabled={busy || !ready}
          onClick={() => onContinue(text)}
          className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40"
        >
          {busy ? "Working…" : "Continue"}
        </button>
      </div>
    </div>
  );
}

function formatSongLength(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes <= 0) return `${total} seconds`;
  if (rest === 0) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  return `${minutes} min ${rest} sec`;
}

function SongStep({
  songName,
  songAttached,
  durationSeconds,
  brief,
  songBrief,
  songBriefName,
  beats,
  onUploadBrief,
  projectId,
  selectedProductIds,
  busy,
  uploadingName,
  onPickSong,
  onClearSong,
  onProductsChanged,
  onOpenProducts,
  onUseScript,
  onContinue,
}: {
  songName: string;
  songAttached: boolean;
  durationSeconds?: number;
  brief: string;
  songBrief: string;
  songBriefName: string;
  beats: SongBeat[];
  onUploadBrief: (file: File) => void;
  projectId: string;
  selectedProductIds: string[];
  busy: boolean;
  uploadingName: string;
  onPickSong: () => void;
  onClearSong: () => void;
  onProductsChanged: (project: Project) => void;
  onOpenProducts: () => void;
  onUseScript: () => void;
  onContinue: (brief: string, songBrief: string) => void;
}) {
  const [text, setText] = useState(brief);
  const [briefText, setBriefText] = useState(songBrief);
  const [shownBrief, setShownBrief] = useState(songBrief);
  const briefFileRef = useRef<HTMLInputElement>(null);
  const ready = songAttached;
  // A brief read from an uploaded file replaces what is in the box.
  if (songBrief !== shownBrief) {
    setShownBrief(songBrief);
    setBriefText(songBrief);
  }
  const matched = beats.length > 0 && briefText.trim() === songBrief.trim();

  return (
    <div className="rise-in flex flex-1 flex-col">
      <h3 className="display text-3xl md:text-4xl">Song video</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">Upload a Suno song. A product is optional. Characters are chosen after the scenes.</p>

      <button
        type="button"
        onClick={onPickSong}
        disabled={busy}
        className="mt-4 flex min-h-[148px] flex-col items-center justify-center gap-1.5 rounded-[20px] border border-dashed border-black/10 bg-[var(--cf-surface)] px-5 text-center hover:bg-[var(--cf-surface-2)]"
      >
        {uploadingName ? (
          <span className="size-7 animate-spin rounded-full border-2 border-black/20 border-t-[#3d5afe]" />
        ) : (
          <span className="grid size-10 place-items-center rounded-xl bg-[linear-gradient(135deg,rgba(61,90,254,0.22),rgba(61,90,254,0.16))] text-[var(--cf-ink)]">
            <SongIcon />
          </span>
        )}
        <span className="max-w-full truncate px-4 text-sm font-medium">{uploadingName ? `Uploading ${uploadingName}` : songAttached ? songName : "Upload a Suno song"}</span>
        <span className="text-xs text-[var(--muted)]">
          {uploadingName ? "Reading the song. This can take a moment." : songAttached && durationSeconds ? formatSongLength(durationSeconds) : "Up to 10 minutes · mp3, wav, m4a"}
        </span>
      </button>
      {songAttached ? (
        <button type="button" disabled={busy} onClick={onClearSong} className="btn-secondary mt-2 self-start rounded-full px-3 py-1.5 text-xs">
          Remove song
        </button>
      ) : null}

      <p className="mb-2 mt-4 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Song on screen</p>
      <Segmented
        value="voiceover"
        options={[
          { id: "voiceover", label: "Voiceover" },
          { id: "lipsync", label: "Lipsync", disabled: true, note: "Coming soon" },
        ]}
        onChange={() => undefined}
      />
      <p className="mt-2 text-xs text-[var(--muted)]">The song plays over the picture. Nobody sings and nobody mouths the words.</p>

      <p className="mb-2 mt-4 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Product</p>
      <SavedProductPicker
        projectId={projectId}
        selectedIds={selectedProductIds}
        disabled={busy}
        onChanged={onProductsChanged}
        onOpenProducts={onOpenProducts}
      />

      <label className="mt-4 text-xs font-medium text-[var(--muted)]">What is this product about?</label>
      <textarea
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        placeholder="The brand, who it is for, and what the song should show."
        className="mt-1.5 min-h-[140px] w-full resize-none rounded-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] px-4 py-3 text-sm leading-6 outline-none placeholder:text-[var(--cf-muted)]"
      />

      <div className="mt-4 flex items-end justify-between gap-3">
        <label className="text-xs font-medium text-[var(--muted)]">Brief (optional)</label>
        <button
          type="button"
          disabled={busy || !songAttached}
          onClick={() => briefFileRef.current?.click()}
          className="btn-secondary rounded-full px-3 py-1.5 text-xs disabled:opacity-40"
        >
          {songBriefName && songBrief ? `Replace ${songBriefName}` : "Upload brief"}
        </button>
      </div>
      <input
        ref={briefFileRef}
        type="file"
        accept=".txt,.md,.pdf,.doc,.docx,text/plain,application/pdf"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onUploadBrief(file);
          event.target.value = "";
        }}
      />
      <textarea
        value={briefText}
        disabled={busy}
        onChange={(event) => setBriefText(event.target.value)}
        placeholder={"Paste the video brief. Times like 0:00–0:05 are kept; without times, each beat lands where its lyric is sung."}
        className="mt-1.5 min-h-[140px] w-full resize-y rounded-[20px] border border-[var(--cf-line)] bg-[var(--cf-surface)] px-4 py-3 text-sm leading-6 outline-none placeholder:text-[var(--cf-muted)]"
      />
      {matched ? (
        <div className="mt-2 rounded-[16px] border border-[var(--cf-line)] bg-[var(--cf-surface)] px-4 py-3">
          <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Brief on the song</p>
          <ol className="mt-2 space-y-1.5">
            {beats.map((beat, index) => (
              <li key={index} className="text-xs leading-5">
                <span className="font-medium tabular-nums">{formatBeatClock(beat.start)}–{formatBeatClock(beat.end)}</span>{" "}
                <span className="font-medium">{beat.section || "Beat"}{beat.product ? " · product" : ""}</span>
                <span className="text-[var(--muted)]"> {beat.picture}</span>
                {beat.lyric ? <span className="block italic text-[var(--muted)]">“{beat.lyric}”</span> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : briefText.trim() && songAttached ? (
        <p className="mt-2 text-xs text-[var(--muted)]">Continue matches the brief to the lyrics and their times.</p>
      ) : null}

      <div className="mt-auto flex items-center justify-between pt-6">
        <button type="button" disabled={busy} onClick={onUseScript} className="text-sm font-medium text-[var(--muted)] hover:text-[var(--ink)]">
          Use a script instead
        </button>
        <button
          type="button"
          disabled={busy || !ready}
          onClick={() => onContinue(text, briefText)}
          className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40"
        >
          Continue
        </button>
      </div>
    </div>
  );
}

function formatBeatClock(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function recommendedClock(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function SetupStep({
  project,
  characters,
  products,
  locations,
  logos,
  busy,
  onBack,
  onStyle,
  onLanguage,
  onAspect,
  onVideoModel,
  onDuration,
  onPickSlot,
  onClearSlot,
  uploadingSlotId,
  castOptions,
  onLabelSlot,
  onLookSlot,
  onProductsChanged,
  onOpenProducts,
  onContinue,
}: {
  project: Project;
  characters: ReferenceAsset[];
  products: ReferenceAsset[];
  locations: ReferenceAsset[];
  logos: ReferenceAsset[];
  busy: boolean;
  onBack: () => void;
  onStyle: (style: VisualStyle) => void;
  onLanguage: (language: DialogueLanguage) => void;
  onAspect: (aspect: AspectRatio) => void;
  onVideoModel: (model: VideoModel) => void;
  onDuration: (seconds: number) => void;
  onPickSlot: (slot: ReferenceAsset) => void;
  onClearSlot: (slot: ReferenceAsset) => void;
  uploadingSlotId: string;
  castOptions: ScriptCastMember[];
  onLabelSlot: (slot: ReferenceAsset, label: string) => void;
  onLookSlot: (slot: ReferenceAsset, look: string) => void;
  onProductsChanged: (project: Project) => void;
  onOpenProducts: () => void;
  onContinue: () => void;
}) {
  return (
    <div className="rise-in flex flex-1 flex-col gap-3">
      <div>
        <h3 className="display text-2xl md:text-3xl">{project.song ? "Style and places" : "Look and length"}</h3>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {project.song
            ? "The song sets the length. Characters come after the scenes, once the script exists. Every photo needs at least 300×300 pixels."
            : "Photos are optional. Every photo needs at least 300×300 pixels. Pick a character from the script and describe the look."}
        </p>
      </div>

      <section className="setup-card">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Style</p>
            <Segmented
              value={project.style}
              options={[
                { id: "pixar", label: "Pixar" },
                { id: "claymation", label: "Claymation" },
                { id: "realistic", label: "Realistic" },
              ]}
              onChange={(value) => onStyle(value as VisualStyle)}
            />
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Dialogue</p>
            <p className="mb-2 text-xs text-[var(--muted)]">Spoken lines use this language. It follows the dialogue already in your script. Action stays in English.</p>
            <DialogueLanguagePicker
              wide
              value={isDialogueLanguage(project.dialogueLanguage) ? project.dialogueLanguage : "english"}
              onChange={onLanguage}
            />
          </div>
          <div className="sm:col-span-2">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Format</p>
            <AspectPicker value={project.aspectRatio || "16:9"} onChange={onAspect} />
          </div>
          <div className="sm:col-span-2">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Model</p>
            <p className="mb-2 text-xs text-[var(--muted)]">Flash is faster and costs less. Seedance 2.5 gives the most detail.</p>
            <Segmented
              value={project.videoModel || "seedance-2.5"}
              options={[
                { id: "seedance-2.5", label: "Seedance 2.5" },
                { id: "seedance-2.5-flash", label: "Seedance 2.5 Flash" },
              ]}
              onChange={(value) => onVideoModel(value as VideoModel)}
            />
          </div>
        </div>
        {project.song ? null : (
          <div className="mt-4">
            <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Length</p>
            {typeof project.recommendedDurationSeconds === "number" ? (
              <p className="mb-2 flex items-start gap-2 text-xs leading-relaxed text-[var(--muted)]">
                <span aria-hidden="true" className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-current text-[10px] font-semibold leading-none">i</span>
                <span>Recommended duration: {recommendedClock(project.recommendedDurationSeconds)}. This length fits the story. You can make it shorter or longer.</span>
              </p>
            ) : null}
            <DurationField value={project.targetDurationSeconds || 15} disabled={busy} onChange={onDuration} />
            <p className="mt-2 text-xs text-[var(--muted)]">
              Each take is at most 30s. A 15s beat stays 15s, and the next beat fills the rest of the take.
            </p>
          </div>
        )}
      </section>

      {project.song ? null : (
      <section className="setup-card">
        <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">
          Characters · up to 8
        </p>
        <p className="mt-1 mb-3 text-xs text-[var(--muted)]">
          {castOptions.length
            ? "Choose who the slot is for, describe the look, and add a photo if you have one."
            : "One photo per role from the script. Leave empty if you do not have one."}
        </p>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          {characters.map((slot, index) => (
            <CharacterSlot
              key={slot.id}
              slot={slot}
              index={index}
              preview={slot.originalPublicPath ? assetSrc(slot.originalPublicPath) : ""}
              disabled={busy && uploadingSlotId !== slot.id}
              uploading={uploadingSlotId === slot.id}
              options={castOptions}
              taken={characters
                .filter((item) => item.id !== slot.id)
                .map((item) => item.label.trim().toLowerCase())}
              onPick={() => onPickSlot(slot)}
              onRemove={() => onClearSlot(slot)}
              onLabel={onLabelSlot}
              onLook={onLookSlot}
            />
          ))}
        </div>
      </section>
      )}

      {project.song ? null : (
        <section className="setup-card">
          <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Product</p>
          <p className="mt-1 mb-3 text-xs text-[var(--muted)]">Choose one product you already saved.</p>
          <SavedProductPicker
            projectId={project.id}
            selectedIds={products.map((slot) => slot.savedProductId || "").filter(Boolean)}
            disabled={busy}
            onChanged={onProductsChanged}
            onOpenProducts={onOpenProducts}
          />
        </section>
      )}

      <section className="setup-card">
        <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Location · up to 2</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {locations.map((slot) => (
            <UploadTile
              key={slot.id}
              label={slot.label}
              preview={slot.originalPublicPath ? assetSrc(slot.originalPublicPath) : ""}
              disabled={busy && uploadingSlotId !== slot.id}
              uploading={uploadingSlotId === slot.id}
              onClick={() => onPickSlot(slot)}
              onRemove={() => onClearSlot(slot)}
            />
          ))}
        </div>
      </section>

      <section className="setup-card">
        <p className="mb-3 text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--muted)]">Logo · 1</p>
        <div className="grid grid-cols-1 gap-2 sm:max-w-[280px]">
          {logos.map((slot) => (
            <UploadTile
              key={slot.id}
              label={slot.label}
              preview={slot.originalPublicPath ? assetSrc(slot.originalPublicPath) : ""}
              disabled={busy && uploadingSlotId !== slot.id}
              uploading={uploadingSlotId === slot.id}
              onClick={() => onPickSlot(slot)}
              onRemove={() => onClearSlot(slot)}
            />
          ))}
        </div>
      </section>

      <div className="mt-auto flex items-center justify-between pt-2">
        <BackButton disabled={busy} onClick={onBack} />
        <button
          type="button"
          disabled={busy}
          onClick={onContinue}
          className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40"
        >
          Continue
        </button>
      </div>
    </div>
  );
}

function SongLookStep({
  pairs,
  busy,
  uploadingSlotId,
  onBack,
  onPick,
  onClear,
  onLabel,
  onLook,
  onContinue,
}: {
  pairs: Array<{ character: Character; slot: ReferenceAsset }>;
  busy: boolean;
  uploadingSlotId: string;
  onBack: () => void;
  onPick: (slot: ReferenceAsset, name: string) => void;
  onClear: (slot: ReferenceAsset) => void;
  onLabel: (slot: ReferenceAsset, label: string) => Promise<void> | void;
  onLook: (slot: ReferenceAsset, look: string) => Promise<void> | void;
  onContinue: () => void;
}) {
  const [looks, setLooks] = useState<Record<string, string>>({});

  useEffect(() => {
    setLooks((current) => {
      const next = { ...current };
      for (const pair of pairs) {
        if (next[pair.slot.id] === undefined) next[pair.slot.id] = pair.slot.lookNotes || "";
      }
      return next;
    });
  }, [pairs]);

  return (
    <div className="rise-in flex flex-1 flex-col gap-3">
      <div>
        <h3 className="display text-2xl md:text-3xl">How they look</h3>
        <p className="mt-1 text-sm text-[var(--muted)]">
          These characters are in the scenes. Describe how each one should look, and add a photo if you have one.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {pairs.map(({ character, slot }) => {
          const preview = slot.originalPublicPath ? assetSrc(slot.originalPublicPath) : "";
          const look = looks[slot.id] ?? slot.lookNotes ?? "";
          return (
            <article key={character.id} className="space-y-2 rounded-2xl border border-[var(--line)] bg-white p-3">
              <p className="text-sm font-medium">{character.name}</p>
              <textarea
                value={look}
                disabled={busy}
                rows={3}
                placeholder="How they should look"
                onChange={(event) => setLooks((current) => ({ ...current, [slot.id]: event.target.value }))}
                onBlur={() => void onLook(slot, look)}
                className="min-h-[72px] w-full resize-none rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-sm outline-none disabled:opacity-50"
              />
              <UploadTile
                label="Photo"
                preview={preview}
                hint={preview ? "Replace photo" : "Optional · at least 300×300"}
                disabled={busy && uploadingSlotId !== slot.id}
                uploading={uploadingSlotId === slot.id}
                onClick={() => onPick(slot, character.name)}
                onRemove={preview ? () => onClear(slot) : undefined}
              />
            </article>
          );
        })}
      </div>

      <div className="mt-auto flex items-center justify-between pt-2">
        <BackButton disabled={busy} onClick={onBack} />
        <button
          type="button"
          disabled={busy || pairs.length === 0}
          onClick={() => {
            void (async () => {
              for (const pair of pairs) {
                if (pair.slot.label.trim().toLowerCase() !== pair.character.name.trim().toLowerCase()) {
                  await onLabel(pair.slot, pair.character.name);
                }
                await onLook(pair.slot, looks[pair.slot.id] ?? pair.slot.lookNotes ?? "");
              }
              onContinue();
            })();
          }}
          className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40"
        >
          Continue
        </button>
      </div>
    </div>
  );
}

function CastStep({
  characters,
  busy,
  creditCost,
  credits,
  wordsOnly: allWords,
  wordsFor,
  onBack,
  onRevise,
  onCreateLooks,
  onContinue,
}: {
  characters: Character[];
  busy: boolean;
  creditCost: number;
  credits: number;
  wordsOnly: boolean;
  // Per character: true when that person is written in words instead of a portrait.
  wordsFor?: (character: Character) => boolean;
  onBack: () => void;
  onRevise: (characterId: string, notes: string) => void;
  onCreateLooks: () => void;
  onContinue: (descriptions?: Array<{ id: string; description: string }>) => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const inWords = (character: Character) => allWords || Boolean(wordsFor?.(character));
  const wordsOnly = allWords || (characters.length > 0 && characters.every(inWords));
  const ready = characters.length === 0 || characters.every((character) => inWords(character) || Boolean(lookSrc(character)));
  const planCredits = usePlanCredits();
  const affordable = planCredits === undefined || planCredits >= creditCost;

  return (
    <div className="rise-in flex flex-1 flex-col gap-3">
      <div>
        <h3 className="display text-2xl md:text-3xl">Approve the cast</h3>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {wordsOnly
            ? "Edit the description in the box. The video uses these words."
            : characters.some(inWords)
              ? "Characters with a photo use that look. The rest use the description in their box."
            : characters.length
              ? "Main characters only. One pose each. Change a look once if needed."
              : "No on-screen characters in this script. Continue when you are ready to generate."}
        </p>
      </div>

      {characters.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-white px-5 py-10 text-center text-sm text-[var(--muted)]">
          Voice-over only. Nothing to approve here.
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {characters.map((character) => {
          const src = lookSrc(character);
          const fallback = lookFallbackSrc(character);
          const draft = notes[character.id] || "";
          const description = drafts[character.id] ?? character.description ?? "";
          const words = inWords(character);
          return (
            <article key={character.id} className="rounded-2xl border border-[var(--line)] bg-white p-3">
              <div className="relative aspect-square overflow-hidden rounded-xl bg-stone-100">
                {words ? (
                  <label className="absolute inset-0 flex flex-col p-3">
                    <span className="text-[11px] font-medium text-[var(--muted)]">Description</span>
                    <textarea
                      value={description}
                      disabled={busy}
                      aria-label={`Description of ${character.name}`}
                      maxLength={500}
                      placeholder="Change this description"
                      onChange={(event) => setDrafts((current) => ({ ...current, [character.id]: event.target.value }))}
                      className="mt-1.5 min-h-0 w-full flex-1 resize-none rounded-lg border border-[var(--cf-line)] bg-[var(--cf-surface)] px-3 py-2 text-left text-sm leading-relaxed text-[var(--ink)] outline-none placeholder:text-[var(--cf-muted)]"
                    />
                  </label>
                ) : src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={src}
                    alt={character.name}
                    className="h-full w-full object-contain"
                    onError={(event) => {
                      if (fallback && event.currentTarget.src !== fallback) event.currentTarget.src = fallback;
                    }}
                  />
                ) : (
                  <div className="grid h-full place-items-center gap-2 px-4 text-center text-sm text-[var(--muted)]">
                    <span>{busy ? "Casting…" : "No look yet"}</span>
                    {busy ? null : (
                      <button type="button" onClick={onCreateLooks} className="text-sm text-[var(--accent)]">
                        Create look
                      </button>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-2 text-sm font-medium">{character.name}</p>
              {words ? null : character.lookRevisionUsed ? (
                <p className="mt-2 text-[11px] text-[var(--muted)]">This look can only be changed once.</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  <textarea
                    value={draft}
                    disabled={busy || !src}
                    onChange={(event) => setNotes((current) => ({ ...current, [character.id]: event.target.value }))}
                    placeholder="What to change in this look…"
                    className="min-h-[52px] w-full resize-none rounded-lg bg-stone-50 px-2.5 py-1.5 text-sm outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    disabled={busy || !src || !draft.trim()}
                    onClick={() => onRevise(character.id, draft.trim())}
                    className="text-sm text-[var(--accent)] disabled:text-stone-300"
                  >
                    Change look
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <div className="mt-auto flex items-center justify-between pt-2">
        <BackButton disabled={busy} onClick={onBack} />
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            disabled={busy || !ready || !affordable}
            onClick={() =>
              onContinue(
                characters.some(inWords)
                  ? characters
                      .filter(inWords)
                      .map((character) => ({
                        id: character.id,
                        description: (drafts[character.id] ?? character.description ?? "").replace(/\s+/g, " ").trim(),
                      }))
                      .filter((item) => item.description)
                  : undefined,
              )
            }
            className="btn-primary rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40"
          >
            {`Generate - ${creditCost.toLocaleString("en-US")} credits`}
          </button>
          {affordable ? null : <p className="text-[11px] text-[var(--danger)]">{`You need ${creditCost.toLocaleString("en-US")} credits.`}</p>}
        </div>
      </div>
    </div>
  );
}

function ProduceStep({
  project,
  busy,
  status,
  creditCost,
  credits,
  notifyReady,
  notifyHint,
  onNotifyMe,
  onGenerate,
  onExpand,
  edit,
  source = "",
}: {
  project: Project;
  source?: string;
  busy: boolean;
  status: string;
  creditCost: number;
  credits: number;
  notifyReady: boolean;
  notifyHint: string;
  onNotifyMe: () => void;
  onGenerate: () => void;
  onExpand: (item: { src: string; poster?: string; label?: string; downloadName?: string }) => void;
  edit?: {
    characters: string[];
    busy: boolean;
    message: string;
    error: string;
    projectId: string;
    onSubmit: (input: { mode: VideoEditMode; start: number; end: number; note: string; characters?: string[]; outputSeconds?: number; referenceFragment?: boolean }) => void;
  };
}) {
  const delivered = source || projectDeliveredSrc(project);
  const awaiting = projectAwaitingVideo(project) || projectIsGenerating(project);
  const working = busy || awaiting;
  const done = Boolean(delivered) && !working;
  const planCredits = usePlanCredits();
  const affordable = planCredits === undefined || planCredits >= creditCost;
  const duration =
    project.targetDurationSeconds ||
    project.batches.reduce((sum, batch) => sum + (batch.duration || 0), 0) ||
    15;
  const poster = stillFor(delivered, project.batches.find((batch) => batch.framePublicPath)?.framePublicPath);
  const heading = done ? "Your video" : working ? "Generating your video" : "Generate your video";

  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="display text-3xl md:text-4xl">{heading}</h3>
          {working ? (
            <p className="mt-1 text-sm text-[var(--muted)]">
              You can leave this page, or lose connection. The video still finishes and shows up in Your videos.
            </p>
          ) : done && edit?.busy ? (
            <p className="mt-1 text-sm text-[var(--muted)]">You can leave this page. It keeps generating in the folder.</p>
          ) : done ? null : (
            <p className="mt-1 text-sm text-[var(--muted)]">The cast is approved. Generate when you are ready.</p>
          )}
        </div>
        {working ? (
          <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onNotifyMe}
              disabled={notifyReady}
              className="rounded-full border border-black/10 bg-black/[0.04] px-3 py-1.5 text-sm font-medium disabled:opacity-70"
            >
              {notifyReady ? "Notifications on" : "Notify me when ready"}
            </button>
          </div>
        ) : null}
      </div>
      {working && notifyHint ? <p className="text-right text-xs text-[var(--muted)]">{notifyHint}</p> : null}
      {!working && shownProduceStatus(status, project.produceError) ? (
        <p className="text-sm text-[var(--danger)]">{shownProduceStatus(status, project.produceError)}</p>
      ) : null}

      <div>
        <VideoStage
          title={project.title}
          aspect={project.aspectRatio}
          styleName={project.style}
          duration={duration}
          src={delivered ? assetSrc(delivered) : undefined}
          poster={poster ? assetSrc(poster) : undefined}
          waiting={working && !delivered}
          status={working ? undefined : "Ready to generate"}
          downloadName={videoDownloadName(project.title)}
          onExpand={
            delivered
              ? () =>
                  onExpand({
                    src: assetSrc(delivered),
                    poster: poster ? assetSrc(poster) : undefined,
                    label: project.title,
                    downloadName: videoDownloadName(project.title),
                  })
              : undefined
          }
          edit={done && edit ? edit : undefined}
        />
      </div>

      {!done && !working ? (
        <div className="flex flex-col items-start gap-1">
          <button
            type="button"
            disabled={!affordable}
            onClick={onGenerate}
            className="btn-primary w-full rounded-xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] px-5 py-2.5 text-sm font-medium text-white shadow-[0_10px_28px_rgba(61,90,254,0.28)] disabled:opacity-40 sm:w-auto"
          >
            {`Generate - ${creditCost.toLocaleString("en-US")} credits`}
          </button>
          {affordable ? null : <p className="text-[11px] text-[var(--danger)]">{`You need ${creditCost.toLocaleString("en-US")} credits.`}</p>}
        </div>
      ) : null}
    </div>
  );
}

function AspectPicker({ value, onChange }: { value: AspectRatio; onChange: (value: AspectRatio) => void }) {
  return (
    <div className="flex w-full items-center rounded-xl bg-black/[0.04] p-[3px]">
      <button
        type="button"
        onClick={() => onChange("16:9")}
        className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] px-3 text-left ${
          value === "16:9" ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white shadow-[0_8px_18px_rgba(61,90,254,0.28)]" : "text-[var(--cf-muted)] hover:text-[var(--cf-ink)]"
        }`}
      >
        <LandscapeIcon />
        <span>
          <span className="block text-[13px] font-medium leading-tight">16:9</span>
          <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--muted)]">Horizontal</span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => onChange("9:16")}
        className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] px-3 text-left ${
          value === "9:16" ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white shadow-[0_8px_18px_rgba(61,90,254,0.28)]" : "text-[var(--cf-muted)] hover:text-[var(--cf-ink)]"
        }`}
      >
        <PortraitIcon />
        <span>
          <span className="block text-[13px] font-medium leading-tight">9:16</span>
          <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--muted)]">Vertical</span>
        </span>
      </button>
    </div>
  );
}

function Segmented({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<{ id: string; label: string; disabled?: boolean; note?: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-h-11 w-full items-center rounded-full bg-black/[0.04] p-[3px]">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={option.disabled}
          onClick={() => {
            if (option.disabled) return;
            onChange(option.id);
          }}
          className={`flex h-full min-h-10 flex-1 flex-col items-center justify-center rounded-full px-2 text-[12px] font-medium leading-none sm:px-3 sm:text-[13px] disabled:cursor-not-allowed ${
            value === option.id
              ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white shadow-[0_8px_18px_rgba(61,90,254,0.28)]"
              : option.disabled
                ? "text-[var(--cf-muted)] opacity-55"
                : "text-[var(--cf-muted)] hover:text-[var(--cf-ink)]"
          }`}
        >
          <span>{option.label}</span>
          {option.note ? <span className="mt-0.5 text-[9px] font-medium uppercase tracking-[0.12em]">{option.note}</span> : null}
        </button>
      ))}
    </div>
  );
}

function CharacterSlot({
  slot,
  index,
  preview,
  disabled,
  uploading,
  options,
  taken,
  onPick,
  onRemove,
  onLabel,
  onLook,
}: {
  slot: ReferenceAsset;
  index: number;
  preview: string;
  disabled?: boolean;
  uploading?: boolean;
  options: ScriptCastMember[];
  taken: string[];
  onPick: () => void;
  onRemove: () => void;
  onLabel: (slot: ReferenceAsset, label: string) => void;
  onLook: (slot: ReferenceAsset, look: string) => void;
}) {
  const fallback = `Character ${index + 1}`;
  const named = Boolean(slot.label.trim() && !/^character\s*\d+$/i.test(slot.label.trim()));
  const [name, setName] = useState(named ? slot.label : "");
  const [look, setLook] = useState(slot.lookNotes || "");

  useEffect(() => {
    setName(named ? slot.label : "");
  }, [named, slot.label]);

  useEffect(() => {
    setLook(slot.lookNotes || "");
  }, [slot.lookNotes]);

  const selected = slot.label.trim().toLowerCase();

  return (
    <div className="min-w-0 space-y-2">
      {options.length ? (
        <div className="flex min-w-0 flex-wrap gap-2">
          {options.map((option) => {
            const key = option.name.trim().toLowerCase();
            const active = selected === key;
            const used = !active && taken.includes(key);
            return (
              <button
                key={option.name}
                type="button"
                disabled={disabled || used}
                aria-pressed={active}
                onClick={() => onLabel(slot, active ? fallback : option.name)}
                className={`inline-flex max-w-full min-h-11 touch-manipulation items-center rounded-full border px-3.5 text-left text-[13px] font-medium leading-tight ${
                  active
                    ? "border-transparent bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white shadow-[0_8px_18px_rgba(61,90,254,0.28)]"
                    : "border-black/10 bg-[var(--cf-surface)] text-[var(--ink)] hover:border-black/20 hover:bg-black/[0.06]"
                } disabled:cursor-not-allowed disabled:opacity-35`}
              >
                <span className="min-w-0 whitespace-normal">{castChipLabel(option.name, option.role)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <input
          type="text"
          value={name}
          disabled={disabled}
          placeholder="Role in the script (e.g. Cat)"
          onChange={(event) => setName(event.target.value)}
          onBlur={() => onLabel(slot, name.trim() || fallback)}
          className="w-full rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-sm outline-none disabled:opacity-50"
        />
      )}
      <UploadTile
        label={named ? slot.label : fallback}
        preview={preview}
        hint={preview ? "Replace photo" : "Photo optional"}
        disabled={disabled}
        uploading={uploading}
        onClick={onPick}
        onRemove={preview ? onRemove : undefined}
      />
      <textarea
        value={look}
        disabled={disabled}
        rows={2}
        placeholder="How they should look"
        onChange={(event) => setLook(event.target.value)}
        onBlur={() => onLook(slot, look)}
        className="min-h-[52px] w-full resize-none rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5 text-sm outline-none disabled:opacity-50"
      />
    </div>
  );
}

function ProductUseVideo({
  ready,
  reading,
  disabled,
  onPick,
  onRemove,
}: {
  ready: boolean;
  reading: boolean;
  disabled?: boolean;
  onPick: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="mt-1.5">
      <button
        type="button"
        disabled={disabled || reading}
        onClick={onPick}
        className="w-full rounded-lg border border-black/[0.08] px-2.5 py-1.5 text-left text-xs disabled:opacity-50"
      >
        {reading ? "Watching the video…" : ready ? "Use video added." : "Upload a use video"}
      </button>
      <p className="mt-1 text-[11px] leading-4 text-[var(--muted)]">
        Optional. Up to 20 seconds, showing how your product is used: how it opens, how it is used, how it looks.
      </p>
      {ready && !reading ? (
        <button type="button" disabled={disabled} onClick={onRemove} className="mt-1 text-[11px] text-[var(--muted)]">
          Remove video
        </button>
      ) : null}
    </div>
  );
}

function ProductPageField({
  url,
  ready,
  reading,
  disabled,
  onSave,
}: {
  url: string;
  ready: boolean;
  reading: boolean;
  disabled?: boolean;
  onSave: (url: string) => void;
}) {
  const [value, setValue] = useState(url);
  useEffect(() => setValue(url), [url]);
  return (
    <label className="mt-1.5 block">
      <span className="sr-only">Product page URL</span>
      <input
        value={value}
        disabled={disabled || reading}
        placeholder="Product page URL"
        inputMode="url"
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => {
          if (value.trim() !== url.trim()) onSave(value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (value.trim() !== url.trim()) onSave(value);
        }}
        className="w-full rounded-lg border border-black/[0.08] bg-transparent px-2.5 py-1.5 text-xs outline-none placeholder:text-[var(--cf-muted)] disabled:opacity-50"
      />
      <span className="mt-1 block text-[11px] text-[var(--muted)]">
        {reading ? "Reading the page…" : ready ? "Page added." : "Optional."}
      </span>
    </label>
  );
}

function UploadTile({
  label,
  preview,
  hint,
  disabled,
  uploading,
  onClick,
  onRemove,
}: {
  label: string;
  preview: string;
  hint?: string;
  disabled?: boolean;
  uploading?: boolean;
  onClick: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className={`flex min-h-[72px] w-full items-center gap-1 rounded-xl border border-dashed border-black/10 bg-[var(--cf-surface)] px-2 py-1.5 ${disabled ? "opacity-50" : ""}`}>
      <button type="button" disabled={disabled || uploading} onClick={onClick} className="flex min-w-0 flex-1 items-center gap-2.5 px-0.5 text-left">
        {uploading ? (
          <span className="size-9 shrink-0 animate-spin rounded-full border-2 border-black/20 border-t-[#3d5afe]" />
        ) : preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="size-9 shrink-0 rounded-lg object-cover" />
        ) : (
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[linear-gradient(135deg,rgba(61,90,254,0.22),rgba(61,90,254,0.16))] text-[var(--cf-ink)]">
            <PlusIcon />
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium text-[var(--ink)]">{uploading ? "Uploading…" : label}</span>
          <span className="block text-[11px] text-[var(--muted)]">{uploading ? "This can take a moment." : hint || (preview ? "Replace" : "Optional")}</span>
        </span>
      </button>
      {preview && onRemove && !uploading ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          className="shrink-0 rounded-lg px-2 py-1 text-[11px] text-[var(--muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
        >
          Remove
        </button>
      ) : null}
    </div>
  );
}

function BackButton({
  disabled,
  onClick,
  children = "Back",
}: {
  disabled?: boolean;
  onClick: () => void;
  children?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="btn-secondary rounded-full px-5 py-2.5 text-sm font-medium shadow-sm hover:border-stone-300 hover:bg-stone-50 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function InfoIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <circle cx="6" cy="2.35" r="1.05" fill="currentColor" />
      <path d="M6 5.1v4.55" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function SongNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6 12.2V3.2l7-1.2v8.4" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="4.4" cy="12.2" r="1.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11.4" cy="10.4" r="1.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function StoryNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 3.2h6.2L12.5 6.5V13a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3.7a.5.5 0 0 1 .5-.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 8h5M5 10.5h3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function CloneNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3.5" width="8.5" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
      <rect x="5.5" y="6.5" width="8.5" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function TeamsNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="6" cy="5.2" r="1.7" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11" cy="6" r="1.4" stroke="currentColor" strokeWidth="1.4" />
      <path d="M2.8 12.2c.4-1.7 1.7-2.6 3.2-2.6s2.8.9 3.2 2.6M9.2 9.8c1 .2 1.8.8 2.2 1.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function DraftNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 2.5h5.2L12.5 5.8V13a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5v-10A.5.5 0 0 1 4 2.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M9 2.8V6h3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function ProductNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 5.5 8 3l5 2.5v6L8 14.5 3 11.5v-6Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8 8.2V14" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function VideosIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3.5" width="12" height="9" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.8 6.2 10 8l-3.2 1.8V6.2Z" fill="currentColor" />
    </svg>
  );
}

function SongIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6 12.2V3.2l7-1.2v8.4" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="4.4" cy="12.2" r="1.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11.4" cy="10.4" r="1.6" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function ScriptIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M5 2.5h4.2L12.5 6v7.5H5A1.5 1.5 0 0 1 3.5 12V4A1.5 1.5 0 0 1 5 2.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M9.2 2.5V6h3.3" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function LandscapeIcon() {
  return (
    <svg width="18" height="14" viewBox="0 0 18 14" fill="none" aria-hidden="true">
      <rect x="1.2" y="2.6" width="15.6" height="8.8" rx="1.6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function PortraitIcon() {
  return (
    <svg width="14" height="18" viewBox="0 0 14 18" fill="none" aria-hidden="true">
      <rect x="2.6" y="1.2" width="8.8" height="15.6" rx="1.6" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2.5v7.2M5.2 7.4 8 10.2l2.8-2.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 12.5h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M9.5 3.5H12.5V6.5M6.5 12.5H3.5V9.5M12.5 3.5 9 7M3.5 12.5 7 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function VideoStage({
  title: _title,
  aspect,
  styleName,
  duration,
  src,
  poster,
  waiting,
  status,
  part,
  parts,
  downloadName,
  onExpand,
  edit,
}: {
  title: string;
  aspect: AspectRatio;
  styleName: string;
  duration: number;
  src?: string;
  poster?: string;
  waiting?: boolean;
  status?: string;
  part?: number;
  parts?: number;
  downloadName?: string;
  onExpand?: () => void;
  edit?: {
    characters: string[];
    busy: boolean;
    message: string;
    error: string;
    projectId: string;
    onSubmit: (input: { mode: VideoEditMode; start: number; end: number; note: string; characters?: string[]; outputSeconds?: number; referenceFragment?: boolean }) => void;
  };
}) {
  const tall = aspect === "9:16";
  const ready = Boolean(src);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [length, setLength] = useState(duration);
  useEffect(() => {
    setLength(duration);
  }, [src, duration]);

  async function enterFullScreen() {
    const video = videoRef.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitRequestFullscreen?: () => void })
      | null;
    const stage = (edit ? frame : video) as (HTMLElement & { webkitRequestFullscreen?: () => void }) | null;
    try {
      if (stage?.requestFullscreen) {
        await stage.requestFullscreen();
        return;
      }
      if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
        return;
      }
      if (stage?.webkitRequestFullscreen) {
        stage.webkitRequestFullscreen();
        return;
      }
    } catch {
      // fall through to the overlay
    }
    onExpand?.();
  }

  return (
    <article className="theater-in overflow-hidden rounded-[24px] border border-[var(--line)] bg-white shadow-[0_30px_80px_-30px_rgba(12,12,12,0.25)] sm:rounded-[32px]">
      <div className="relative">
        <div
          className="theater-glow pointer-events-none absolute -inset-10 opacity-50"
          style={{
            background: "radial-gradient(ellipse at 50% 40%, color-mix(in srgb, var(--accent) 28%, transparent), transparent 64%)",
          }}
        />
        <div className="relative px-3 pb-4 pt-4 sm:px-6 sm:pb-5 sm:pt-6">
          <div className="mb-4 flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#3f434b]">
            {part && parts ? (
              <span className="rounded-full bg-black/[0.06] px-2.5 py-1">Part {part} of {parts}</span>
            ) : null}
            <span className="rounded-full bg-black/[0.06] px-2.5 py-1">{Math.max(1, Math.round(length || duration))}s</span>
            <span className="rounded-full bg-black/[0.06] px-2.5 py-1 uppercase">{styleName}</span>
            <span className="rounded-full bg-black/[0.06] px-2.5 py-1">{aspect}</span>
          </div>

          <div
            ref={setFrame}
            className={`relative overflow-hidden rounded-2xl bg-black ring-1 ring-white/10 sm:rounded-[24px] ${
              tall ? "mx-auto w-full max-w-[min(78vw,320px)]" : "w-full"
            }`}
            style={{ aspectRatio: tall ? "9 / 16" : "16 / 9" }}
          >
            {ready ? (
              <video
                key={src}
                ref={videoRef}
                src={src}
                poster={poster}
                controls={!edit}
                playsInline
                preload="metadata"
                controlsList="nodownload"
                className="h-full w-full object-contain"
                onLoadedMetadata={(event) => {
                  const next = event.currentTarget.duration;
                  if (Number.isFinite(next) && next > 0) setLength(next);
                }}
              />
            ) : poster ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={poster} alt="" className="h-full w-full object-cover" />
                <div className="absolute inset-0 overflow-hidden bg-black/45">
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/20 to-black/10" />
                  <div className="skeleton-scan pointer-events-none absolute inset-y-0 left-0 w-2/3" />
                  <div className="absolute inset-x-4 top-4 space-y-2">
                    <div className="h-2.5 w-2/5 rounded-full bg-white/20" />
                    <div className="h-2.5 w-3/5 rounded-full bg-white/[0.12]" />
                    <div className="h-2.5 w-1/3 rounded-full bg-white/10" />
                  </div>
                  <div className="absolute inset-0 grid place-items-center px-4">
                    <p className="status-breathe text-center text-sm font-medium tracking-wide text-white">
                      <span className="status-dots">
                        {waiting ? "Generating your video" : status || "Waiting"}
                      </span>
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <div className="relative grid h-full place-items-center overflow-hidden">
                {waiting ? <div className="shimmer absolute inset-0 opacity-40" /> : null}
                {waiting ? <div className="skeleton-scan pointer-events-none absolute inset-y-0 left-0 w-2/3" /> : null}
                <p className={`${waiting ? "status-breathe " : ""}relative px-3 text-center text-sm text-white/80`}>
                  <span className={waiting ? "status-dots" : undefined}>{waiting ? "Generating your video" : status || "Waiting"}</span>
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            {ready ? (
              <>
                <a
                  href={downloadHref(src || "", downloadName || "video.mp4")}
                  download={downloadName || "video.mp4"}
                  className="btn-primary cf-btn inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white sm:w-auto"
                >
                  <DownloadIcon />
                  Download video
                </a>
                {onExpand ? (
                  <button
                    type="button"
                    onClick={() => void enterFullScreen()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-black/10 bg-black/[0.04] px-5 py-2.5 text-sm font-medium text-[var(--cf-ink)] sm:w-auto"
                  >
                    <ExpandIcon />
                    Full screen
                  </button>
                ) : null}
              </>
            ) : (
              <span className="rounded-full border border-black/[0.08] px-4 py-2 text-center text-xs text-[var(--cf-muted)]">
                Download appears when the video is ready
              </span>
            )}
          </div>
          {ready && edit ? (
            <VideoEditor
              duration={length || duration}
              src={src}
              characters={edit.characters}
              busy={edit.busy}
              message={edit.message}
              error={edit.error}
              projectId={edit.projectId}
              videoRef={videoRef}
              frame={frame}
              onSubmit={edit.onSubmit}
            />
          ) : null}
        </div>
      </div>
    </article>
  );
}
