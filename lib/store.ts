import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@/lib/supabase/server";
import { clampTotalDuration, createId, nowIso, normalizeAspectRatio } from "./ids";
import { ensureReferenceSlots, syncReferenceInclusion } from "./refs";
import { isDialogueLanguage, type AspectRatio, type Project, type VisualStyle, type WorkflowStep } from "./types";

const projectsDir = () => path.join(process.cwd(), "data", "projects");

function ensureDir() {
  mkdirSync(projectsDir(), { recursive: true });
}

function fileFor(id: string) {
  return path.join(projectsDir(), `${id}.json`);
}

function writeLocal(project: Project) {
  try {
    ensureDir();
    writeFileSync(fileFor(project.id), JSON.stringify(project, null, 2), "utf8");
  } catch {
    // Vercel and similar hosts have an ephemeral filesystem.
  }
}

function readLocal(id: string): Project | null {
  try {
    const file = fileFor(id);
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8")) as Project;
  } catch {
    return null;
  }
}

function pickNewer(left: Project | null, right: Project | null) {
  if (!left) return right;
  if (!right) return left;
  const leftAt = Date.parse(left.updatedAt || "");
  const rightAt = Date.parse(right.updatedAt || "");
  if (Number.isFinite(rightAt) && (!Number.isFinite(leftAt) || rightAt > leftAt)) return right;
  return left;
}

function readLocalProjects(ownerId?: string) {
  try {
    ensureDir();
    return readdirSync(projectsDir())
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => {
        try {
          const project = JSON.parse(readFileSync(path.join(projectsDir(), name), "utf8")) as Project;
          normalizeProject(project);
          return [project];
        } catch {
          return [];
        }
      })
      .filter((item) => item.id && (!ownerId || !item.ownerId || item.ownerId === ownerId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

export function normalizeProject(project: Project): Project {
  project.references = Array.isArray(project.references) ? project.references : [];
  project.scriptRefCues = Array.isArray(project.scriptRefCues) ? project.scriptRefCues : [];
  project.skippedRefs = Boolean(project.skippedRefs);
  project.characters = project.characters || [];
  delete (project as { speechMode?: string }).speechMode;
  if (typeof project.scriptSource !== "string" || !project.scriptSource.trim()) delete project.scriptSource;
  else project.scriptSource = project.scriptSource.trim();
  project.scriptCast = Array.isArray(project.scriptCast)
    ? project.scriptCast.filter((item) => item?.name?.trim() && item?.role?.trim())
    : [];
  project.scenes = project.scenes || [];
  project.batches = project.batches || [];
  project.archivedVideos = Array.isArray(project.archivedVideos) ? project.archivedVideos : [];
  project.clips = Array.isArray(project.clips) ? project.clips.filter((item) => item?.id && item?.publicPath) : [];
  project.locationPlates = Array.isArray(project.locationPlates) ? project.locationPlates : [];
  for (const batch of project.batches) {
    if (!batch.duration) batch.duration = 15;
  }
  project.messages = project.messages || [];
  project.pendingQuestions = project.pendingQuestions || [];
  project.aspectRatio = normalizeAspectRatio(project.aspectRatio);
  if (!isDialogueLanguage(project.dialogueLanguage)) project.dialogueLanguage = "english";
  if (typeof project.targetDurationSeconds !== "number") {
    project.targetDurationSeconds = 15;
    project.durationAuto = false;
  }
  if (typeof project.recommendedDurationSeconds === "number" && Number.isFinite(project.recommendedDurationSeconds)) {
    project.recommendedDurationSeconds = clampTotalDuration(project.recommendedDurationSeconds);
  } else {
    delete project.recommendedDurationSeconds;
  }
  project.durationPending = false;
  if (!project.workflowStep || project.workflowStep === "review") {
    project.workflowStep = project.workflowStep === "review" ? "cast" : inferWorkflowStep(project);
  }
  ensureReferenceSlots(project);
  if (project.title === "Nuevo corto" || project.title === "New short") project.title = "New video";
  if (isDurationTitle(project.title || "")) {
    const previous = project.title;
    const next = filmTitle(project.title, project.scenes);
    if (next !== previous) {
      project.title = next;
      for (const item of project.archivedVideos) {
        if (item.title === previous || isDurationTitle(item.title || "")) item.title = next;
      }
    }
  }
  if (project.scriptText || project.scenes.length) {
    syncReferenceInclusion(project);
  }
  return project;
}

const DURATION_TITLE =
  /^(?:(?:a|an|the)\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|forty-five|sixty|seventy|seventy-five|ninety|hundred|one hundred)(?:\s*|-)?seconds?$/i;

export function isDurationTitle(title: string) {
  return DURATION_TITLE.test(title.replace(/\s+/g, " ").trim());
}

export function filmTitle(raw: string, scenes: Array<{ title?: string }>) {
  const title = (raw || "").replace(/\s+/g, " ").trim();
  if (title && !isDurationTitle(title)) return title.slice(0, 80);
  const scene = scenes.find((item) => (item.title || "").trim() && !isDurationTitle(item.title || ""));
  const named = (scene?.title || "").replace(/\s+/g, " ").trim().slice(0, 80);
  return named || (title && !isDurationTitle(title) ? title : "") || "New video";
}

export function inferWorkflowStep(project: Project): WorkflowStep {
  if (project.song && project.scenes.length === 0) return project.song.productBrief?.trim() ? "setup" : "song";
  if (!project.scriptText?.trim() && project.scenes.length === 0) return "script";
  if (!project.scenes.length) return "setup";
  if (
    project.batches.some(
      (batch) =>
        batch.videoPublicPath ||
        batch.videoRemoteUrl ||
        batch.kieVideoTaskId ||
        batch.status === "generating_video" ||
        batch.status === "generating_frame",
    )
  ) {
    return "produce";
  }
  return "cast";
}

export function ensureArchivedVideo(project: Project, batch: Project["batches"][number]) {
  const src = batch.videoPublicPath || batch.videoRemoteUrl;
  if (!src) return;
  project.archivedVideos = Array.isArray(project.archivedVideos) ? project.archivedVideos : [];
  const existing = project.archivedVideos.find((item) => item.id === batch.id || item.publicPath === src || item.publicPath === batch.videoRemoteUrl);
  if (existing) {
    existing.publicPath = src;
    existing.posterPath = batch.framePublicPath || existing.posterPath;
    existing.duration = batch.duration || existing.duration;
    return;
  }
  project.archivedVideos.push({
    id: batch.id,
    title: project.title,
    publicPath: src,
    posterPath: batch.framePublicPath,
    duration: batch.duration,
    index: batch.index,
    createdAt: nowIso(),
  });
}

export function archiveReadyVideos(project: Project) {
  for (const batch of project.batches) {
    ensureArchivedVideo(project, batch);
  }
}

export function resetStoryboard(project: Project) {
  project.scenes = [];
  project.batches = [];
  project.archivedVideos = [];
  project.locationPlates = [];
  project.characters = [];
  project.scriptCast = [];
  project.scriptRefCues = [];
  project.skippedRefs = false;
  project.pendingQuestions = [];
  delete project.lastVideoFileName;
  delete project.lastVideoPublicPath;
  delete project.lastVideoRemoteUrl;
  delete project.joinedVideoFileName;
  delete project.joinedVideoPublicPath;
  delete project.joinedVideoRemoteUrl;
  delete project.joinedSource;
}

async function persistRemote(project: Project) {
  if (!project.ownerId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("projects").upsert(
    {
      id: project.id,
      owner_id: project.ownerId,
      title: project.title,
      style: project.style,
      payload: project,
      updated_at: project.updatedAt,
    },
    { onConflict: "id" },
  );
  if (error) {
    console.warn("project save skipped", project.id, error.message);
    if (process.env.NODE_ENV === "development" && /row-level security|jwt|permission denied/i.test(error.message)) return;
    throw new Error(error.message);
  }
}

async function readRemote(id: string): Promise<Project | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("projects").select("payload, updated_at").eq("id", id).maybeSingle();
    if (error || !data?.payload) return null;
    return withColumnTime(data.payload as Project, data.updated_at);
  } catch {
    return null;
  }
}

export async function createProject(
  style: VisualStyle = "pixar",
  aspectRatio: AspectRatio = "16:9",
  ownerId?: string,
  workflowStep: WorkflowStep = "script",
): Promise<Project> {
  const stamp = nowIso();
  const project: Project = {
    id: createId("proj"),
    title: "New video",
    style,
    dialogueLanguage: "english",
    aspectRatio: normalizeAspectRatio(aspectRatio),
    scriptName: "",
    scriptText: "",
    characters: [],
    scenes: [],
    batches: [],
    archivedVideos: [],
    references: [],
    scriptRefCues: [],
    skippedRefs: false,
    durationAuto: false,
    targetDurationSeconds: 15,
    durationPending: false,
    workflowStep,
    pendingQuestions: [],
    ownerId,
    messages: [],
    createdAt: stamp,
    updatedAt: stamp,
  };
  ensureReferenceSlots(project);
  await saveProject(project);
  return project;
}

export async function saveProject(project: Project) {
  normalizeProject(project);
  project.updatedAt = nowIso();
  writeLocal(project);
  await persistRemote(project);
  return project;
}

export async function getProject(id: string): Promise<Project | null> {
  const remote = await readRemote(id);
  const project = pickNewer(remote, readLocal(id));
  if (!project) return null;
  const missingSlots = !Array.isArray(project.references) || project.references.length === 0;
  normalizeProject(project);
  if (missingSlots && (project.scriptText || project.scenes.length)) await saveProject(project);
  else writeLocal(project);
  return project;
}

// The column clock is what the library poll compares. Copy it onto the project so a later
// check sees the same instant the database stored.
export function stampTime(value: string | null | undefined) {
  const ms = Date.parse(value || "");
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function withColumnTime(project: Project, updatedAt: unknown) {
  const stamped = stampTime(typeof updatedAt === "string" ? updatedAt : "");
  if (stamped) project.updatedAt = stamped;
  return project;
}

export type ProjectStamp = {
  id: string;
  updatedAt: string;
  keepGenerating: boolean;
  editLive: boolean;
};

async function stampRows(
  data: { id: string; updated_at: string; keep: string; edit_status: string }[] | null,
  error: { message: string } | null,
  fallback: () => Promise<{ id: string; updated_at: string; keep: string; edit_status: string }[] | null>,
) {
  if (!error && data) return data;
  return fallback();
}

function stampFromProject(project: Project): ProjectStamp {
  const status = project.videoEdit?.status;
  return {
    id: project.id,
    updatedAt: stampTime(project.updatedAt),
    keepGenerating: Boolean(project.keepGenerating),
    editLive: status === "generating" || status === "splicing",
  };
}

function mergeLocalProjects(projects: Project[], ownerId?: string) {
  const byId = new Map(projects.filter((project) => project.id).map((project) => [project.id, project]));
  for (const local of readLocalProjects(ownerId)) {
    const existing = byId.get(local.id);
    if (!existing || local.updatedAt > existing.updatedAt) byId.set(local.id, local);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listProjects(ownerId?: string): Promise<Project[]> {
  if (ownerId) {
    try {
      const supabase = await createClient();
      const { data, error } = await supabase
        .from("projects")
        .select("payload, updated_at")
        .eq("owner_id", ownerId)
        .order("updated_at", { ascending: false });
      if (!error && data) {
        const remote = data.flatMap((row) => {
          const payload = row.payload as Project | null;
          if (!payload) return [];
          return [withColumnTime(normalizeProject(payload), row.updated_at)];
        });
        return mergeLocalProjects(remote, ownerId);
      }
    } catch {
      // Fall through to local files in development.
    }
  }

  return readLocalProjects(ownerId);
}

// Ids and dates only. The open-tab refresh uses this instead of every saved project.
export async function listProjectStamps(ownerIds: string[]): Promise<ProjectStamp[] | null> {
  const ids = [...new Set(ownerIds.filter(Boolean))];
  if (!ids.length) return [];
  try {
    const supabase = await createClient();
    const selected = await supabase
      .from("projects")
      .select("id, updated_at, keep:payload->>keepGenerating, edit_status:payload->videoEdit->>status")
      .in("owner_id", ids);
    const data = await stampRows(selected.data, selected.error, async () => {
      const plain = await supabase.from("projects").select("id, updated_at").in("owner_id", ids);
      if (plain.error || !plain.data) return null;
      return plain.data.map((row) => ({ id: row.id, updated_at: row.updated_at, keep: "", edit_status: "" }));
    });
    if (!data) return null;
    const byId = new Map<string, ProjectStamp>();
    for (const row of data) {
      const id = String(row.id || "");
      const updatedAt = stampTime(typeof row.updated_at === "string" ? row.updated_at : "");
      if (!id || !updatedAt) continue;
      const status = typeof row.edit_status === "string" ? row.edit_status : "";
      byId.set(id, {
        id,
        updatedAt,
        keepGenerating: row.keep === "true",
        editLive: status === "generating" || status === "splicing",
      });
    }
    for (const ownerId of ids) {
      for (const local of readLocalProjects(ownerId)) {
        const stamp = stampFromProject(local);
        const existing = byId.get(stamp.id);
        if (!stamp.updatedAt) continue;
        if (!existing || stamp.updatedAt > existing.updatedAt) byId.set(stamp.id, stamp);
      }
    }
    return [...byId.values()];
  } catch {
    return null;
  }
}

export async function readProjectsByIds(ids: string[]): Promise<Project[] | null> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return [];
  try {
    const supabase = await createClient();
    const projects: Project[] = [];
    for (let index = 0; index < wanted.length; index += 40) {
      const chunk = wanted.slice(index, index + 40);
      const { data, error } = await supabase.from("projects").select("payload, updated_at").in("id", chunk);
      if (error) return null;
      for (const row of data || []) {
        const payload = row.payload as Project | null;
        if (!payload) continue;
        const project = withColumnTime(normalizeProject(payload), row.updated_at);
        if (project.id) projects.push(project);
      }
    }
    const byId = new Map(projects.map((project) => [project.id, project]));
    for (const id of wanted) {
      const local = readLocal(id);
      if (!local?.id) continue;
      normalizeProject(local);
      const existing = byId.get(local.id);
      if (!existing || local.updatedAt > existing.updatedAt) byId.set(local.id, local);
    }
    return [...byId.values()];
  } catch {
    return null;
  }
}

export async function deleteProject(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) throw new Error("Couldn't delete that folder.");
  try {
    const file = fileFor(id);
    if (existsSync(file)) unlinkSync(file);
  } catch {
    // Ignore missing local files.
  }
}
