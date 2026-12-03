import path from "node:path";
import { loadWorkspaceProject } from "@/lib/access";
import { productPageUrl } from "@/lib/product-page";
import { CANONICAL_ORIGIN } from "@/lib/site";
import type { Project, StudioEvent } from "@/lib/types";
import { projectDeliveredSrc, projectIsGenerating } from "@/lib/video-jobs";
import type { workflowMinutes } from "@/lib/workflow-minutes";

export function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

export function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

export function absolute(src: string) {
  if (!src) return "";
  return src.startsWith("/") ? `${CANONICAL_ORIGIN}${src}` : src;
}

export function minutesView(minutes: Awaited<ReturnType<typeof workflowMinutes>>) {
  if (!minutes) return null;
  return {
    plan: minutes.plan,
    minutesTotal: +(minutes.totalSeconds / 60).toFixed(1),
    minutesUsed: +(minutes.usedSeconds / 60).toFixed(1),
    minutesLeft: +(minutes.leftSeconds / 60).toFixed(1),
    resetsAt: minutes.resetsAt || null,
  };
}

export function projectStatus(project: Project) {
  const edit = project.videoEdit?.status;
  if (edit === "preparing" || edit === "generating" || edit === "splicing") return "editing";
  if (projectDeliveredSrc(project)) return "ready";
  if (projectIsGenerating(project)) return "generating";
  if (project.pendingTask?.kind === "plan") return "planning";
  if (project.pendingTask?.kind === "cast") return "casting";
  if (project.scenes.length) return "planned";
  if (project.scriptText.trim()) return "script";
  if (project.song) return "song";
  return "empty";
}

export function projectSummary(project: Project) {
  return {
    id: project.id,
    title: project.title,
    status: projectStatus(project),
    kind: project.song ? "song" : "script",
    style: project.style,
    aspectRatio: project.aspectRatio,
    videoModel: project.videoModel || "seedance-2.5",
    videoUrl: absolute(projectDeliveredSrc(project)) || null,
    updatedAt: project.updatedAt,
  };
}

function hasImage(asset: Project["references"][number]) {
  return Boolean(asset.originalPublicPath || asset.originalRemoteUrl);
}

export function projectDetail(project: Project) {
  const delivered = projectDeliveredSrc(project);
  const edit = project.videoEdit;
  return {
    ...projectSummary(project),
    language: project.dialogueLanguage || "english",
    targetDurationSeconds: project.targetDurationSeconds ?? null,
    script: project.scriptText,
    song: project.song
      ? {
          fileName: project.song.fileName,
          durationSeconds: project.song.durationSeconds,
          lyrics: project.song.lyrics,
          productBrief: project.song.productBrief || "",
          brief: project.song.brief || null,
          briefTimeline: (project.song.beats || []).map((beat) => ({
            start: beat.start,
            end: beat.end,
            section: beat.section,
            picture: beat.picture,
            lyric: beat.lyric,
            product: beat.product,
          })),
          audioUrl: absolute(project.song.fullPublicPath || "") || null,
        }
      : null,
    scenes: project.scenes.map((scene) => ({
      index: scene.index,
      title: scene.title,
      summary: scene.summary,
      location: scene.location,
      seconds: scene.estimatedSeconds,
      camera: scene.camera,
      characters: scene.characterNames,
      dialogue: scene.dialogue.map((line) => `${line.speaker}: ${line.line}`),
    })),
    characters: project.characters
      .filter((character) => !character.isExtra)
      .map((character) => ({
        id: character.id,
        name: character.name,
        description: character.description,
        lookConfirmed: character.lookConfirmed,
        describedInWords: Boolean(character.wordsOnly),
        portraitUrl: absolute(character.portraitPublicPath || character.portraitRemoteUrl || "") || null,
      })),
    references: project.references
      .filter((asset) => hasImage(asset) || asset.savedProductId || asset.pageUrl)
      .map((asset) => ({
        id: asset.id,
        kind: asset.kind,
        label: asset.label,
        notes: asset.notes,
        savedProductId: asset.savedProductId || null,
        pageUrl: asset.pageUrl || null,
        imageUrl: absolute(asset.originalPublicPath || asset.originalRemoteUrl || "") || null,
        includeInVideo: asset.includeInVideo,
      })),
    // Paths edit_video accepts as source_path: the delivered video and earlier edits.
    editableVideos: [
      ...(delivered ? [{ sourcePath: delivered, title: "Final video", url: absolute(delivered) }] : []),
      ...(project.clips || [])
        .filter((clip) => clip.publicPath)
        .map((clip) => ({ sourcePath: clip.publicPath, title: clip.title, url: absolute(clip.publicPath), seconds: clip.duration })),
    ],
    videoEdit: edit
      ? {
          mode: edit.mode,
          note: edit.note,
          status: edit.status,
          start: edit.start,
          end: edit.end,
          clipUrl: absolute(edit.clipPath || "") || null,
          error: edit.error || null,
        }
      : null,
    openQuestions: project.pendingQuestions,
    error: project.produceError || project.taskError || null,
  };
}

export async function readJson(response: Response) {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(String(body.error || `Request failed (${response.status}).`));
  return body;
}

// Builds a request for a studio route handler, called in-process with the caller's auth.
export function apiRequest(route: string, options: { method?: string; body?: unknown; form?: FormData; query?: Record<string, string> } = {}) {
  const url = new URL(route, CANONICAL_ORIGIN);
  for (const [key, value] of Object.entries(options.query || {})) url.searchParams.set(key, value);
  const method = options.method || "POST";
  if (options.form) return new Request(url, { method, body: options.form });
  if (options.body === undefined) return new Request(url, { method });
  return new Request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) });
}

export function jsonRequest(body: unknown, method = "POST") {
  return apiRequest("/api/mcp-internal", { method, body });
}

const sleep = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

// The studio routes stream progress as server-sent events. Read them until the
// work finishes or the wait runs out; the work itself keeps going in the
// background either way.
export async function followRun(response: Response, waitMs: number) {
  if (!response.ok || !(response.headers.get("content-type") || "").includes("text/event-stream")) {
    await readJson(response);
    return { finished: true, project: null as Project | null, error: "", status: "" };
  }
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const deadline = Date.now() + waitMs;
  let buffer = "";
  let project: Project | null = null;
  let error = "";
  let status = "";
  let finished = false;
  while (!finished) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    const chunk = await Promise.race([reader.read(), sleep(left)]);
    if (!chunk) break;
    if (chunk.done) {
      finished = true;
      break;
    }
    buffer += decoder.decode(chunk.value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const line = part.split("\n").find((item) => item.startsWith("data: "));
      if (!line) continue;
      try {
        const event = JSON.parse(line.slice(6)) as StudioEvent;
        if (event.type === "project") project = event.project;
        if (event.type === "status") status = event.text;
        if (event.type === "error") error = event.text;
        if (event.type === "done") finished = true;
      } catch {
        // A partial event; the next chunk completes it.
      }
    }
  }
  void reader.cancel().catch(() => undefined);
  return { finished, project, error, status };
}

export async function ownedProject(id: string) {
  const loaded = await loadWorkspaceProject(id);
  if ("response" in loaded) throw new Error("Project not found.");
  return loaded.project;
}

const MIME_EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/mp4": ".m4a",
  "audio/x-m4a": ".m4a",
  "audio/aac": ".aac",
  "audio/ogg": ".ogg",
  "audio/flac": ".flac",
};

async function readCapped(response: Response, maxBytes: number) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error(`That file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => undefined);
      throw new Error(`That file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

// Fetches a public file without following redirects into private networks.
async function fetchPublic(raw: string, maxBytes: number) {
  let current = productPageUrl(absolute(raw.trim()));
  for (let hop = 0; hop < 5; hop += 1) {
    if (!current) throw new Error("Use a public http or https link to the file.");
    const response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get("location");
      void response.body?.cancel().catch(() => undefined);
      current = next ? productPageUrl(new URL(next, current).toString()) : "";
      continue;
    }
    if (!response.ok) throw new Error(`Couldn't download that file (${response.status}).`);
    const buffer = await readCapped(response, maxBytes);
    return { buffer, url: current, type: (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() };
  }
  throw new Error("That link redirects too many times.");
}

export type FileInput = { file_url?: string; file_base64?: string; file_name?: string };

// MCP clients pass files as a public link or as base64; the studio routes take a File.
export async function fileFromInput(input: FileInput, maxBytes: number, fallbackName: string) {
  let buffer: Buffer;
  let type = "";
  let name = (input.file_name || "").trim();
  if (input.file_base64) {
    const data = input.file_base64.replace(/^data:([^;,]+)?(;base64)?,/, (_match, mime: string | undefined) => {
      type = (mime || "").toLowerCase();
      return "";
    });
    buffer = Buffer.from(data, "base64");
    if (buffer.length > maxBytes) throw new Error(`That file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  } else if (input.file_url) {
    const fetched = await fetchPublic(input.file_url, maxBytes);
    buffer = fetched.buffer;
    type = fetched.type;
    if (!name) name = decodeURIComponent(path.basename(new URL(fetched.url).pathname));
  } else {
    throw new Error("Pass file_url (a public link) or file_base64.");
  }
  if (!buffer.length) throw new Error("That file is empty.");
  if (!path.extname(name)) name = `${name || fallbackName}${MIME_EXT[type] || ""}`;
  const ext = path.extname(name).toLowerCase();
  if (!type || type === "application/octet-stream") {
    type = Object.entries(MIME_EXT).find(([, value]) => value === ext)?.[0] || "application/octet-stream";
  }
  return { file: new File([new Uint8Array(buffer)], name, { type }), buffer, name, type };
}
