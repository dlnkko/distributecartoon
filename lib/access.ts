import { NextResponse } from "next/server";
import { getAuthUser, type AuthUser } from "@/lib/auth";
import { getProject, listProjectStamps, listProjects, readProjectsByIds, saveProject, stampTime, type ProjectStamp } from "@/lib/store";
import { teamOwnerIdsForEmail } from "@/lib/team";
import type { Project } from "@/lib/types";

export async function loadWorkspaceProject(id: string): Promise<{ user: AuthUser; project: Project } | { response: NextResponse }> {
  const user = await getAuthUser();
  if (!user) return { response: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  const project = await getProject(id);
  const owners = user.email ? await teamOwnerIdsForEmail(user.email) : [];
  const allowed = Boolean(project && (!project.ownerId || project.ownerId === user.id || owners.includes(project.ownerId)));
  if (!project || !allowed) return { response: NextResponse.json({ error: "Project not found" }, { status: 404 }) };
  if (!project.ownerId) {
    project.ownerId = user.id;
    await saveProject(project);
  }
  return { user, project };
}

export async function listWorkspaceProjects(user: AuthUser) {
  const own = await listProjects(user.id);
  const owners = user.email ? await teamOwnerIdsForEmail(user.email) : [];
  const seen = new Set(own.map((project) => project.id));
  const merged = [...own];
  for (const ownerId of owners) {
    if (ownerId === user.id) continue;
    const shared = await listProjects(ownerId);
    for (const project of shared) {
      if (seen.has(project.id)) continue;
      seen.add(project.id);
      merged.push(project);
    }
  }
  return merged.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export async function listWorkspaceChanges(
  user: AuthUser,
  known: { id: string; updatedAt: string }[],
): Promise<{ projects: Project[]; removed: string[]; liveIds: string[]; editIds: string[] } | null> {
  const owners = user.email ? await teamOwnerIdsForEmail(user.email) : [];
  const stamps = await listProjectStamps([...owners, user.id]);
  if (!stamps) return null;
  const knownAt = new Map<string, string>();
  for (const item of known) knownAt.set(item.id, stampTime(item.updatedAt));
  const stampIds = new Set(stamps.map((stamp) => stamp.id));
  const removed = [...knownAt.keys()].filter((id) => !stampIds.has(id));
  const changedIds = stamps.filter((stamp) => knownAt.get(stamp.id) !== stamp.updatedAt).map((stamp) => stamp.id);
  const loaded = await readProjectsByIds(changedIds);
  if (!loaded) return null;
  const byId = new Map(loaded.map((project) => [project.id, project]));
  return {
    projects: changedIds.flatMap((id) => {
      const project = byId.get(id);
      return project ? [project] : [];
    }),
    removed,
    liveIds: stamps.filter((stamp) => stamp.keepGenerating).map((stamp) => stamp.id),
    editIds: editIds(stamps),
  };
}

function editIds(stamps: ProjectStamp[]) {
  return stamps.filter((stamp) => stamp.editLive).map((stamp) => stamp.id);
}
