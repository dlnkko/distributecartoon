import { after, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { listWorkspaceChanges } from "@/lib/access";
import { libraryProject, projectNeedsBackgroundRecovery } from "@/lib/library-view";
import { recoverPendingVideos } from "@/lib/pipeline";
import { driveProduce } from "@/lib/produce";
import { getProject } from "@/lib/store";
import { finishVideoEdit } from "@/lib/video-edit";
import type { Project } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

// The open tab asks for id and date only, then downloads a project when that date changes.
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { known?: unknown; live?: unknown; edits?: unknown };
  const known = knownEntries(body.known);
  const changes = await listWorkspaceChanges(user, known);
  if (!changes) return NextResponse.json({ error: "Couldn't refresh." }, { status: 503 });
  const allowed = new Set([...known.map((item) => item.id), ...changes.projects.map((project) => project.id)]);
  for (const id of changes.removed) allowed.delete(id);
  const liveIds = [...new Set([...changes.liveIds, ...idList(body.live)].filter((id) => allowed.has(id) || changes.liveIds.includes(id)))];
  const editIds = [...new Set([...changes.editIds, ...idList(body.edits)].filter((id) => allowed.has(id) || changes.editIds.includes(id)))];

  const loaded = new Map(changes.projects.map((project) => [project.id, project]));
  if (liveIds.length) {
    after(Promise.allSettled(liveIds.map((id) => driveProduce(id, 40_000))));
  }
  const pending = changes.projects.filter(projectNeedsBackgroundRecovery);
  const quietEdits = editIds.filter((id) => !loaded.has(id));
  if (pending.length || quietEdits.length) {
    after(
      Promise.allSettled([
        ...pending.map(async (project) => {
          try {
            await finishOpenEdit(await recoverPendingVideos(project));
          } catch {
            // The saved project stays on the board until the next visit.
          }
        }),
        ...quietEdits.map(async (id) => {
          const project = await getProject(id);
          if (project) await finishOpenEdit(project);
        }),
      ]),
    );
  }

  return NextResponse.json({
    projects: changes.projects.map(libraryProject),
    removed: changes.removed,
  });
}

function idList(value: unknown) {
  return knownEntries(Array.isArray(value) ? value.map((id) => ({ id, updatedAt: "" })) : []).map((item) => item.id);
}

function knownEntries(value: unknown) {
  if (!Array.isArray(value)) return [];
  const entries: { id: string; updatedAt: string }[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as { id?: unknown; updatedAt?: unknown };
    const id = typeof record.id === "string" ? record.id : "";
    const updatedAt = typeof record.updatedAt === "string" ? record.updatedAt : "";
    if (!id || id.length > 80) continue;
    entries.push({ id, updatedAt });
    if (entries.length >= 5000) break;
  }
  return entries;
}

async function finishOpenEdit(project: Project) {
  const status = project.videoEdit?.status;
  if (status !== "generating" && status !== "splicing") return project;
  try {
    return await finishVideoEdit(project);
  } catch {
    return project;
  }
}
