import { linesFromBlock } from "./script-cues";
import { quoteSpokenLines } from "./script-structure";
import type { Project } from "./types";

/** A line the script marks VO stays voice-over: the voice is heard and that mouth stays closed. */
export function stampScriptVoiceover(project: Project) {
  if (project.song) return;
  const keyOf = (line: string) => line.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const marked = new Map<string, string>();
  for (const line of linesFromBlock(quoteSpokenLines(project.scriptText || ""))) {
    if (!line.voiceover) continue;
    const key = keyOf(line.line);
    if (key) marked.set(key, line.speaker);
  }
  if (!marked.size) return;
  for (const scene of project.scenes) {
    let stamped = false;
    scene.dialogue = (scene.dialogue || []).map((line) => {
      const speaker = marked.get(keyOf(line.line || ""));
      if (!speaker) return line;
      stamped = true;
      const named = !/^(?:narrator|vo)$/i.test(speaker);
      const current = line.speaker || "";
      return {
        ...line,
        speaker: named && /^(?:narrator|vo)$/i.test(current) ? speaker : current || speaker,
        voiceover: true,
      };
    });
    if (stamped && !/mouth stays closed|mouth closed|no lipsync/i.test(scene.summary || "")) {
      scene.summary = `${(scene.summary || "").trim()} This voice-over is heard and that speaker's mouth stays closed.`.trim();
    }
  }
}
