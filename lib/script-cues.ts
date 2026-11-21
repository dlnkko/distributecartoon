import { englishSpeakerName } from "./style";
import { hasVoiceoverMark, isVoiceoverToken } from "./voiceover-mark";

function cleanSpokenLine(line: string) {
  return line
    .replace(/\([^)]*\)/g, " ")
    .replace(/^["']+|["']+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function spokenKey(line: string) {
  return line.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function cueParts(raw: string) {
  const notes = [...raw.matchAll(/\(([^)]*)\)/g)].map((match) => `(${match[1].trim()})`);
  const name = raw.replace(/\([^)]*\)/g, " ").replace(/:$/, "").replace(/\s+/g, " ").trim();
  return { name, notes };
}

export function looksLikeSpeaker(raw: string) {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 3) return false;
  if (words.some((word) => /^(?:hook|reverse|insert|close-up|closeup|wide|medium|dolly|mirror|dawn|time-lapse|timelapse|super|caption|beat|int|ext|quick|two-shot)$/i.test(word))) return false;
  return words.every((word) => /^[A-Z][A-Z'’-]*$/.test(word) || /^[A-Z][a-z'’-]+$/.test(word));
}

function speakerAt(before: string) {
  const match = before.match(/(?:^|[^\w])([A-Z][A-Za-z'’-]{1,24}(?:\s+[A-Z][A-Za-z'’-]{1,24}){0,2})\s*(\([^)]{0,80}\))?\s*:\s*$/);
  if (!match || !looksLikeSpeaker(match[1])) return undefined;
  return { name: match[1].trim(), note: match[2] || "" };
}

function spokenName(raw: string) {
  const name = englishSpeakerName(raw.trim());
  if (name === name.toUpperCase() && /[A-Z]/.test(name)) return name.charAt(0) + name.slice(1).toLowerCase();
  return name;
}

function offScreenCue(note: string) {
  return /\b(?:o\.?\s*s\.?|off[- ]?screen)\b/i.test(note);
}

function cueSpeaker(raw: string) {
  return raw.replace(/\([^)]*\)/g, " ").replace(/:$/, "").replace(/\s+/g, " ").trim();
}

export function normalizeVoiceoverCues(text: string) {
  const token = "VO|V\\.O\\.?|V\\/O|VOICE[\\s-]*OVER";
  const rows = (text || "").replace(/\r/g, "").split("\n");
  const out: string[] = [];
  const asCue = (name: string) => `${cueSpeaker(name).toUpperCase()} (V.O.)`;
  for (const raw of rows) {
    const trimmed = raw.trim();
    if (!trimmed) {
      out.push(raw);
      continue;
    }
    const paren = trimmed.match(new RegExp(`^(.+?)\\s*\\(\\s*(?:${token})\\s*\\)\\s*:?\\s*(.*)$`, "i"));
    if (paren && looksLikeSpeaker(cueSpeaker(paren[1]))) {
      out.push(asCue(paren[1]));
      if (paren[2].trim()) out.push(paren[2].trim());
      continue;
    }
    const named = trimmed.match(new RegExp(`^(?:${token})\\s*\\(([^)]+)\\)\\s*:?\\s*(.*)$`, "i"));
    if (named && looksLikeSpeaker(cueSpeaker(named[1]))) {
      out.push(asCue(named[1]));
      if (named[2].trim()) out.push(named[2].trim());
      continue;
    }
    const inline = trimmed.match(new RegExp(`^(.+?)\\s+(?:${token})\\s*:\\s*(.+)$`, "i"));
    if (inline && looksLikeSpeaker(cueSpeaker(inline[1]))) {
      out.push(asCue(inline[1]));
      out.push(inline[2].trim());
      continue;
    }
    const suffix = trimmed.match(new RegExp(`^(.+?)\\s+(?:${token})\\s*:?$`, "i"));
    if (suffix && looksLikeSpeaker(cueSpeaker(suffix[1]))) {
      out.push(asCue(suffix[1]));
      continue;
    }
    const bareLine = trimmed.match(new RegExp(`^(?:${token})\\s*:\\s*(.+)$`, "i"));
    if (bareLine) {
      out.push("NARRATOR (V.O.)");
      out.push(bareLine[1].trim());
      continue;
    }
    if (isVoiceoverToken(trimmed)) {
      const prev = out.length ? out[out.length - 1].trim() : "";
      const prevName = cueSpeaker(prev);
      if (prev && looksLikeSpeaker(prevName) && !/\(V\.O\.\)/.test(prev)) out[out.length - 1] = asCue(prevName);
      else if (!/\(V\.O\.\)/.test(prev)) out.push("NARRATOR (V.O.)");
      continue;
    }
    out.push(raw);
  }
  return out.join("\n");
}

export function stripCueLines(text: string) {
  const rows = text.split(/\n/);
  const kept: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const cue = cueParts(rows[i].trim()).name;
    const next = (rows[i + 1] || "").trim();
    if (looksLikeSpeaker(cue) && !/^(?:super|small print|text|title|caption)$/i.test(cue) && /^[“"]/.test(next)) {
      i += 1;
      continue;
    }
    kept.push(rows[i]);
  }
  return kept.join("\n");
}

export function linesFromBlock(text: string) {
  const out: Array<{ speaker: string; line: string; voiceover?: boolean; offscreen?: boolean }> = [];
  const skip = /^(?:scene|escena|act|acto|int|ext|end|text|title|super|caption|small print|beat)$/i;
  const rows = text.split(/\n/);
  for (let i = 0; i < rows.length; i++) {
    const parts = cueParts(rows[i].trim());
    const cue = parts.name;
    if (!cue || cue !== cue.toUpperCase() || !looksLikeSpeaker(cue) || skip.test(cue)) continue;
    let at = i + 1;
    const notes = [...parts.notes];
    while (at < rows.length && /^\([^)]*\)$/.test(rows[at].trim())) {
      notes.push(rows[at].trim());
      at += 1;
    }
    const quoted = (rows[at] || "").trim().match(/^[“"]([^”"]+)[”"]$/);
    if (!quoted) continue;
    const line = cleanSpokenLine(quoted[1]);
    if (!line || out.some((item) => spokenKey(item.line) === spokenKey(line))) continue;
    const note = notes.join(" ");
    const bareVoice = isVoiceoverToken(cue);
    const offscreen = /\b(?:o\.?\s*s\.?|off[- ]?screen)\b/i.test(`${cue} ${note}`);
    const voiceover = offscreen || bareVoice || hasVoiceoverMark(`${cue} ${note}`);
    out.push({
      speaker: bareVoice ? "Narrator" : spokenName(cue),
      line,
      ...(voiceover ? { voiceover: true } : {}),
      ...(offscreen ? { offscreen: true } : {}),
    });
    i = at;
  }
  const quoteRe = /[“"]([^”"]+)[”"]/g;
  let found: RegExpExecArray | null;
  const cueLines = out.length;
  while ((found = quoteRe.exec(text))) {
    const line = cleanSpokenLine(found[1]);
    if (!line) continue;
    const tagged = speakerAt(text.slice(0, found.index));
    if (tagged && skip.test(tagged.name)) continue;
    if (!tagged && out.length === cueLines) continue;
    const speaker = tagged ? tagged.name : out[out.length - 1].speaker;
    const note = tagged ? tagged.note : out[out.length - 1].voiceover ? "(VO)" : "";
    if (!speaker || skip.test(speaker) || !looksLikeSpeaker(speaker)) continue;
    if (out.some((item) => spokenKey(item.line) === spokenKey(line))) continue;
    const bareVoice = isVoiceoverToken(speaker);
    const offscreen = bareVoice || /\b(?:o\.?\s*s\.?|off[- ]?screen)\b/i.test(note);
    const voiceover = offscreen || bareVoice || hasVoiceoverMark(note);
    out.push({
      speaker: bareVoice ? "Narrator" : spokenName(speaker),
      line,
      ...(voiceover ? { voiceover: true } : {}),
      ...(offscreen ? { offscreen: true } : {}),
    });
  }
  for (let i = 0; i < rows.length; i++) {
    const parts = cueParts(rows[i].trim());
    const cue = parts.name;
    const quoted = (rows[i + 1] || "").trim().match(/^[“"]([^”"]+)[”"]/);
    if (!quoted || !looksLikeSpeaker(cue) || skip.test(cue)) continue;
    const line = cleanSpokenLine(quoted[1]);
    if (!line || out.some((item) => spokenKey(item.line) === spokenKey(line))) continue;
    const cueNote = `${cue} ${parts.notes.join(" ")}`;
    const bareVoice = isVoiceoverToken(cue);
    const offscreen = /\b(?:o\.?\s*s\.?|off[- ]?screen)\b/i.test(cueNote);
    const voiceover = offscreen || bareVoice || hasVoiceoverMark(cueNote);
    out.push({
      speaker: bareVoice ? "Narrator" : spokenName(cue),
      line,
      ...(voiceover ? { voiceover: true } : {}),
      ...(offscreen ? { offscreen: true } : {}),
    });
  }
  if (out.length) return out;
  for (const raw of text.split(/\n/)) {
    const namedVoice = raw.trim().match(/^(?:vo|v\.o\.?|v\/o|voice[\s-]*over)\s*\(([^)]+)\)\s*:\s*(.+)$/i);
    if (namedVoice) {
      const line = cleanSpokenLine(namedVoice[2]);
      const speaker = spokenName(namedVoice[1].trim());
      if (line && speaker) out.push({ speaker, line, voiceover: true });
      continue;
    }
    const match = raw.trim().match(/^([^:]{2,40}):\s*(.+)$/);
    if (!match) continue;
    const speaker = match[1].replace(/\([^)]*\)/g, "").trim();
    if (!speaker || skip.test(speaker) || !looksLikeSpeaker(speaker)) continue;
    const line = cleanSpokenLine(match[2]);
    if (!line) continue;
    const bareVoice = isVoiceoverToken(speaker);
    const voiceover = bareVoice || offScreenCue(match[1]) || hasVoiceoverMark(match[1]);
    out.push({
      speaker: bareVoice ? "Narrator" : spokenName(speaker),
      line,
      ...(voiceover ? { voiceover: true } : {}),
    });
  }
  return out;
}
