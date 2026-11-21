import { after, NextResponse } from "next/server";
import { loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { getProject } from "@/lib/store";
import { spendCredits } from "@/lib/spend-credits";
import { finishVideoEdit, readVideoEditRequest, referencePathsForEdit, startVideoEdit } from "@/lib/video-edit";
import { videoEditCreditCost, type VideoEditMode } from "@/lib/video-edit-prompt";

export const runtime = "nodejs";
export const maxDuration = 800;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    mode?: VideoEditMode;
    start?: number;
    end?: number;
    note?: string;
    characters?: string[];
    sourcePath?: string;
    outputSeconds?: number;
    referenceFragment?: boolean;
  };
  if (!body.projectId || (body.mode !== "edit" && body.mode !== "add")) {
    return NextResponse.json({ error: "Choose Edit or Add Scene." }, { status: 400 });
  }
  const loaded = await loadOwnedProject(body.projectId);
  if ("response" in loaded) return loaded.response;
  const { project } = loaded;
  let parsed: ReturnType<typeof readVideoEditRequest>;
  try {
    parsed = readVideoEditRequest(project, {
      mode: body.mode,
      start: Number(body.start),
      end: Number(body.end),
      note: body.note || "",
      characters: Array.isArray(body.characters) ? body.characters.map((name) => String(name)) : [],
      sourcePath: typeof body.sourcePath === "string" ? body.sourcePath : "",
      outputSeconds: Number(body.outputSeconds),
      referenceFragment: body.referenceFragment !== false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't start that edit.";
    const status = /already running/i.test(message) ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }

  let referencePaths: string[] = [];
  try {
    referencePaths = await referencePathsForEdit(project, parsed.names);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't attach that character.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  let credits: number | undefined;
  if (parsed.mode === "add") {
    const spent = await spendCredits(videoEditCreditCost(parsed.mode, parsed.outputSeconds), project.id);
    if (!spent.ok) return NextResponse.json({ error: spent.error }, { status: 402 });
    credits = spent.credits;
  }

  try {
    const updated = await startVideoEdit(project, { ...parsed, referencePaths });
    after(watchEdit(updated.id));
    return NextResponse.json({ project: updated, credits });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't start that edit.";
    const status = /already running/i.test(message) ? 409 : /api key|subscribe|credits|edit seconds/i.test(message) ? 402 : 400;
    return NextResponse.json({ error: message, project }, { status });
  }
}

async function watchEdit(projectId: string) {
  const deadline = Date.now() + 11 * 60 * 1000;
  while (Date.now() < deadline) {
    const current = await getProject(projectId);
    const status = current?.videoEdit?.status;
    if (!current || !status || status === "done" || status === "error") return;
    await finishVideoEdit(current);
    const next = await getProject(projectId);
    const nextStatus = next?.videoEdit?.status;
    if (!nextStatus || nextStatus === "done" || nextStatus === "error") return;
    await new Promise((resolve) => setTimeout(resolve, 8000));
  }
}
