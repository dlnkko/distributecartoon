import { SONNET_MODEL, sonnetText } from "./sonnet";
import { cleanPromptSyntax } from "./style";

function sceneBlocks(text: string) {
  const matches = [...text.matchAll(/\bSCENE\s+\d+\s*(?:\([^)\n]*\)|\|\s*Duration:)/gi)];
  if (!matches.length) return [text];
  return matches.map((match, index) => {
    const start = match.index || 0;
    const end = index + 1 < matches.length ? matches[index + 1].index || text.length : text.length;
    return text.slice(start, end);
  });
}

function tagsIn(value: string) {
  return [...value.matchAll(/@(?:Video|Image)\d+/gi)].map((match) => match[0].toLowerCase());
}

function quotedLines(text: string) {
  return [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

function sameQuotes(draft: string, revised: string) {
  const left = quotedLines(draft);
  const right = quotedLines(revised);
  if (left.length !== right.length) return false;
  return left.every((line, index) => line === right[index]);
}

function keepDialogueLanguage(draft: string, revised: string) {
  const lead = draft.match(/^The dialogues are in [A-Za-z]+(?: [A-Za-z]+)?\./)?.[0] || "";
  if (!lead) return revised;
  const rest = revised.replace(/The dialogues are in [A-Za-z]+(?: [A-Za-z]+)?\.?\s*/gi, "").trim();
  return `${lead}\n${rest}`.replace(/[^\S\n]{2,}/g, " ").trim();
}

function tightenPrompt(text: string) {
  const next = text
    .replace(/Use this photo as the set every time the story is here, including when it comes back later\.?/gi, "")
    .replace(/Match (?:its|that photo: same) walls, doors, furniture, and layout\.?/gi, "")
    .replace(/A scene set somewhere else leaves this tag out\.?/gi, "")
    .replace(/Keep the distance the action states, including far apart\.?/gi, "")
    .replace(/No product or package appears in this scene\.?/gi, "")
    .replace(/Speech and action fill all \d+ seconds, from the first frame to the last\. No pause, no frozen look, and no silent tail\.?/gi, "")
    .replace(/Name this tag only in a scene whose action has it in (?:a hand, on a surface, or )?in frame\. Every other scene leaves the tag out\.?/gi, "")
    .replace(/This face stays on this tag\. Do not give it to anyone else\.?/gi, "")
    .replace(/Reference tags stay fixed for the whole film:?/gi, "")
    .replace(/Gaze must not be directed at lens unless explicitly stated\.?/gi, "")
    .replace(/,?\s*the same moment played again if it was under 3 seconds\.?/gi, "")
    .replace(/[^\S\n]{2,}/g, " ")
    .replace(/[ \t]+([,.])/g, "$1")
    .trim();
  return cleanPromptSyntax(next);
}

function sameSceneTags(draft: string, revised: string) {
  const left = sceneBlocks(draft);
  const right = sceneBlocks(revised);
  if (left.length !== right.length) return false;
  return left.every((block, index) => {
    const revisedTags = new Set(tagsIn(right[index] || ""));
    return tagsIn(block).every((tag) => revisedTags.has(tag));
  });
}

function continuityLines(text: string) {
  return [...text.matchAll(/Continuity: [^ \n][^\n]*/g)].map((match) => match[0].replace(/\s+/g, " ").trim());
}

export async function refineSeedancePrompt(draft: string, priorPrompt = "", storyBrief = "", seen = "") {
    const trimmed = draft.trim();
    if (!trimmed) return draft;
    const sung = /lip syncs the lyrics of @Audio1 from second|nobody lip syncs/i.test(trimmed);
  const prior = priorPrompt.trim();
  const sight = seen.trim();
  try {
    console.info("seedance prompt model", SONNET_MODEL);
    const instructions = [
      "Revise this Seedance prompt. Return only the prompt. Keep it in this shape: the dialogue-language line, then [GLOBAL SETUP], then [CONTINUITY RULE], then [CHARACTER ROLES & POSITIONS], then [SCENE BREAKDOWN].",
      sung
        ? "Each scene stays `SCENE N | Duration: Xs | Shot: ...`, then `- CAMERA:`, then `- ENVIRONMENT:` or `- CONTINUITY:`, then `- ACTION:`. There is no DIALOGUE section. The ACTION names who lip syncs the lyrics of @Audio1 and the seconds. Keep that sentence word for word. Do not write that nobody lip syncs, and do not close the mouth."
        : /@Image\d+/.test(trimmed)
        ? "Each scene stays `SCENE N | Duration: Xs | Shot: ...`, then `- CAMERA:`, then `- ENVIRONMENT:` or `- CONTINUITY:`, then `- ACTION:`, then `- DIALOGUE:`. Dialogue lines sit under DIALOGUE, each as `  - @Image: \"line\"`. Do not put a spoken line on the ACTION line."
        : "Each scene stays `SCENE N | Duration: Xs | Shot: ...`, then `- CAMERA:`, then `- ENVIRONMENT:` or `- CONTINUITY:`, then `- ACTION:`, then `- DIALOGUE:`. Dialogue lines sit under DIALOGUE, each naming the person in words and then the quoted line. Do not put a spoken line on the ACTION line. Do not add an @Image tag.",
      /@Image\d+/.test(trimmed)
        ? "In CHARACTER ROLES & POSITIONS, keep one bullet per character, place, and product already listed. Each bullet is the tag, who it is, and the position already written. Do not invent a person, a vehicle, or a place."
        : "In CHARACTER ROLES & POSITIONS, keep one bullet per character, place, and product already listed. Each bullet keeps the written description and the position. Do not invent a person, a vehicle, or a place. Do not add an @Image tag.",
      "Write visible action. A vague finish becomes the last sip or the last bite, then the hand lowers. A vehicle that pulls away accelerates and drives out of the frame. Name the place already in the draft instead of saying room. Keep positions until the action moves someone.",
      "Acting stays cinematic. Keep every voice tone and every microexpression already in the draft. If a spoken line has no face acting yet, add one short face beat before the words: eyes, brows, mouth, or breath. Keep each speaker's voice grain the same. Do not flatten the performance.",
      "Keep every shot. Do not merge scenes that use different cameras into one shot. Keep camera variety: consecutive scenes use a different size or angle. Keep any sentence that says who is outside a door and who is inside. Do not move a person into the room when the draft says they have not entered.",
      "When these scenes change feeling, add one Tone line under GLOBAL SETUP, using the feeling, the light, and the people this draft already shows.",
      "A named person keeps one face for the whole film. Age, hair, skin, and features stay locked. Do not reinvent a wife, a friend, or anyone else between scenes or parts.",
      "The attached product is the solution only. Leave it out of problem beats. If the draft already says a failed or old remedy is generic, keep that. Never put the attached product into a frustration beat with the old pack.",
      /realistic handheld shaky camera, raw iphone footage/i.test(trimmed)
        ? "Keep 'realistic handheld shaky camera, raw iphone footage.' on every scene that already opens with it, and at the top when the draft puts it there. Do not add it to a scene that does not have it. In those scenes the camera is an iPhone a character is holding. It may move to focus on something or to show something. Do not turn that scene into a locked tripod shot."
        : "",
      /@Image\d+/.test(trimmed)
        ? "A product image stays only in a scene that already has it. When it sits on a surface the action names, say that tag rests flat on that surface. When a person handles it, it stays in their hands. Leave it out of every other scene. When a scene says the product is still visible after it was used, keep that sentence and its tag."
        : "When the draft describes a product in words, keep that description. Leave the product out of a scene that does not already use it. When a scene says the product is still visible after it was used, keep that sentence.",
      /Clothes have changed/i.test(trimmed)
        ? "Keep the sentence that clothes have changed. Keep the face and hair. Do not put the previous outfit back."
        : "",
      sung
        ? "Keep every SCENE duration and every @Video and @Image tag already inside that scene. Keep the first line. Do not add a DIALOGUE section. Do not write that nobody lip syncs, and do not close the mouth. Keep every sentence that says who lip syncs the lyrics of @Audio1 from one second to another, word for word."
        : /@Image\d+/.test(trimmed)
        ? "Keep every SCENE duration, every @Video and @Image tag already inside that scene, and every quoted line. Leave the language line first. Each character speaks only their own line. A face stays on its tag."
        : "Keep every SCENE duration, every @Video tag already inside that scene, and every quoted line. Leave the language line first. This draft names people in words and has no @Image tag. Do not add one. Keep each person's description as written, including the words 'the same' when they are there.",
      sung
        ? "Each scene is one forward action. Do not add a spoken line. Continue a beat only when the draft says that beat is still going. When the draft says the previous scene already finished, start the next action and do not replay the last gesture."
        : "Each scene is one forward action, then the spoken line. Continue a beat only when the draft says that beat is still going. When the draft says the previous scene already finished, start the next action and do not replay the last gesture.",
      sung
        ? ""
        : "Keep every 'mouth closed, no lipsync' line word for word. That voice is heard and the person does not move their mouth for that line. Do not turn it into Dialogue (On-screen Lip-sync). Keep every 'Audio (Off-screen / Intercom Speaker)' label and every 'Dialogue (On-screen Lip-sync)' label. An intercom, phone, radio, narrator, or other voice that is not a face in the frame stays off-screen, and the visible person listens without moving their lips. A person who is in the frame and speaks out loud is Dialogue (On-screen Lip-sync). If a freeze, a squint, a startle, or another reaction is caused by a reply, a line, or a sound in that same scene, the ACTION hears that cause first and the reaction comes after. Do not open that action on the reaction. Leave an action that is not waiting on something heard in that scene as written.",
      sung
        ? "If the draft includes @Audio1, keep @Audio1 as the only soundtrack from the first frame. Do not add @Audio2. Keep every sentence that says @Audio1 is not lengthened, rewritten, or transformed. Keep every sentence that names who lip syncs the lyrics of @Audio1 from one second to another, word for word. The mouth follows the song. Do not add a DIALOGUE section. Do not write that nobody lip syncs, and do not close the mouth."
        : /lipsyncs the quoted lyric/i.test(trimmed)
        ? "If the draft includes @Audio1, keep @Audio1 as the only soundtrack from the first frame. Do not add @Audio2. Keep every sentence that says @Audio1 is not lengthened, rewritten, or transformed. The person in frame lipsyncs the quoted lyric in time with @Audio1 while doing the action."
        : "If the draft includes @Audio1, keep @Audio1 playing from the first frame, with each quoted lyric in its scene. Nobody sings and nobody mouths the words. Do not add a singing mouth. Do not add @Audio2. Keep every sentence that says the audio file is not lengthened, rewritten, or transformed.",
      prior
        ? /Match this face and this voice/i.test(trimmed)
          ? "Each attached video is one person, already named as @Video1, @Video2, and so on. Keep each tag on that same person. Match that face and that voice. Clothes follow this part. Do not attach a person who is not already in the draft. Do not say the clip repeats or that the same moment is played again. Replay a gesture only when this draft says that beat is still going. Before you finish, check that this part follows the previous part in a straight line: same people, same faces, same place unless the draft moves them, and no action that undoes what just happened."
          : "A previous part prompt is included. This clip is the next slice. The last 5 seconds carry clothes and where people ended up. Replay a gesture only when this draft says that same beat is still going. Otherwise the previous action is finished and the new lines are the only words. This part may open in a new place. Before you finish, check linear coherence with the previous part: same faces, same relationships, cause then effect, and no contradiction in who is where or what they are holding."
        : "",
      sight
        ? "A sighting of the finished previous video is included. The user's script decides the events. Keep each Continuity sentence word for word in its scene. Those sentences are the clothes, the pose, and the product that are still true. Do not move them. Do not add a tag that is not already in the draft. Returning people match the faces already seen."
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    const reading = storyBrief.trim() ? `STORY READING:\n${storyBrief.trim()}\n\n` : "";
    const sightBlock = sight ? `SEEN IN THE PREVIOUS VIDEO:\n${sight}\n\n` : "";
    const input = prior
      ? `${reading}${sightBlock}PREVIOUS PART PROMPT:\n${prior}\n\nNEXT PART DRAFT:\n${trimmed}`
      : `${reading}${sightBlock}DRAFT:\n${trimmed}`;
    const revised = (await sonnetText(instructions, input, { maxTokens: 8000 })).trim();
    if (!/SCENE\s+1\b/i.test(revised)) return tightenPrompt(trimmed);
    if (/\[GLOBAL SETUP\]/.test(trimmed) && !/\[GLOBAL SETUP\]/.test(revised)) return trimmed;
    if (/\[SCENE BREAKDOWN\]/.test(trimmed) && !/\[SCENE BREAKDOWN\]/.test(revised)) return trimmed;
    if (/\[CHARACTER ROLES & POSITIONS\]/.test(trimmed) && !/\[CHARACTER ROLES & POSITIONS\]/.test(revised)) return trimmed;
    if (/\[CONTINUITY RULE\]/.test(trimmed) && !/\[CONTINUITY RULE\]/.test(revised)) return trimmed;
    if (/\|\s*Duration:/.test(trimmed) && !/\|\s*Duration:/.test(revised)) return trimmed;
    const fieldCount = (value: string, label: string) => [...value.matchAll(new RegExp(`^- ${label}:`, "gim"))].length;
    if (fieldCount(trimmed, "CAMERA") !== fieldCount(revised, "CAMERA")) return trimmed;
    if (fieldCount(trimmed, "ACTION") !== fieldCount(revised, "ACTION")) return trimmed;
    if (fieldCount(trimmed, "DIALOGUE") !== fieldCount(revised, "DIALOGUE")) return trimmed;
    if (!sameQuotes(trimmed, revised)) return trimmed;
    if (!sameSceneTags(trimmed, revised)) return trimmed;
    const draftTags = tagsIn(trimmed);
    const revisedTags = tagsIn(revised);
    if (draftTags.some((tag) => !revisedTags.includes(tag)) || revisedTags.some((tag) => !draftTags.includes(tag))) return trimmed;
    const carried = continuityLines(trimmed);
    const revisedFlat = revised.replace(/\s+/g, " ");
    if (carried.some((line) => !revisedFlat.includes(line))) return tightenPrompt(trimmed);
    if (/last 5 seconds/i.test(trimmed) && !/last 5 seconds/i.test(revised)) return trimmed;
    if (/Match this face and this voice/i.test(trimmed) && !/Match this face and this voice/i.test(revised)) return trimmed;
    const ugcLead = /realistic handheld shaky camera, raw iphone footage/gi;
    if ([...trimmed.matchAll(ugcLead)].length !== [...revised.matchAll(ugcLead)].length) return trimmed;
    if (/seen in @Video\d+/i.test(trimmed) && !/seen in @Video\d+/i.test(revised)) return trimmed;
    if (/Clothes have changed/i.test(trimmed) && !/Clothes have changed/i.test(revised)) return trimmed;
    if (/still visible after it was used/i.test(trimmed) && !/still visible after it was used/i.test(revised)) return trimmed;
    if (!/@Image\d+/.test(trimmed) && /@Image\d+/.test(revised)) return trimmed;
    if (/do not say them again/i.test(trimmed) && !/do not say them again/i.test(revised)) return trimmed;
    if (/Audio \(Off-screen \/ Intercom Speaker\)/.test(trimmed) && !/Audio \(Off-screen \/ Intercom Speaker\)/.test(revised)) return trimmed;
    if (/Dialogue \(On-screen Lip-sync\)/.test(trimmed) && !/Dialogue \(On-screen Lip-sync\)/.test(revised)) return trimmed;
    if (/listens without moving (?:their|his|her) lips/i.test(trimmed) && !/listens without moving (?:their|his|her) lips/i.test(revised)) return trimmed;
    if (/heard first/i.test(trimmed) && !/heard first/i.test(revised)) return trimmed;
    if (/@Audio1\b/.test(trimmed) && !/@Audio1\b/.test(revised)) return trimmed;
    if (/@Audio2\b/.test(revised)) return trimmed;
    if (/lipsyncs the quoted lyric/i.test(trimmed) && !/lipsyncs the quoted lyric/i.test(revised)) return trimmed;
    if (sung) {
      const cues = (value: string) =>
        [...value.matchAll(/(?:@(?:Image|Video)\d+|The person in frame) lip syncs the lyrics of @Audio1 from second \d+ to second \d+\./gi)].map((match) =>
          match[0].toLowerCase(),
        );
      if (cues(trimmed).join("\n") !== cues(revised).join("\n")) return trimmed;
      if (/- DIALOGUE:/i.test(revised) || /nobody lip syncs|Mouths stay closed/i.test(revised)) return trimmed;
    }
    if (/^The soundtrack is @Audio1/i.test(trimmed) && !/^The soundtrack is @Audio1/i.test(revised.trim())) return trimmed;
    if (/Do not lengthen @Audio1/i.test(trimmed) && !/Do not lengthen @Audio1/i.test(revised)) return trimmed;
    if (/While @Audio1 plays/i.test(trimmed) && !/While @Audio1 plays/i.test(revised)) return trimmed;
    if (!/\b(?:sings along|singing along|mouths the lyric)\b/i.test(trimmed) && /\b(?:sings along|singing along|mouths the lyric)\b/i.test(revised)) return trimmed;
    return keepDialogueLanguage(trimmed, tightenPrompt(revised));
  } catch (error) {
    console.warn("astra prompt revise failed", error instanceof Error ? error.message : error);
    return tightenPrompt(trimmed);
  }
}
