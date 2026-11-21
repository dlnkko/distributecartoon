import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { scriptAsksForCameras } from "./shots";

const CLOCK = /\d{1,2}:\d{2}\s*(?:to|–|—|-)\s*\d{1,2}:\d{2}/g;

/**
 * A screenplay or uploaded scene document is the story.
 * Clocks or named cameras mean the user already directed the shots.
 */
export function scriptIsScreenplay(script: string) {
  const text = script || "";
  if ((text.match(CLOCK) || []).length >= 2) return false;
  if (scriptAsksForCameras(text)) return false;
  const slug = /(?:^|\n)\s*(?:INT\.?|EXT\.?|INT\/EXT\.?|I\/E\.)\s+\S/i.test(text);
  const scenes = (text.match(/(?:^|\n)\s*(?:scene|escena)\s*\d+\b/gi) || []).length;
  const cues = (text.match(/(?:^|\n)[A-Z][A-Z0-9][A-Z0-9 .'\-]{0,28}\s*(?:\n|$)/g) || []).length;
  return slug || (scenes >= 1 && cues >= 2);
}

export async function extractScriptText(file: File) {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());

  if (name.endsWith(".docx") || name.endsWith(".doc")) {
    const result = await mammoth.extractRawText({ buffer });
    return result.value.trim();
  }

  if (name.endsWith(".pdf")) {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const extracted = await extractText(pdf, { mergePages: true });
    const text = Array.isArray(extracted.text) ? extracted.text.join("\n\n") : extracted.text;
    return String(text || "").trim();
  }

  if (name.endsWith(".txt") || name.endsWith(".md")) {
    return buffer.toString("utf8").trim();
  }

  throw new Error("Formato no soportado. Usa PDF, Word (.docx) o texto plano.");
}
