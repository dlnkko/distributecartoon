import { NextResponse } from "next/server";
import { loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { extractScriptText } from "@/lib/script";
import { songScriptText } from "@/lib/song";
import { alignSongBrief, SONG_BRIEF_MAX_CHARS } from "@/lib/song-brief";
import { resetStoryboard, saveProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { takeWorkflowPrep } from "@/lib/workflow-limit";

export const runtime = "nodejs";
export const maxDuration = 300;

function hasProduct(project: Project) {
  return project.references.some((item) => item.kind === "product" && (item.originalPublicPath || item.originalRemoteUrl));
}

// Saves a brief for a song video and matches it to the song's clock. An empty
// brief removes it. Takes JSON { projectId, text } or a form with a file.
export async function POST(request: Request) {
  let projectId = "";
  let text = "";
  let name = "";
  if ((request.headers.get("content-type") || "").includes("multipart/form-data")) {
    const form = await request.formData();
    projectId = String(form.get("projectId") || "");
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Missing brief file." }, { status: 400 });
    if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "That brief is too large." }, { status: 413 });
    try {
      text = await extractScriptText(file);
    } catch {
      return NextResponse.json({ error: "Couldn't read that file. Use a txt, pdf, or docx." }, { status: 422 });
    }
    if (!text.trim()) return NextResponse.json({ error: "That file had no readable text." }, { status: 422 });
    name = file.name;
  } else {
    const body = (await request.json().catch(() => ({}))) as { projectId?: string; text?: string; name?: string };
    projectId = String(body.projectId || "");
    text = String(body.text || "");
    name = String(body.name || "");
  }
  if (!projectId) return NextResponse.json({ error: "Missing project." }, { status: 400 });
  const loaded = await loadOwnedProject(projectId);
  if ("response" in loaded) return loaded.response;
  const { user, project } = loaded;
  const song = project.song;
  if (!song) return NextResponse.json({ error: "Upload a song first." }, { status: 400 });
  const brief = text.replace(/\r/g, "").trim().slice(0, SONG_BRIEF_MAX_CHARS);

  if (!brief) {
    if (!song.brief && !song.beats?.length) return NextResponse.json({ project });
    delete song.brief;
    delete song.briefName;
    delete song.beats;
  } else {
    if (brief === song.brief?.trim() && song.beats?.length) return NextResponse.json({ project });
    const prep = await takeWorkflowPrep(user.id, "brief");
    if (!prep.ok) return NextResponse.json({ error: prep.error }, { status: prep.status });
    const productName = project.references.find((item) => item.kind === "product" && item.savedProductId)?.label || "";
    try {
      song.beats = await alignSongBrief(song, brief, { productName, signal: request.signal });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Couldn't match the brief to the song.";
      return NextResponse.json({ error: message.slice(0, 180) }, { status: 422 });
    }
    song.brief = brief;
    song.briefName = name || song.briefName || "brief.txt";
  }
  const script = songScriptText(song, hasProduct(project));
  if (script !== project.scriptText) {
    resetStoryboard(project);
    project.scriptText = script;
  }
  await saveProject(project);
  return NextResponse.json({ project });
}
