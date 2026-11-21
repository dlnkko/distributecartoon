import { songCutSeconds } from "./song";
import type { Scene, SceneShot } from "./types";

function sizeOf(camera: string) {
  return camera.match(/wide shot|full shot|medium close-up|medium shot|close-up|insert/i)?.[0].toLowerCase() || "";
}

export function isFastCut(text: string) {
  return /\b(quick cuts?|rapid cuts?|smash cut|whip pan|flash cut|action cuts?|burst of cuts?)\b/i.test(text);
}

export function cameraHeight(camera: string) {
  return camera.match(/bird'?s eye|worm'?s eye|low angle|high angle|dutch|eye level/i)?.[0].toLowerCase() || "eye level";
}

export function sameCameraPerspective(left: string, right: string) {
  const size = sizeOf(left);
  return Boolean(size) && size === sizeOf(right) && cameraHeight(left) === cameraHeight(right);
}

function cameraNamedIn(text: string) {
  const size = text.match(/\b(extreme wide shot|wide shot|full shot|medium close-up|medium shot|close-up|insert)\b/i)?.[1];
  const height = text.match(/\b(low angle|high angle|eye level|dutch(?: angle)?|bird'?s eye)\b/i)?.[1];
  if (!size && !height) return "";
  return [height || "Eye level", size || "medium shot"].join(", ");
}

const COVERAGE = [
  "Eye level, wide shot",
  "Eye level, medium close-up",
  "Over the shoulder",
  "Eye level, close-up",
  "Tracking shot, full shot",
  "Low angle, medium shot",
  "High angle, medium shot",
];

function coverageCycle(people: number) {
  return COVERAGE.filter((camera) => people >= 2 || !/over the shoulder|two-shot/i.test(camera));
}

function differentAngle(camera: string, previous: string, people: number) {
  if (!previous || !sameCameraPerspective(camera, previous)) return camera;
  const cycle = coverageCycle(people);
  return cycle.find((item) => !sameCameraPerspective(item, previous)) || camera;
}

/** A shot the scene itself asks for, or the angle this beat needs. Consecutive beats do not repeat the same frame. */
export function cameraForCoverage(index: number, action: string, people: number, previous: string) {
  const named = cameraNamedIn(action);
  if (named) return differentAngle(named, previous, people);
  const openingSpace = index === 0 && /\b(door|knock|porch|outside|arrives?|street|hallway|across the)\b/i.test(action);
  const moving = index > 0 && /\b(walks?|runs?|enters?|leaves?|steps? (?:in|out|away)|crosses)\b/i.test(action);
  const chosen = openingSpace
    ? "Eye level, wide shot"
    : moving
      ? "Tracking shot, full shot"
      : coverageCycle(people)[index % coverageCycle(people).length];
  return differentAngle(chosen, previous, people);
}

function camerasFor(first: string, beats: string[]) {
  let previous = "";
  return beats.map((beat, index) => {
    const named = cameraNamedIn(beat) || (index === 0 ? cameraNamedIn(first) : "");
    const camera = named ? differentAngle(named, previous, 2) : cameraForCoverage(index, beat, 2, previous);
    previous = camera;
    return camera;
  });
}

const THRESHOLD = /\b(?:front door|doorway|doorbell|knocks?|knocking|porch|doorstep|front step|opens? (?:the |a |her |his |their )?door|answers? the door)\b/i;

function nameIn(sentence: string, name: string) {
  const escaped = name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return Boolean(escaped) && new RegExp(`\\b${escaped}\\b`, "i").test(sentence);
}

function nameList(names: string[]) {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/**
 * A door is two spaces. The person who opens it is inside.
 * Anyone else who has not stepped in is still outside.
 */
export function thresholdBlocking(text: string, names: string[]) {
  const cast = names.map((name) => name.trim()).filter((name) => name.length > 1 && !/^narrator$/i.test(name));
  if (!THRESHOLD.test(text) || cast.length < 2) return "";
  const sentences = text.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
  const inside = new Set<string>();
  const beside = new Set<string>();
  const entered = new Set<string>();
  let anchor = "";
  for (const sentence of sentences) {
    const present = cast.filter((name) => nameIn(sentence, name));
    if (/\b(?:opens?|opening|answers?)\s+(?:the\s+|a\s+|her\s+|his\s+|their\s+)?door\b|\bin the doorway\b/i.test(sentence)) {
      for (const name of present) inside.add(name);
      if (present[0]) anchor = present[0];
    }
    if (anchor && /\b(?:beside|next to|with|against)\s+(?:her|him|them)\b/i.test(sentence)) {
      for (const name of present) {
        if (!inside.has(name)) beside.add(name);
      }
    }
    if (/\b(?:steps?|comes?|walks?|goes?)\s+(?:in|inside|into)\b|\benters?\b/i.test(sentence)) {
      for (const name of present) entered.add(name);
    }
  }
  if (!inside.size) {
    return "The door separates the outside from the inside. A person who arrives or knocks stays outside until the action says they step in. The person who opens the door stays inside until they step out.";
  }
  const outside = cast.filter((name) => !inside.has(name) && !beside.has(name) && !entered.has(name));
  const bits = [`${nameList([...inside])} ${inside.size > 1 ? "are" : "is"} inside and at the door.`];
  if (beside.size) bits.push(`${nameList([...beside])} ${beside.size > 1 ? "stay" : "stays"} with ${anchor}.`);
  if (outside.length) {
    bits.push(
      `${nameList(outside)} ${outside.length > 1 ? "are" : "is"} outside the door and ${outside.length > 1 ? "have" : "has"} not entered.`,
    );
  }
  if (entered.size) bits.push(`${nameList([...entered])} ${entered.size > 1 ? "cross" : "crosses"} the threshold in this action.`);
  bits.push("The door stays between those two spaces until someone crosses it.");
  return bits.join(" ");
}

export function scriptAsksForCameras(script: string) {
  return /\b(close-?ups?|extreme close|wide shots?|medium(?: full)? shots?|medium close-ups?|full shots?|over[- ]the[- ]shoulders?|two-shots?|dolly|tracking shots?|low angles?|high angles?|primer(?:os)? planos?|plano (?:general|medio|americano|corto))\b/i.test(
    script || "",
  );
}

export type CoverageShot = { seconds: number; camera: string; action: string };

/** When the script names no cameras, a long exchange becomes several shots that fit the beat. */
export function coverageShots(input: {
  summary: string;
  camera: string;
  seconds: number;
  lines: number;
  people: number;
  names: string[];
  script: string;
  song: boolean;
}): CoverageShot[] {
  const seconds = Math.max(1, Math.round(input.seconds));
  const blocking = thresholdBlocking(input.summary, input.names);
  const withSpace = (action: string) => (blocking && !action.includes(blocking) ? `${blocking} ${action}` : action);
  const camera = input.camera.trim() || "Eye level, medium shot";
  const single: CoverageShot[] = [{ seconds, camera, action: withSpace(input.summary) }];
  if (input.song && seconds > 3) {
    const cuts = songCutSeconds(seconds);
    return cuts.map((value, index) => ({
      seconds: value,
      camera: index === 0 ? camera : ["Close-up", "Wide shot", "Low angle", "High angle", "Insert"][index % 5],
      action: withSpace(
        index === 0
          ? input.summary
          : `${input.summary} A new action in a different situation. Do not repeat the previous gesture.`,
      ),
    }));
  }
  if (input.song || scriptAsksForCameras(input.script) || input.lines < 3 || seconds < 8) return single;
  const count = Math.min(input.lines, Math.floor(seconds / 4), Math.ceil(input.lines / 2));
  if (count < 2) return single;
  const sizes = shareSeconds(seconds, count, 4);
  let previous = "";
  return sizes.map((value, index) => {
    const camera = cameraForCoverage(index, input.summary, input.people, previous);
    previous = camera;
    const action =
      index === 0
        ? withSpace(`${input.summary} This shot holds only its own lines.`)
        : withSpace(
            "Cut to the person speaking. Same place and the same sides of the space. They say this shot's line. Everyone else stays where they are and listens. The earlier action already finished.",
          );
    return { seconds: value, camera, action };
  });
}

function clauses(text: string) {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (sentences.length > 1) return sentences;
  const bits = text
    .split(/,\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 12);
  return bits.length > 1 ? bits : sentences;
}

function isHeldLook(text: string) {
  const clean = text.trim();
  if (!clean) return true;
  if (/\b(walks?|runs?|grabs?|opens?|closes?|hands|inhales?|exhales?|pours?|stands?|sits?|turns?|slams?|signs?|steps?|reaches?|picks?|puts?|sets?|lifts?|pushes?|pulls?|enters?|leaves?|packs?|uncaps?|breathes?|speaks?|says|asks|shouts?|leans?|clicks?|types?|writes?|drags?|lies|alarms?|blares?)\b/i.test(clean)) {
    return false;
  }
  return /\b(looks?|stares?|gazes?|eyes (?:drop|meet|lock|close)|freezes?|frozen|nods?|pauses?|watches?|studies|silence|silent|expression|goes pale)\b/i.test(clean);
}

function storyBeats(summary: string) {
  const parts = clauses(summary);
  const beats: string[] = [];
  for (const part of parts.length ? parts : ["The action continues in the same place."]) {
    const sentence = /[.!?]$/.test(part) ? part : `${part}.`;
    if (isHeldLook(sentence) && beats.length) {
      const lead = beats[beats.length - 1].replace(/[. ]+$/, "");
      beats[beats.length - 1] = `${lead}. During the line, ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
      continue;
    }
    beats.push(sentence);
  }
  return beats;
}

function shareSeconds(total: number, count: number, minimum: number) {
  const floor = Math.max(1, minimum);
  const safe = Math.max(floor, Math.round(total));
  const room = Math.max(1, Math.floor(safe / floor));
  const used = Math.min(count, room);
  const each = Math.floor(safe / used);
  const values = Array.from({ length: used }, () => each);
  values[values.length - 1] += safe - each * used;
  return values.map((value) => Math.max(floor, value));
}

export function planShots(scene: Pick<Scene, "summary" | "camera" | "estimatedSeconds">): SceneShot[] {
  const fast = isFastCut(`${scene.summary || ""} ${scene.camera || ""}`);
  const seconds = Math.max(1, Math.round(scene.estimatedSeconds || 4));
  const minimum = Math.min(fast ? 2 : 3, seconds);
  const beats = storyBeats(scene.summary || "");
  const onlyLook = beats.length === 1 && isHeldLook(beats[0]);
  const sizes = shareSeconds(onlyLook ? Math.min(5, Math.max(minimum, seconds)) : seconds, beats.length, minimum);
  const cameras = camerasFor(scene.camera || "", beats.slice(0, sizes.length));
  const used = beats.slice(0, sizes.length);
  if (beats.length > used.length) {
    used[used.length - 1] = `${used[used.length - 1].replace(/[. ]+$/, "")}. ${beats.slice(used.length).join(" ")}`;
  }
  return sizes.map((value, index) => ({
    seconds: value,
    camera: cameras[index],
    action: used[index],
  }));
}

export function ensureSceneShots(scene: Scene): Scene {
  const fast = isFastCut(`${scene.summary || ""} ${scene.camera || ""}`);
  const seconds = Math.max(1, Math.round(Number(scene.estimatedSeconds) || 4));
  const minimum = Math.min(fast ? 2 : 3, seconds);
  const seeded = (scene.shots || []).filter((shot) => shot.action?.trim() || shot.camera?.trim());
  const planned = planShots({ summary: scene.summary, camera: scene.camera, estimatedSeconds: seconds });
  const base = seeded.length
    ? seeded.map((shot) => ({
        seconds: Math.max(1, Math.round(shot.seconds || minimum)),
        camera: shot.camera.trim(),
        action: shot.action.trim(),
      }))
    : planned;
  const spoken = (scene.dialogue || []).some((line) => line.line?.trim());
  const shots = base.map((shot) => {
    if (!isHeldLook(shot.action)) return shot;
    if (spoken && base.length === 1) return shot;
    return { ...shot, seconds: Math.min(5, Math.max(minimum, shot.seconds)) };
  });
  let sum = shots.reduce((total, shot) => total + shot.seconds, 0);
  const gap = seconds - sum;
  if (gap > 0 && shots.length) {
    const host = shots.findIndex((shot) => !isHeldLook(shot.action));
    const index = host >= 0 ? host : 0;
    shots[index] = { ...shots[index], seconds: shots[index].seconds + gap };
  } else if (gap < 0) {
    let overflow = -gap;
    for (let index = shots.length - 1; index >= 0 && overflow > 0; index -= 1) {
      const room = shots[index].seconds - 1;
      if (room <= 0) continue;
      const cut = Math.min(room, overflow);
      shots[index] = { ...shots[index], seconds: shots[index].seconds - cut };
      overflow -= cut;
    }
  }
  sum = shots.reduce((total, shot) => total + shot.seconds, 0);
  return {
    ...scene,
    estimatedSeconds: Math.min(seconds, sum || seconds),
    camera: shots[0]?.camera || scene.camera,
    shots: shots.filter((shot) => shot.seconds > 0),
  };
}
