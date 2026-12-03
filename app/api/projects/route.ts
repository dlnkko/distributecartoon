import { after, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 300;
import { getAuthUser } from "@/lib/auth";
import { listWorkspaceProjects, loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { normalizeAspectRatio, clampTotalDuration, createId } from "@/lib/ids";
import { ensureReferenceSlots } from "@/lib/refs";
import { songScriptText } from "@/lib/song";
import { scaleEstimatedSeconds } from "@/lib/timing";
import { libraryProject, projectNeedsBackgroundRecovery } from "@/lib/library-view";
import { recoverPendingVideos } from "@/lib/pipeline";
import { finishVideoEdit } from "@/lib/video-edit";
import { driveProduce } from "@/lib/produce";

// Polling while the tab is open also moves a generation forward. The lease keeps
// this from racing the cron worker.
function nudgeGenerations(projects: Project[]) {
  const live = projects.filter((project) => project.keepGenerating);
  if (!live.length) return;
  after(Promise.allSettled(live.map((project) => driveProduce(project.id, 40_000))));
}
import { createProject, deleteProject, resetStoryboard, saveProject, archiveReadyVideos } from "@/lib/store";
import { isDialogueLanguage, isVideoModel, isVisualStyle, type AspectRatio, type DialogueLanguage, type Project, type Scene, type VisualStyle, type WorkflowStep } from "@/lib/types";

export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (id) {
    const loaded = await loadOwnedProject(id);
    if ("response" in loaded) return loaded.response;
    nudgeGenerations([loaded.project]);
    try {
      const recovered = await recoverPendingVideos(loaded.project);
      return NextResponse.json(await finishOpenEdit(recovered));
    } catch {
      return NextResponse.json(loaded.project);
    }
  }
  const list = await listWorkspaceProjects(user);
  nudgeGenerations(list);
  const pending = list.filter(projectNeedsBackgroundRecovery);
  if (pending.length) {
    after(
      Promise.allSettled(
        pending.map(async (project) => {
          try {
            const recovered = await recoverPendingVideos(project);
            await finishOpenEdit(recovered);
          } catch {
            // The saved project stays on the board until the next visit.
          }
        }),
      ),
    );
  }
  return NextResponse.json(list.map(libraryProject));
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

export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    style?: VisualStyle;
    aspectRatio?: AspectRatio;
    workflowStep?: WorkflowStep;
  };
  const project = await createProject(
    body.style || "pixar",
    normalizeAspectRatio(body.aspectRatio),
    user.id,
    body.workflowStep === "song" ? "song" : "script",
  );
  return NextResponse.json(project);
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    projectId?: string;
    style?: VisualStyle;
    dialogueLanguage?: DialogueLanguage;
    aspectRatio?: AspectRatio;
    videoModel?: string;
    targetDurationSeconds?: number | null;
    durationAuto?: boolean;
    workflowStep?: WorkflowStep;
    songBrief?: string;
    songPerformance?: "voiceover" | "lipsync";
    scenes?: Scene[];
    clearScript?: boolean;
    clearSong?: boolean;
    resetGeneration?: boolean;
  };
  if (!body.projectId) return NextResponse.json({ error: "Missing project" }, { status: 400 });
  const loaded = await loadOwnedProject(body.projectId);
  if ("response" in loaded) return loaded.response;
  const { user, project } = loaded;
  if (body.clearScript || body.clearSong) {
    resetStoryboard(project);
    project.scriptText = "";
    project.scriptName = "";
    delete project.scriptSource;
    delete project.song;
    if (body.clearSong) project.targetDurationSeconds = 15;
    project.workflowStep = body.clearSong ? "song" : "script";
  }
  if (isVisualStyle(body.style)) project.style = body.style;
  if (isDialogueLanguage(body.dialogueLanguage)) project.dialogueLanguage = body.dialogueLanguage;
  if (body.aspectRatio) project.aspectRatio = normalizeAspectRatio(body.aspectRatio);
  if (isVideoModel(body.videoModel)) project.videoModel = body.videoModel;
  if (typeof body.targetDurationSeconds === "number" && !project.song && !body.clearSong) {
    project.targetDurationSeconds = clampTotalDuration(body.targetDurationSeconds);
    project.durationAuto = false;
    project.durationPending = false;
  }
  if (project.song && (body.songPerformance === "voiceover" || body.songPerformance === "lipsync")) {
    const requested = body.songPerformance === "lipsync" ? "voiceover" : body.songPerformance;
    const current = project.song.performance === "lipsync" ? "lipsync" : "voiceover";
    if (current !== requested) {
      project.song.performance = requested;
      resetStoryboard(project);
    } else if (!project.song.performance) {
      project.song.performance = requested;
    }
  }
  if (project.song && typeof body.songBrief === "string") {
    const brief = body.songBrief.trim();
    if (brief !== (project.song.productBrief || "")) {
      project.song.productBrief = brief;
      const selling = project.references.some(
        (item) => item.kind === "product" && (item.originalPublicPath || item.originalRemoteUrl),
      );
      const text = songScriptText(project.song, selling);
      if (text !== project.scriptText) {
        resetStoryboard(project);
        project.scriptText = text;
      }
      const product = project.references.find(
        (item) => item.kind === "product" && (item.originalPublicPath || item.originalRemoteUrl),
      );
      if (product) product.notes = brief;
    }
  }
  if (
    body.workflowStep === "script" ||
    body.workflowStep === "structure" ||
    body.workflowStep === "song" ||
    body.workflowStep === "setup" ||
    body.workflowStep === "review" ||
    body.workflowStep === "cast" ||
    body.workflowStep === "produce"
  ) {
    project.workflowStep = body.workflowStep;
  }
  if (project.workflowStep === "song") ensureReferenceSlots(project);
  if (Array.isArray(body.scenes)) {
    project.scenes = body.scenes.map((item, index) => ({
      id: String(item.id || createId("scene")),
      index: Number(item.index) || index + 1,
      title: String(item.title || `Scene ${index + 1}`),
      summary: String(item.summary || ""),
      location: String(item.location || ""),
      characterNames: Array.isArray(item.characterNames) ? item.characterNames.map(String) : [],
      extraNames: Array.isArray(item.extraNames) ? item.extraNames.map(String) : [],
      dialogue: Array.isArray(item.dialogue)
        ? item.dialogue.map((line) => ({
            speaker: String(line.speaker || ""),
            line: String(line.line || ""),
          }))
        : [],
      estimatedSeconds: Math.min(30, Math.max(2, Number(item.estimatedSeconds) || 3)),
      camera: String(item.camera || ""),
      shots: Array.isArray(item.shots)
        ? item.shots
            .map((shot) => ({
              seconds: Math.min(30, Math.max(1.5, Number(shot.seconds) || 2)),
              camera: String(shot.camera || ""),
              action: String(shot.action || ""),
            }))
            .filter((shot) => shot.action || shot.camera)
        : undefined,
    }));
    if (project.song) {
      project.scenes.forEach((scene) => {
        scene.dialogue = [];
      });
    } else {
      const scaled = scaleEstimatedSeconds(
        project.scenes.map((scene) => scene.estimatedSeconds || 0),
        project.targetDurationSeconds || 15,
      );
      project.scenes.forEach((scene, index) => {
        scene.estimatedSeconds = scaled[index] ?? scene.estimatedSeconds;
      });
    }
    if (body.resetGeneration) {
      archiveReadyVideos(project);
      project.batches = [];
      delete project.lastVideoFileName;
      delete project.lastVideoPublicPath;
      delete project.lastVideoRemoteUrl;
      delete project.joinedVideoFileName;
      delete project.joinedVideoPublicPath;
      delete project.joinedVideoRemoteUrl;
      delete project.joinedSource;
    }
  }
  if (!project.ownerId) project.ownerId = user.id;
  await saveProject(project);
  return NextResponse.json(project);
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  const loaded = await loadOwnedProject(id);
  if ("response" in loaded) return loaded.response;
  if (loaded.project.ownerId && loaded.project.ownerId !== loaded.user.id) {
    return NextResponse.json({ error: "Couldn't delete that folder. Only the owner can." }, { status: 403 });
  }
  try {
    await deleteProject(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't delete that folder.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
