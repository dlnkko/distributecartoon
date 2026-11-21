import { createHash } from "node:crypto";
import { getSecrets } from "./config";
import { isJunkPlace, keepsPreviousPlace } from "./places";
import { productUnderstandingBrief } from "./product-facts";
import { SONNET_MODEL, sonnetText } from "./sonnet";
import { saveProject } from "./store";
import { storyArc } from "./timing";
import type { Project } from "./types";

export const STORY_MODEL = SONNET_MODEL;

function scriptKey(project: Project) {
  const read = (project.references || [])
    .filter((item) => item.kind === "product")
    .map((item) => item.productRead || "")
    .join("\n");
  return createHash("sha256")
    .update(`screenplay-v3\n${project.storyMode || ""}\n${project.targetDurationSeconds || 0}\n${project.style}\n${project.scriptText}\n${read}`)
    .digest("hex")
    .slice(0, 20);
}

function briefText(payload: { content?: Array<{ type?: string; text?: string }> }) {
  return (payload.content || [])
    .filter((block) => block.type === "text" && block.text?.trim())
    .map((block) => block.text?.trim() || "")
    .join("\n")
    .trim();
}

function anthropicHeaders(apiKey: string) {
  const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID?.trim() || "wrkspc_0129j5LedZdN7uikpR2QLKMc";
  return {
    "content-type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
    "anthropic-workspace-id": workspaceId,
  };
}

async function requestBrief(apiKey: string, project: Project, signal: AbortSignal | undefined, effort: boolean) {
  const script = project.scriptText.slice(0, 40000);
  const songTake = project.song ? 1000 + Math.floor(Math.random() * 9000) : 0;
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: anthropicHeaders(apiKey),
    body: JSON.stringify({
      model: STORY_MODEL,
      max_tokens: 16000,
      ...(effort ? { output_config: { effort: "high" } } : {}),
      system: [
        "You are the story editor. A voiceover, a screenplay, a timed list, or a short concept all become the same directing note in English, under 500 words. Use these labels, in this order, each on its own line: AIM, ABOUT, PROBLEM, SOLUTION, PICTURES.",
        "AIM is one sentence: what this film is for. An ad names what it is selling and the one change it wants believed. A story names what changes in the person. Do not write a slogan.",
        "ABOUT is what happens, in two sentences, in the order it happens.",
        "PROBLEM is the trouble already happening: who it hurts, and why the obvious plan fails. Do not solve it in this section.",
        "SOLUTION is the fix and the moment it is actually used. If a product or an app is the fix, it shows up here, used the way a person would use it, in the place that use would happen. Then what follows, where that result would really be seen.",
        "PICTURES is the film in order. One sentence per beat. Each sentence names the place, who is in frame, which side of a threshold they are on, and the physical action. A two-line note or a messy paragraph still becomes one film here: the pictures show the problem, then the solution being used. Do not stage a person reading the script to the camera. The length in the request is the length the user chose. Do not treat the script as too long or too short. If the user already listed the shots, the rows, the times, or the scenes, that is a manual script. PICTURES is that list, fitted into the chosen length. Keep their visuals and copy their spoken lines, in quotes, in that order. A beat with no spoken line stays silent. Shorten pauses and holds so more of their material fits. Shorten pauses and holds so every spoken line fits. Do not drop a spoken line. A repeated hold can be shorter. An unused alternate stays out. A note that changes no picture and no spoken line stays out. Do not invent a scene they did not write. Do not move a line to another moment. Do not replace their event with a different one. Do not open an arrival with the visitor already inside.",
        "When they already listed the pictures and the lines, fit that list into the target. Do not add a scene they did not write. When they wrote only a concept, a few ideas and not a storyboard, you write the pictures and shape PICTURES to the target length. Open on the problem already in motion. Do not add a calm introduction before it. A turn makes the conflict harder. Then the solution is used where someone would really use it, including in the middle of the event if that is when this product would be used. Then stay with the change long enough to see it. If the change is the rest of that same event, stay in the event. A later minute of the same situation stays in the same place, on the same ground. Time can pass there. A new place is only when they go somewhere else. Do not invent a second environment to mark that time, and do not rename the ground they are already standing on. Do leave when the next action would not happen in that room. A laptop, a call, a meal, or sleep happens where a person would really do it. When a beat is a day or more later, a few days later, or weeks later, name different clothes from before that jump, even in the same room. Face and hair stay. A few minutes later keeps the same clothes. If the product was already on someone, it stays where it was left, including the next morning, until a scene takes it off. Clothes stay with the place. They change when the place changes. Face and hair stay. It is still this story, not a tour of unrelated days. Use the time map in the request. Do not solve the story in the opening. Do not add a slogan or a health claim.",
        "This story shape is the same for Pixar, claymation, and realistic. The style changes the look of the picture, not the hook, the knot, the close, or the places.",
        "A part may move to another place when the story takes them somewhere else, in the opening, the middle, or the ending. A later minute of the same situation stays in the place already named, on the same ground. For each beat, name the place, who is in frame, how far apart they are, and what the body does. Reuse that exact place name while they are still there, and again when the story returns.",
        "A door, a doorway, and a gate are two spaces. The person who opens the door is inside. A person who arrives, knocks, or is met there is outside, and has not entered, until a later beat says they step in. Name which side each body is on. Do not start the visitor already inside the room. The same rule applies to a car, a window, and any other threshold: say which side each person is on.",
        "When the script names no cameras, the pictures still change angle with the beat. Use a wider shot when the room, the distance, or a doorway matters. Use a closer shot on the face the line belongs to. Use a move when someone walks, enters, or leaves. Do not hold one angle across a whole conversation.",
        project.song
          ? `This script is a transcribed song. Take ${songTake}. The lyrics are one story, in the order they are sung. ${project.song.performance === "lipsync" ? "Gemini heard the mp3 and wrote one row per picture, split by song part, with the time and the exact words. Each picture is that row. The situation is what those words are about. The person lipsyncs that row and no other words. Do not put them at a mic unless the lyric itself puts them there." : "Nobody sings, mouths the words, or performs. Mouths stay closed. The song is the only audio."} Every picture is 2 or 3 seconds, one new action, and a new situation when the line moves. Do not repeat the previous gesture. The place and the clothes stay until the lyric itself takes them somewhere else. When the line moves, change the situation. Do not keep the same room just because the section has not changed. A jump of a day or more still changes the clothes, and you name the new ones. Face and hair stay. When the story does need another place, that is when the clothes change to fit it. Do not invent a trip just to connect two times. Face and hair stay. Inside a section, a line that names a different action is its own shot. A line that names an object, a place, or a physical action keeps that. A line that only names a feeling or a relationship gets one concrete everyday cause. Take ${songTake} must not use the first obvious cause for those lines, and it must not repeat the cause or the prop a previous take would pick. The place can stay. Another upload of this same lyric has to be able to show a different cause and still be this story. ${project.song.performance === "lipsync" ? "The spoken line in each picture is only the lyric sung during those 2 or 3 seconds." : "Do not add spoken lines."}`
          : "If the script already has spoken lines, copy those lines and do not replace them. Fit them into the target length. Shorten pauses, holds, and action so every spoken line fits. Do not drop a spoken line. Do not add a line they did not write. If the script has no lines, it is a concept: decide from the situation. A moment where people can talk gets the specific words that pain or that change would pull out of them. A moment where speech would break the action stays visual, and the next person who can speak names it. Do not invent a conversation the moment would not have. The words are specific to this pain, this audience, and this situation. A reaction to a reply, a spoken line, or a sound comes after that cause is heard. Do not picture the reaction first.",
        "Each later part starts from the consequence of the previous beat.",
        "If the product brief has WHEN IT IS USED, that situation is where the use belongs. Put that action there. Do not move it into a conversation that happens at another time. Do not add a health claim.",
        "Do not write camera tags, @Image tags, or a video prompt.",
      ].join(" "),
      messages: [
        {
          role: "user",
          content: `Style: ${project.style}. Target: ${project.targetDurationSeconds || 15} seconds.\nTurn this input into AIM, ABOUT, PROBLEM, SOLUTION, and PICTURES.\n${storyArc(project.targetDurationSeconds || 15)}\n${project.song ? `Song take: ${songTake}. Stage each vague line for this take.\n` : project.storyMode === "automatic" ? "MODE: automatic. The user wrote a short concept, not a storyboard. You write the pictures. The film fills the target length.\n" : project.storyMode === "manual" ? "MODE: manual. The user wrote the pictures and the lines. The target length is the film. Fit those pictures and those spoken lines into it. Keep every spoken line. Shorten the pauses and the action so they fit that length. Do not drop a spoken line. A line marked VO, V.O., or Voiceover stays with that speaker. The voice is heard and that person's mouth stays closed. Do not invent a scene they did not write.\n" : ""}\n${productBlock(project)}SCRIPT:\n${script}`,
        },
      ],
    }),
  });
  const payload = (await response.json().catch(() => null)) as {
    content?: Array<{ type?: string; text?: string }>;
    error?: { message?: string };
  } | null;
  if (!response.ok) {
    const message = payload?.error?.message || `Story reading failed (${response.status}).`;
    const error = new Error(message);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  const text = payload ? briefText(payload) : "";
  if (!text) throw new Error("The story reading came back empty.");
  return text;
}

export async function ensureStoryBrief(project: Project, signal?: AbortSignal) {
  const key = scriptKey(project);
  if (project.storyBrief?.trim() && project.storyBriefKey === key) return project.storyBrief;
  const { claudeApiKey } = getSecrets();
  if (!claudeApiKey) throw new Error("CLAUDE_API_KEY is missing.");
  console.info("story reader", STORY_MODEL);
  let brief = "";
  try {
    brief = await requestBrief(claudeApiKey, project, signal, true);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
    const message = error instanceof Error ? error.message : "";
    if (status !== 400 || !/output_config|effort/i.test(message)) throw error;
    brief = await requestBrief(claudeApiKey, project, signal, false);
  }
  project.storyBrief = brief;
  project.storyBriefKey = key;
  await saveProject(project);
  return brief;
}

function productSceneKey(project: Project) {
  const products = (project.references || [])
    .filter((item) => item.kind === "product")
    .map((item) => `${item.label}|${item.productRead || ""}|${item.imageNote || ""}|${item.originalRemoteUrl || item.originalPublicPath || ""}`)
    .join("\n");
  const scenes = (project.scenes || [])
    .map((scene) =>
      [
        scene.index,
        scene.title,
        scene.summary,
        ...(scene.shots || []).map((shot) => shot.action),
        ...(scene.dialogue || []).map((line) => line.line),
      ].join("|"),
    )
    .join("\n");
  return createHash("sha256")
    .update(`solution-v2\n${(project.storyBrief || "").slice(0, 500)}\n${products}\n${scenes}`)
    .digest("hex")
    .slice(0, 20);
}

function sceneCard(project: Project) {
  return (project.scenes || [])
    .map((scene) => {
      const shots = (scene.shots || []).map((shot) => shot.action).join(" ");
      const lines = (scene.dialogue || []).map((line) => `${line.speaker}: ${line.line}`).join(" | ");
      return `${scene.index}. ${[scene.title, scene.location, scene.summary, shots, lines].filter(Boolean).join(" ")}`
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 700);
    })
    .join("\n");
}

function parseShownScenes(text: string) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return [];
  try {
    const payload = JSON.parse(match[0]) as { scenes?: unknown[] };
    return [...new Set((payload.scenes || []).map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0))];
  } catch {
    return [];
  }
}

function productBlock(project: Project) {
  const understood = productUnderstandingBrief(project);
  return understood ? `${understood}\n\n` : "";
}

async function requestProductScenes(apiKey: string, project: Project, signal: AbortSignal | undefined, effort: boolean) {
  const products = (project.references || []).filter((item) => item.kind === "product");
  const named = products
    .map((item) => item.productRead?.trim() || item.imageNote?.trim() || item.label.trim())
    .filter(Boolean)
    .join("\n\n");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: anthropicHeaders(apiKey),
    body: JSON.stringify({
      model: STORY_MODEL,
      max_tokens: 800,
      ...(effort ? { output_config: { effort: "high" } } : {}),
      system: [
        "Decide which scenes put this exact product in frame.",
        "This product is the solution. The scenes before that turn are the problem. Pain, strain, a failed remedy, and reaching for something else do not put this product in frame.",
        "An old pack, a generic bottle, a rival shaker, or any failed remedy in the problem is not this product. Count a scene only when the action is using this exact product, or this product is already on and still visible.",
        "A tin, a balm, a pill, a tablet strip, a carton, a bottle, or any other object is not this product unless the action says it is this product. Count a scene only when the action is using this product, or this product is already on and still visible.",
        "PRODUCT includes WHAT IT IS. That line is the definition: a garment, a brace, a bottle, or whatever the page and the photo show. Count a scene only when the thing in frame is that same object. A different kind of thing does not count: pills, a balm, or a tin are not a garment, and a shirt is not a medicine.",
        "A scene that only talks about the product does not count. Once it is on, later scenes keep it until a scene takes it off.",
        "If this stretch is still the problem, return an empty list.",
        'Return JSON only: {"scenes":[2,4]}',
      ].join(" "),
      messages: [
        {
          role: "user",
          content: `STORY:\n${(project.storyBrief || "No story reading.").slice(0, 1200)}\n\nPRODUCT:\n${named}\n\nSCENES:\n${sceneCard(project)}`,
        },
      ],
    }),
  });
  const payload = (await response.json().catch(() => null)) as {
    content?: Array<{ type?: string; text?: string }>;
    error?: { message?: string };
  } | null;
  if (!response.ok) {
    const message = payload?.error?.message || `Product read failed (${response.status}).`;
    const error = new Error(message);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return parseShownScenes(payload ? briefText(payload) : "");
}

/** Scene indexes where the attached product is in frame, read by Sonnet from the scene action. */
export async function ensureProductScenes(project: Project, signal?: AbortSignal) {
  const key = productSceneKey(project);
  if (project.productShownKey === key && project.productShownIndexes) return project.productShownIndexes;
  const products = (project.references || []).filter(
    (item) => item.kind === "product" && Boolean(item.originalRemoteUrl || item.originalPublicPath),
  );
  if (!products.length || !project.scenes.length) {
    project.productShownIndexes = [];
    project.productShownKey = key;
    return project.productShownIndexes;
  }
  const { claudeApiKey } = getSecrets();
  if (!claudeApiKey) return project.productShownIndexes || [];
  console.info("product scenes", STORY_MODEL);
  let shown: number[] | undefined;
  try {
    shown = await requestProductScenes(claudeApiKey, project, signal, true);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
    const message = error instanceof Error ? error.message : "";
    if (status === 400 && /output_config|effort/i.test(message)) {
      shown = await requestProductScenes(claudeApiKey, project, signal, false);
    } else {
      console.warn("product scenes", project.id, message);
      return project.productShownIndexes || [];
    }
  }
  const known = new Set(project.scenes.map((scene) => scene.index));
  project.productShownIndexes = (shown || []).filter((index) => known.has(index));
  project.productShownKey = key;
  await saveProject(project);
  return project.productShownIndexes;
}

function placeKey(project: Project) {
  const scenes = (project.scenes || []).map((scene) => `${scene.index}|${scene.title || ""}|${scene.summary || ""}`).join("\n");
  return createHash("sha256").update(scenes).digest("hex").slice(0, 20);
}

function parsePlaces(text: string) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return [];
  try {
    const payload = JSON.parse(match[0]) as { places?: Array<{ index?: unknown; place?: unknown }> };
    return (payload.places || [])
      .map((item) => ({ index: Number(item.index), place: String(item.place || "").replace(/\s+/g, " ").trim() }))
      .filter((item) => Number.isInteger(item.index) && item.index > 0);
  } catch {
    return [];
  }
}

/** One physical set per scene, named by Claude from the action. The same set keeps the same name. */
export async function ensureScenePlaces(project: Project, signal?: AbortSignal) {
  if (!project.scenes.length) return;
  const key = placeKey(project);
  if (project.placeReadKey === key) return;
  const { claudeApiKey } = getSecrets();
  if (!claudeApiKey) return;
  console.info("scene places", STORY_MODEL);
  let text = "";
  try {
    text = await sonnetText(
      [
        "Name the physical set the camera is in for every scene.",
        "Read the action. A label left over from an earlier room is wrong once they have left it. If this action would not happen in the room named so far, name the room where a person would actually do it.",
        "When someone leaves a room, the next scene is the place the action is in now. Name it from what that action shows, not from the room they left.",
        "A few minutes later, a closer shot, or a different word for the same ground is still that set. Copy the earlier place name. Do not invent a second name for one stretch of ground, and do not turn a ridge and the flat beside it into two environments.",
        "A new name is only when the action goes somewhere else, such as indoors, into a vehicle, or into another building.",
        "Reuse one short place name, two or three words, and copy that exact name every time the story is in that same set, including after a time jump.",
        "Do not use a clock, a scene number, or a beat name as the place.",
        "An end card with no room gets an empty place.",
        'Return JSON only: {"places":[{"index":1,"place":"name"}]}',
      ].join(" "),
      `SCENES:\n${sceneCard(project)}`,
      { maxTokens: 2000, signal },
    );
  } catch (error) {
    console.warn("scene places", project.id, error instanceof Error ? error.message : error);
    return;
  }
  const places = parsePlaces(text);
  if (places.length < Math.ceil(project.scenes.length * 0.6)) return;
  const known = new Set(project.scenes.map((scene) => scene.index));
  for (const item of places) {
    if (!known.has(item.index)) continue;
    const scene = project.scenes.find((entry) => entry.index === item.index);
    if (!scene) continue;
    const name = item.place.replace(/^(?:the|a|an)\s+/i, "").slice(0, 48);
    if (!name || isJunkPlace(name)) {
      if (/\bend\s*card\b/i.test(`${scene.title} ${scene.summary}`)) scene.location = "";
      continue;
    }
    scene.location = name;
  }
  let carried = "";
  for (const scene of project.scenes) {
    const blob = [scene.title, scene.summary, ...(scene.shots || []).map((shot) => shot.action || "")].join(" ");
    if (carried && scene.location && keepsPreviousPlace(blob)) {
      scene.location = carried;
      continue;
    }
    carried = scene.location || "";
  }
  project.placeReadKey = key;
  await saveProject(project);
}
