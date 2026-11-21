export type VideoEditMode = "edit" | "add";

export function videoEditCreditCost(mode: VideoEditMode, seconds: number) {
  const span = Math.round(Number(seconds));
  const length = mode === "add" ? Math.min(30, Math.max(4, Number.isFinite(span) ? span : 8)) : Math.min(10, Math.max(4, Number.isFinite(span) ? span : 4));
  return length * 2;
}

export function pulledCharacterNames(note: string, cast: string[]) {
  const found: { name: string; at: number }[] = [];
  for (const name of cast) {
    const clean = name.trim();
    if (clean.length < 2) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`(^|[^A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i").exec(note);
    if (!match) continue;
    found.push({ name: clean, at: match.index + match[1].length });
  }
  found.sort((left, right) => left.at - right.at || right.name.length - left.name.length);
  const used: string[] = [];
  for (const hit of found) {
    if (used.some((item) => item.toLowerCase() === hit.name.toLowerCase())) continue;
    const insideLonger = found.some(
      (other) => other.name.length > hit.name.length && hit.at >= other.at && hit.at < other.at + other.name.length,
    );
    if (insideLonger) continue;
    used.push(hit.name);
  }
  return used.slice(0, 8);
}

export const EDIT_BLOCKED_MESSAGE = "This edit couldn't be processed because of the request. Change it and try again.";

const UNSAFE_REQUEST = /\b(?:nude|naked|topless|bottomless|nsfw|porn|xxx|erotic|orgasm|fetish|intercourse)\b|\b(?:desnuda|desnudo|en pelotas|sin ropa|tetas?|sexo|sexual|porno|er[oó]tic[oa]s?)\b/i;

const RISKY_LOOK = /\b(?:flaca|flaco|flaquit[oa]|delgad[oa]|gord[oa]|gordit[oa]|embaraz\w*|pregnant|pregnancy|skinny|thinner|slimmer|weight|sobrepeso|barriga|panza|belly)\b/i;

export function editRequestCannotBeSafe(note: string) {
  return UNSAFE_REQUEST.test(note);
}

export function noteNeedsSafeLook(note: string) {
  return RISKY_LOOK.test(note);
}

export function softenEditPrompt(text: string) {
  const risky = /pregnant|pregnancy|embaraz|\bnude\b|\bnaked\b|\btopless\b|\bnsfw\b|\bporn\b|erotic|fuller appearance|body is modified|modifying (?:her|his|their) body/i;
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((part) => !risky.test(part))
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function noteChangesLook(note: string) {
  return /\b(?:appearance|outfit|clothes|clothing|wardrobe|costume|hair|beard|makeup|haired|blonde|blond|brunette|bald)\b|\b(?:apariencia|ropa|pelo|cabello|barba|maquillaje|vestimenta|peinado)\b|\b(?:wear|wears|wearing|dressed in)\b|\b(?:cambia|cambiar|ponle|dale)\b[^.]{0,48}\b(?:look|ropa|pelo|apariencia|cara)\b/i.test(note);
}

export function noteAsksForOnScreenText(note: string) {
  return /\b(?:on[- ]?screen text|text overlay|captions?|subtitles?|title cards?|lower thirds?|words on (?:the )?screen)\b|\b(?:texto en pantalla|subt[ií]tulos?|cartel|letrero|t[ií]tulo en pantalla)\b|\b(?:add|put|show|escribe|pon)\b[^.]{0,32}\b(?:text|texto|caption|subtitle)\b/i.test(note);
}

export function editGuardLines(mode: VideoEditMode, note: string, cast: string[] = []) {
  if (mode !== "edit") return [];
  const people = [...new Set(cast.map((name) => name.trim()).filter(Boolean))];
  const mentioned = pulledCharacterNames(note, people);
  const others = people.filter((name) => !mentioned.some((item) => item.toLowerCase() === name.toLowerCase()));
  const look = !noteChangesLook(note) && !noteNeedsSafeLook(note)
    ? ""
    : mentioned.length && others.length
      ? `Change the appearance of only ${mentioned.join(" and ")}. ${others.join(" and ")} keep the same face, hair, and clothes.`
      : "Change the appearance of only the person the request refers to. Every other person keeps the same face, hair, and clothes.";
  const heavier = /\b(?:gord[oa]|gordit[oa]|heavier)\b/i.test(note) && !/\b(?:flaca|flaco|flaquit|delgad|skinny|thinner|slimmer)\b/i.test(note);
  const safe = noteNeedsSafeLook(note)
    ? heavier
      ? "Show the same clothes with a broader outline. Keep the same face and the same outfit."
      : "Show a slimmer silhouette in the same clothes. Keep the same face and the same outfit."
    : "";
  return [look, safe, noteAsksForOnScreenText(note) ? "" : "Do not add captions, subtitles, titles, or any other text on screen."].filter(Boolean);
}

export function noteChangesDialogue(note: string) {
  return /["“”«»]|di[aá]log(?:ue|o)s?\b|\b(?:say|says|said|saying|speak|speaks|speaking|spoken|speech|tell|tells|telling)\b|\b(?:frase|palabras|diga|dice|decir|habla|hable|hablar|hablen|grita|grite|susurra|susurre|responde|responda)\b/i.test(note);
}

export function editDialogueLock(heard: string) {
  const lines = heard.trim();
  return [
    lines
      ? `Spoken words already heard in the fragment:\n${lines}`
      : "A dialogue change was requested. The exact lines already in the fragment were not recovered.",
    "After the change, name every person and the exact words they will say, in quotes. A person who will not speak stays silent.",
    "The person whose dialogue changes says only the new words from the request. Everyone else says the exact words already heard, or stays silent if they said nothing.",
    "Those are the only spoken words. Do not add another line. Do not repeat a replaced line.",
    "A person with no line stays silent. Their mouth stays closed. They do not speak, mouth words, or babble.",
  ].join("\n");
}

export function speechGuard(heard: string, dialogueChange: boolean) {
  const lines = heard.trim();
  const none = !lines || /^LINES:\s*none\b/i.test(lines);
  const closed = "Anyone without a quoted line stays silent. Their mouth stays closed. They do not speak, mouth words, or babble.";
  if (dialogueChange) return `${editDialogueLock(none ? "" : lines)}\n${closed}`;
  if (none) return "Nobody speaks in this clip. Every mouth stays closed. Do not add speech or babble.";
  return `Who speaks:\n${lines}\nA quoted line is the only words that person says. ${closed} Do not add a speaker.`;
}

export function buildVideoEditPrompt(mode: VideoEditMode, sentence: string, names: string[], options?: { referenceFragment?: boolean }) {
  const line = sentence.replace(/\s+/g, " ").trim();
  const referenceFragment = options?.referenceFragment !== false;
  if (mode === "edit") {
    const body = line.replace(/@Video(\d+)/gi, "#Video$1").replace(/^edit\s+#video1\.?\s*/i, "");
    return `Edit #Video1. ${body}`.replace(/\s+/g, " ").trim();
  }
  const startAt = referenceFragment ? 2 : 1;
  const refs = names
    .map((name) => name.trim())
    .filter(Boolean)
    .map(
      (name, index) =>
        `@Video${index + startAt} is ${name}. Match this face and this voice. Clothes follow this part. Do not replay the action in this clip.`,
    );
  const opening = referenceFragment
    ? "This is a continuation of @Video1. Continue from its last frame."
    : "This is a new scene in another place.";
  return [opening, line, ...refs].filter(Boolean).join("\n");
}
