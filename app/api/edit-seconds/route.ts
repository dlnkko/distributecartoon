import { NextResponse } from "next/server";
import { loadWorkspaceProject } from "@/lib/access";
import { editSecondsView } from "@/lib/edit-seconds";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const projectId = new URL(request.url).searchParams.get("projectId") || "";
  if (!projectId) return NextResponse.json({ error: "Choose a video." }, { status: 400 });
  const loaded = await loadWorkspaceProject(projectId);
  if ("response" in loaded) return loaded.response;
  const userId = loaded.project.ownerId || loaded.user.id;
  const view = await editSecondsView(userId);
  return NextResponse.json(view);
}
