import { NextResponse } from "next/server";
import { loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { detectDialogueLanguage } from "@/lib/dialogue-detect";
import { resetStoryboard, saveProject } from "@/lib/store";
import { quoteSpokenLines } from "@/lib/script-structure";

export async function POST(request: Request) {
  const body = (await request.json()) as { projectId?: string; text?: string; name?: string; quoteDialogue?: boolean; storyMode?: "manual" | "automatic" };
  if (!body.projectId || !body.text?.trim()) {
    return NextResponse.json({ error: "Missing script." }, { status: 400 });
  }
  const loaded = await loadOwnedProject(body.projectId);
  if ("response" in loaded) return loaded.response;
  const { project } = loaded;
  const nextText = body.quoteDialogue ? quoteSpokenLines(body.text.trim()) : body.text.trim();
  if (nextText !== project.scriptText) resetStoryboard(project);
  delete project.song;
  delete (project as { speechMode?: string }).speechMode;
  project.scriptText = nextText;
  project.scriptName = body.name || project.scriptName || "pasted-script.txt";
  if (body.storyMode === "manual" || body.storyMode === "automatic") {
    project.storyMode = body.storyMode;
    if (body.storyMode === "automatic") delete project.scriptSource;
  }
  const detected = detectDialogueLanguage(nextText);
  if (detected) project.dialogueLanguage = detected;
  await saveProject(project);
  return NextResponse.json({ project });
}
