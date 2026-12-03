import type { Project } from "./types";

// Realistic videos describe a person in words unless the user uploaded that person's photo.
// A product, logo, or place photo the user added is still attached. Set this to false to restore generated portraits.
export const REALISTIC_PROSE_CAST = true;

export function realisticProseCast(project: Pick<Project, "style" | "song">) {
  return REALISTIC_PROSE_CAST && project.style === "realistic" && !project.song;
}

// Realistic song videos follow the same rule for people: a character gets a
// portrait only from a photo the user uploaded; everyone else is written in words.
export function realisticSongCast(project: Pick<Project, "style" | "song">) {
  return REALISTIC_PROSE_CAST && project.style === "realistic" && Boolean(project.song);
}

// Whether a character without an image is described in words in the prompt.
export function castInWords(project: Pick<Project, "style" | "song">) {
  return realisticProseCast(project) || realisticSongCast(project);
}

// Pixar and claymation keep the portrait, then match later parts from a cut of the previous video.
export function storyClipCast(project: Pick<Project, "style" | "song">) {
  return !project.song && (realisticProseCast(project) || project.style === "pixar" || project.style === "claymation");
}

// Used only when Gemini does not return cut points. One room only needs the ending.
export const REALISTIC_REFERENCE_FALLBACK_SECONDS = 7;
