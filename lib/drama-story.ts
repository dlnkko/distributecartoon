import { getSecrets } from "./config";
import { sonnetText } from "./sonnet";
import { dramaAdSpans } from "./timing";
import { dialogueLanguageInfo, type DialogueLanguage } from "./types";

const GEMINI_MODEL = "gemini-3.8-flash";

export type DramaBrief = {
  pain: string;
  audience: string;
  person: string;
};

export type DramaBeat = "problem" | "turn" | "use" | "after";

export type DramaSceneSlot = {
  beat: DramaBeat;
  seconds: number;
};

const BEAT_LABEL: Record<DramaBeat, string> = {
  problem:
    "the problem, already happening. People keep talking, about one short line every 2 to 3 seconds, in words specific to this pain. No product yet",
  turn: "the turn: it gets worse, or the cause is not what they thought. People keep talking, about one short line every 2 to 3 seconds. Still no product",
  use: "the product arrives the way this situation would hand it over, and they use it the way a person would. They talk through the use, about one short line every 2 to 3 seconds. Not a slogan",
  after:
    "this same situation going better, long enough to see the change. They keep talking about what changed, in the words this moment would use, about one short line every 2 to 3 seconds. Not a slogan",
};

export function dramaScenePlan(seconds: number) {
  const { total, problem, use, after } = dramaAdSpans(seconds);
  const turn = Math.max(4, Math.round(problem * 0.3));
  const lead = problem - turn;
  const scenes =
    lead >= 4
      ? [...splitBeat("problem", lead), ...splitBeat("turn", turn), ...splitBeat("use", use), ...splitBeat("after", after)]
      : [...splitBeat("problem", problem), ...splitBeat("use", use), ...splitBeat("after", after)];
  return { total, scenes };
}

function splitBeat(beat: DramaBeat, budget: number): DramaSceneSlot[] {
  if (budget <= 8) return [{ beat, seconds: budget }];
  const scenes: DramaSceneSlot[] = [];
  let left = budget;
  while (left > 8) {
    scenes.push({ beat, seconds: 6 });
    left -= 6;
  }
  if (left >= 4) scenes.push({ beat, seconds: left });
  else if (scenes.length) scenes[scenes.length - 1].seconds += left;
  return scenes;
}

export async function proposeDramaBrief(input: {
  productName: string;
  page: string;
  how: string;
  when: string;
  extra: string;
  language: DialogueLanguage;
}): Promise<DramaBrief> {
  const language = dialogueLanguageInfo(input.language).label;
  const prompt = [
    "Read this product page and fill three fields for a drama ad. Do not write the story, the scenes, or any dialogue.",
    `Write the three fields in ${language}.`,
    "pain: the sharpest problem a real customer already has, in one or two sentences. No slogan and no claim the page does not make.",
    "audience: who the page is for, specific, one sentence. If the page does not name them, use the narrowest real customer that page is speaking to.",
    "person: one ordinary person from that audience the film can follow. A role and a situation, not a famous name. Under 20 words.",
    "Always fill pain, audience, and person from the page text. Never leave a field empty.",
    "Reply as JSON with keys pain, audience, and person. Nothing else.",
    briefContext(input),
  ]
    .filter(Boolean)
    .join("\n\n");
  let parsed = parseBrief(await geminiText(prompt, 0.2));
  if (!parsed.pain || !parsed.audience || !parsed.person) {
    parsed = parseBrief(await geminiText(`${prompt}\n\nThe last reply missed a field. Reply with JSON only. pain, audience, and person are all required and non-empty.`, 0.4));
  }
  if (!parsed.pain || !parsed.audience || !parsed.person) throw new Error("Couldn't interpret that saved page. Try again.");
  return parsed;
}

const FIELD_LIMIT = { pain: 400, audience: 240, person: 120 } as const;

export type DramaShift = {
  pain?: string;
  audience?: string;
  person?: string;
};

export async function varyDramaField(input: {
  productName: string;
  page: string;
  how: string;
  when: string;
  extra: string;
  language: DialogueLanguage;
  field: keyof typeof FIELD_LIMIT;
  current: DramaBrief;
}): Promise<DramaShift> {
  const language = dialogueLanguageInfo(input.language).label;
  const ask = input.field === "pain"
    ? "Write a different pain the page supports. Then write the audience for that new pain, and one person who has that pain and belongs to that audience. Do not repeat the current pain."
    : input.field === "audience"
      ? "Keep the pain exactly as given. Write a different audience that has that pain. Then write one person who has that same pain and belongs to the new audience. Do not repeat the current audience."
      : "Keep the pain and the audience exactly as given. Write a different ordinary person who has that pain and belongs to that audience. A different role or situation, not the same person in new words. Not a famous name. Under 20 words.";
  const keys = input.field === "pain" ? "pain, audience, person" : input.field === "audience" ? "audience, person" : "person";
  const prompt = [
    "Rewrite part of a drama-ad brief. Do not write the story, the scenes, or any dialogue.",
    `Write every new field in ${language}.`,
    ask,
    "Stay inside what the page actually says. No slogan and no claim the page does not make.",
    `Reply as JSON with only these keys: ${keys}.`,
    `Pain: ${input.current.pain || "(empty)"}`,
    `Audience: ${input.current.audience || "(empty)"}`,
    `Person, do not repeat when you are only changing the person: ${input.current.person || "(empty)"}`,
    briefContext({ ...input, page: input.page.slice(0, 6000) }),
  ].join("\n\n");
  let shift = shiftFrom(await geminiText(prompt, 0.9, 25_000), input.field);
  if (!shiftFits(shift, input.field, input.current)) {
    shift = shiftFrom(
      await geminiText(`${prompt}\n\nThe last reply missed a field or repeated the current text. JSON only, keys: ${keys}.`, 1, 20_000),
      input.field,
    );
  }
  if (!shiftFits(shift, input.field, input.current)) throw new Error("That came back the same. Try the variation again.");
  return shift;
}

function shiftFrom(text: string, field: keyof typeof FIELD_LIMIT): DramaShift {
  const parsed = parseBrief(text);
  if (field === "person") return { person: parsed.person };
  if (field === "audience") return { audience: parsed.audience, person: parsed.person };
  return { pain: parsed.pain, audience: parsed.audience, person: parsed.person };
}

function shiftFits(shift: DramaShift, field: keyof typeof FIELD_LIMIT, current: DramaBrief) {
  if (field === "person") return Boolean(shift.person) && !sameText(shift.person || "", current.person);
  if (field === "audience") {
    return Boolean(shift.audience && shift.person) && !sameText(shift.audience || "", current.audience);
  }
  return Boolean(shift.pain && shift.audience && shift.person) && !sameText(shift.pain || "", current.pain);
}

function briefContext(input: { productName: string; page: string; how: string; when: string; extra: string }) {
  return [
    `Product name: ${input.productName || "the product"}`,
    input.how.trim() ? `HOW IT IS USED:\n${input.how.trim()}` : "",
    input.when.trim() ? `WHEN IT IS USED:\n${input.when.trim()}` : "",
    input.extra.trim() ? `ADDITIONAL CONTEXT:\n${input.extra.trim()}` : "",
    `PRODUCT PAGE:\n${input.page.trim() || "No page text. Use only the notes above. Do not invent a use."}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function sameText(left: string, right: string) {
  return left.replace(/\s+/g, " ").trim().toLowerCase() === right.replace(/\s+/g, " ").trim().toLowerCase();
}

function parseBrief(text: string): DramaBrief {
  const raw = jsonObject(text);
  return {
    pain: clip(raw.pain ?? raw.pain_point ?? raw.painPoint ?? raw.problem, 400),
    audience: clip(raw.audience ?? raw.target_audience ?? raw.targetAudience, 240),
    person: clip(raw.person ?? raw.who ?? raw.character ?? raw.value, 120),
  };
}

function jsonObject(text: string) {
  const fenced = text.replace(/```(?:json)?/gi, " ").trim();
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  const slice = start >= 0 && end > start ? fenced.slice(start, end + 1) : fenced;
  try {
    const parsed = JSON.parse(slice) as Record<string, unknown>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function clip(value: unknown, max: number) {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return clip(record.text ?? record.value ?? record.description, max);
  }
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

async function geminiText(prompt: string, temperature: number, timeoutMs = 55_000) {
  const key = getSecrets().geminiApiKey;
  if (!key) throw new Error("GEMINI_API_KEY is missing.");
  const ask = async (json: boolean) => {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: 1200,
            ...(json ? { responseMimeType: "application/json" } : {}),
          },
        }),
      },
    );
    const body = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    if (!response.ok) {
      const error = new Error(body.error?.message || "Couldn't read that page.");
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }
    return (body.candidates || [])
      .flatMap((candidate) => candidate.content?.parts || [])
      .map((part) => part.text || "")
      .join("\n")
      .trim();
  };
  let text = "";
  try {
    text = await ask(true);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
    if (status !== 400) throw error;
    text = await ask(false);
  }
  if (!text) throw new Error("Couldn't read that page.");
  return text;
}

export async function writeDramaStory(input: {
  productName: string;
  page: string;
  how: string;
  when: string;
  extra: string;
  pain: string;
  audience: string;
  who: string;
  seconds: number;
  language: DialogueLanguage;
}) {
  const plan = dramaScenePlan(input.seconds);
  const outline = plan.scenes
    .map((slot, index) => {
      const opening =
        index === 0
          ? " The first spoken line lands in second 1 or 2 of the film. That line is controversial, or the picture in those seconds is already controversial and the line names it."
          : "";
      return `SCENE ${index + 1} (${slot.seconds}s) — ${BEAT_LABEL[slot.beat]}.${opening}`;
    })
    .join("\n");
  const language = dialogueLanguageInfo(input.language).label;
  const system = [
    "You write a drama ad as a screenplay. The trouble comes first. Decide from this product, this person, and this moment whether the trouble is said, shown, or both. A turn makes it sharper. The product is used as the solution, in the situation where it would actually be used. Then stay with the change long enough to see it. If that change is the rest of the same event, stay in the event. If the next action belongs somewhere else, go there.",
    `Write the action and every spoken line in ${language}. Keep the SCENE headings in English exactly as given, including the seconds.`,
    "The seconds on the headings already add up to the film. Do not add, drop, merge, or renumber a scene. Do not change a second count.",
    "Each scene is one place and one action, in present tense. That place is where this action would actually happen. A desk, a phone call, a meal, a car, and a locker room are not interchangeable. Do not stage an action in a room where a person would not do it. The product is used in the situation the page describes. When the next action could not happen in the current room, the character goes to the place that action belongs. Do not add a place only to show that time passed. Name the people and keep those names. Two people only when this moment would actually have two people.",
    "A spoken line is the character's name alone on a line, in capitals, then the line in quotes. A parenthetical may sit between the name and the line.",
    "When a scene is a day or more later, including a few days later, the next day, or weeks later, name the clothes each person wears in that scene. Those clothes are different from the clothes before the jump, even if they are back in the same room. Face and hair stay. A few minutes later keeps the same clothes.",
    "Speech starts in the first 1 or 2 seconds and does not stop. The opening line is controversial, or it is said over a picture that is already controversial: an accusation, a confession, or a truth this person would rather not hear. It is specific to this pain. It is not a slur, not a slogan, and not a claim the page does not make. Every scene has spoken lines, about one short line every 2 to 3 seconds, so a 6 second scene has two lines. The body keeps moving while they talk. Do not write a silent scene. Do not use a vague complaint that could fit any product. In the after scenes, they say what changed in the words that moment would use. That is not an announcer and not a line copied from the page.",
    "Do not invent a dose, a mechanism, or a health claim the page does not state. Show the product used the way the page says it is used.",
    "Start the reply with TITLE: and a short title. Then the scenes. Nothing else.",
  ].join(" ");
  const user = [
    `Product name: ${input.productName || "the product"}`,
    input.pain.trim()
      ? `The problem to use: ${input.pain.trim()}`
      : "No problem was chosen. Pick the sharpest real problem on the page.",
    input.audience.trim() ? `This ad is for: ${input.audience.trim()}` : "",
    input.who.trim()
      ? `Follow this person: ${input.who.trim()}`
      : "No person was named. Follow one ordinary person this problem actually hits.",
    input.how.trim() ? `HOW IT IS USED:\n${input.how.trim()}` : "",
    input.when.trim() ? `WHEN IT IS USED:\n${input.when.trim()}` : "",
    input.extra.trim() ? `ADDITIONAL CONTEXT:\n${input.extra.trim()}` : "",
    `PRODUCT PAGE:\n${input.page.trim() || "No page text. Use only the notes above. Do not invent a use."}`,
    `Write these scenes, in this order, for a ${plan.total} second film:\n${outline}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const text = await sonnetText(system, user, { maxTokens: Math.min(32000, 4000 + plan.scenes.length * 220) });
  const title = (text.match(/^TITLE:\s*(.+)$/im)?.[1] || input.productName || "Story").replace(/\s+/g, " ").trim().slice(0, 80);
  const script = text.replace(/^TITLE:.*(?:\r?\n)+/i, "").trim();
  if (!/(?:^|\n)\s*SCENE\s+1\b/i.test(script)) throw new Error("The story came back without scenes.");
  return { title: title || "Story", script, seconds: plan.total };
}
