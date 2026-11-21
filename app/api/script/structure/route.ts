import { NextResponse } from "next/server";
import { loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { detectDialogueLanguage } from "@/lib/dialogue-detect";
import { quoteSpokenLines, structureScript } from "@/lib/script-structure";
import { resetStoryboard, saveProject } from "@/lib/store";
import { recommendedStorySeconds } from "@/lib/timing";

export const runtime = "nodejs";
export const maxDuration = 800;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { projectId?: string; text?: string; name?: string; storyMode?: "manual" | "automatic" };
  const source = body.text?.trim() || "";
  if (!body.projectId || !source) {
    return NextResponse.json({ error: "Missing script." }, { status: 400 });
  }
  const loaded = await loadOwnedProject(body.projectId);
  if ("response" in loaded) return loaded.response;
  const { project } = loaded;

  if (project.scriptSource === source && project.scriptText.trim() && project.scriptText !== source) {
    project.scriptText = quoteSpokenLines(project.scriptText);
    if (typeof project.recommendedDurationSeconds !== "number") {
      const recommended = recommendedStorySeconds(project.scriptText, source);
      project.recommendedDurationSeconds = recommended;
      project.targetDurationSeconds = recommended;
    }
    project.storyMode = "manual";
    project.workflowStep = "structure";
    await saveProject(project);
    return NextResponse.json({ project });
  }

  let screenplay = "";
  try {
    screenplay = await structureScript(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't read that document.";
    return NextResponse.json({ error: message.slice(0, 180) }, { status: 422 });
  }
  if (!screenplay.trim()) {
    return NextResponse.json({ error: "Couldn't read that document." }, { status: 422 });
  }

  if (screenplay !== project.scriptText) resetStoryboard(project);
  delete project.song;
  delete (project as { speechMode?: string }).speechMode;
  project.scriptSource = source;
  project.scriptText = screenplay;
  project.scriptName = body.name || project.scriptName || "pasted-script.txt";
  project.storyMode = "manual";
  const detected = detectDialogueLanguage(screenplay);
  if (detected) project.dialogueLanguage = detected;
  const recommended = recommendedStorySeconds(screenplay, source);
  project.recommendedDurationSeconds = recommended;
  project.targetDurationSeconds = recommended;
  project.workflowStep = "structure";
  await saveProject(project);
  return NextResponse.json({ project });
}
