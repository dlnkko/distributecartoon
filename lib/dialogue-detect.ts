import type { DialogueLanguage } from "./types";

const WORDS: Record<Exclude<DialogueLanguage, "russian" | "japanese" | "chinese">, string[]> = {
  english: ["hello", "thanks", "please", "tonight", "today", "hungry", "because", "really", "going", "would", "could", "should", "about", "there", "their", "they", "what", "when", "where", "which", "have", "with", "this", "that", "from", "your", "just", "like", "been", "were", "are", "was", "and", "the", "you", "she", "her", "his", "our", "not"],
  spanish: ["hola", "gracias", "porque", "también", "tambien", "estoy", "tenemos", "vamos", "noche", "hambre", "mucho", "mucha", "qué", "que", "cómo", "como", "cuándo", "cuando", "dónde", "donde", "hoy", "mañana", "manana", "siempre", "nunca", "pero", "para", "usted", "nosotros", "está", "esta", "están", "estan", "soy", "eres", "somos", "quiero", "puedes", "aquí", "aqui", "ahora", "después", "despues", "buenos", "buenas", "señor", "senor"],
  french: ["bonjour", "merci", "parce", "aussi", "suis", "sommes", "soir", "faim", "très", "tres", "beaucoup", "quoi", "comment", "quand", "où", "ou", "aujourd", "demain", "toujours", "jamais", "pour", "avec", "nous", "vous", "sont", "avons", "veux", "peux", "peut", "ici", "maintenant", "après", "apres", "avant", "mangeons", "cette", "c'est", "est-ce", "je", "pas", "une", "des", "les", "dans"],
  swedish: ["hej", "tack", "snälla", "snalla", "ikväll", "ikvall", "idag", "mycket", "också", "ocksa", "inte", "jag", "är", "för", "ska", "vad", "hur", "när", "nar", "bara", "vill", "säger", "sager", "kommer", "äta", "ata", "kväll", "kvall", "middag", "något", "nagot", "någon", "nagon", "efter", "sedan", "blir", "eller", "från", "fran", "utan", "över", "redan", "alltid", "aldrig", "jätte", "jatte", "mår", "och", "att", "det", "ett", "till"],
  lithuanian: ["labas", "ačiū", "aciu", "šiandien", "siandien", "vakarienei", "vakarienė", "vakariene", "labai", "alkana", "alkanas", "esu", "esi", "esame", "ką", "kaip", "kada", "kur", "visada", "niekada", "turiu", "turi", "turime", "noriu", "gali", "čia", "cia", "dabar", "paskui", "prieš", "pries", "valgysime", "valgyti", "yra", "kad", "tai", "mes", "jis", "jinai", "aš"],
  portuguese: ["olá", "ola", "obrigado", "obrigada", "porque", "também", "tambem", "estou", "você", "voce", "vocês", "voces", "vamos", "noite", "fome", "muito", "muita", "não", "nao", "quando", "onde", "hoje", "amanhã", "amanha", "sempre", "nunca", "para", "então", "entao", "está", "esta", "estão", "estao", "sou", "somos", "tenho", "quero", "pode", "isso", "aqui", "agora", "depois", "antes", "gente", "pra", "já", "ja"],
  danish: ["hej", "tak", "meget", "også", "ogsa", "ikke", "jeg", "hvad", "hvor", "hvornår", "hvornaar", "bare", "vil", "siger", "kommer", "spise", "aften", "noget", "nogen", "efter", "bliver", "eller", "fra", "uden", "allerede", "altid", "aldrig", "sulten", "været", "vaeret", "værd", "vaerd", "må", "maa", "skal", "kan", "hun", "han", "vi", "dig", "mig", "og", "det", "til", "med"],
  german: ["hallo", "danke", "bitte", "heute", "abend", "essen", "hungrig", "sehr", "nicht", "ich", "und", "eine", "für", "fur", "auch", "schon", "noch", "aber", "dass", "mich", "dich", "wir", "was", "wie", "wann", "immer", "haben", "bin", "bist", "ist", "sind", "habe", "hat", "will", "kann", "hier", "jetzt", "später", "spater", "morgen", "nicht", "der", "die", "das", "ein", "mit"],
  italian: ["ciao", "grazie", "perché", "perche", "anche", "siamo", "sera", "stasera", "fame", "molto", "molta", "cosa", "quando", "dove", "oggi", "domani", "sempre", "dopo", "prima", "mangiamo", "sono", "notte", "questo", "questa", "qui", "adesso", "voglio", "posso", "può", "puo", "abbiamo", "niente", "però", "pero", "allora", "buonasera", "buongiorno"],
  polish: ["cześć", "czesc", "dzięki", "dzieki", "dzisiaj", "wieczorem", "bardzo", "głodna", "glodna", "głodny", "glodny", "jestem", "jesteś", "jestes", "jesteśmy", "jestesmy", "kiedy", "gdzie", "zawsze", "nigdy", "jeszcze", "chcę", "chce", "możesz", "mozesz", "tutaj", "teraz", "potem", "jemy", "proszę", "prosze", "jest", "nie", "się", "sie", "mamy", "mam", "dziś", "dzis"],
  dutch: ["vanavond", "vandaag", "honger", "eten", "gaan", "hebben", "niet", "voor", "ook", "wat", "hoe", "wanneer", "waar", "altijd", "nooit", "maar", "nog", "naar", "omdat", "deze", "hallo", "alsjeblieft", "dank", "zijn", "hebt", "heeft", "wil", "hier", "straks", "wij", "jij", "geen", "wel", "even", "lekker", "graag"],
};

const LETTERS: Partial<Record<DialogueLanguage, RegExp>> = {
  swedish: /[åäö]/gi,
  danish: /[æø]/gi,
  german: /[üß]/gi,
  french: /[œç]|[àâéèêëïîôùûÿ]/gi,
  spanish: /[ñ¿¡]/gi,
  portuguese: /[ãõ]/gi,
  lithuanian: /[ąčęėįšųūž]/gi,
  polish: /[ąćęłńśźż]/gi,
};

function tokens(text: string) {
  return (text.toLowerCase().match(/\p{L}+(?:['’]\p{L}+)?/gu) || []).filter((word) => word.length > 1);
}

function dialogueSample(text: string) {
  const quoted = [...text.matchAll(/[“"«„]([^”"»\n]{1,500})[”"»]/g)].map((match) => match[1].trim());
  const lines = text.split(/\n/);
  const spoken: string[] = [];
  let afterName = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      afterName = false;
      continue;
    }
    const colon = line.match(/^[^:\n]{1,40}:\s+(.+)$/);
    if (colon && /\p{L}/u.test(colon[1])) {
      spoken.push(colon[1]);
      afterName = false;
      continue;
    }
    if (/^(?:INT|EXT|I\/E)\b/i.test(line)) continue;
    if (/^[A-ZÅÄÖÆØÉÈÁÍÓÚ0-9][A-ZÅÄÖÆØÉÈÁÍÓÚ0-9 .'\-]{1,28}$/.test(line)) {
      afterName = true;
      continue;
    }
    if (afterName) spoken.push(line);
  }
  const picked = [...quoted, ...spoken].join("\n").trim();
  const pickedWords = tokens(picked);
  if (pickedWords.length >= 4) return picked;
  return text;
}

function scriptLanguage(text: string): DialogueLanguage | null {
  const kana = (text.match(/[\u3040-\u30ff]/g) || []).length;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const cyrillic = (text.match(/\p{Script=Cyrillic}/gu) || []).length;
  if (kana >= 2) return "japanese";
  if (cjk >= 2) return "chinese";
  if (cyrillic >= 4) return "russian";
  return null;
}

function scoreLanguage(sample: string, id: Exclude<DialogueLanguage, "russian" | "japanese" | "chinese">, words: string[]) {
  const list = new Set(words);
  const found = tokens(sample);
  let score = 0;
  const seen = new Set<string>();
  for (const word of found) {
    if (!list.has(word) || seen.has(word)) continue;
    seen.add(word);
    score += word.length >= 5 ? 2 : 1;
  }
  const letters = LETTERS[id];
  if (letters) score += Math.min(6, (sample.match(letters) || []).length * 2);
  return score;
}

export function detectDialogueLanguage(text: string): DialogueLanguage | null {
  const raw = text.trim();
  if (raw.length < 8) return null;
  const sample = dialogueSample(raw);
  const scripted = scriptLanguage(sample) || scriptLanguage(raw);
  if (scripted) return scripted;

  const ranked = (Object.keys(WORDS) as Array<keyof typeof WORDS>)
    .map((id) => ({ id, score: scoreLanguage(sample, id, WORDS[id]) }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const second = ranked[1];
  if (!best || best.score < 3) return null;
  if (second && best.score < second.score + 2) return null;
  return best.id;
}
