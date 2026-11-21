import type { Project } from "@/lib/types";
import { durableVideoSrc, realKieVideoTaskId } from "@/lib/video-jobs";

export function projectNeedsBackgroundRecovery(project: Project) {
  if (project.keepGenerating) return false;
  const edit = project.videoEdit?.status;
  if (edit === "generating" || edit === "splicing") return true;
  return project.batches.some((batch) => {
    if (durableVideoSrc(batch)) return false;
    return Boolean(batch.videoRemoteUrl || realKieVideoTaskId(batch.kieVideoTaskId));
  });
}

// The library only needs titles, paths, and status. Prompts and scripts stay on the single-project read.
export function libraryProject(project: Project): Project {
  const script = project.scriptText?.trim();
  return {
    ...project,
    scriptText: script ? "1" : "",
    scriptSource: undefined,
    storyBrief: undefined,
    messages: [],
    scenes: [],
    pendingQuestions: [],
    characters: project.characters.map((character) => ({ ...character, description: "" })),
    batches: project.batches.map((batch) => ({
      ...batch,
      videoPrompt: "",
      framePrompt: "",
      pacingNotes: "",
      cameraPlan: "",
      seenContinuity: undefined,
      voiceRefs: undefined,
      failures: undefined,
    })),
    song: project.song ? { ...project.song, lyrics: "", words: undefined, lines: undefined, timedLyrics: undefined } : undefined,
  };
}
