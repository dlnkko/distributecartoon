const VO_TOKEN = "VO|V\\.O\\.?|V\\/O|VOICE[\\s-]*OVER";

/** VO, V.O., V.O, V/O, Voiceover, and Voice Over. */
export function hasVoiceoverMark(text: string) {
  return new RegExp(`(?:^|[\\s(])(?:${VO_TOKEN})(?=$|[\\s).:,])`, "i").test(text || "");
}

export function isVoiceoverToken(text: string) {
  return new RegExp(`^(?:${VO_TOKEN})$`, "i").test((text || "").trim().replace(/[()]/g, ""));
}
