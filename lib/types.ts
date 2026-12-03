export type VisualStyle = "pixar" | "claymation" | "realistic";

export const DIALOGUE_LANGUAGES = [
  { id: "english", label: "English", native: "English", speech: "American English" },
  { id: "spanish", label: "Spanish", native: "Español", speech: "natural Latin American Spanish" },
  { id: "french", label: "French", native: "Français", speech: "natural French" },
  { id: "swedish", label: "Swedish", native: "Svenska", speech: "natural Swedish" },
  { id: "lithuanian", label: "Lithuanian", native: "Lietuvių", speech: "natural Lithuanian" },
  { id: "portuguese", label: "Portuguese", native: "Português", speech: "natural Portuguese" },
  { id: "russian", label: "Russian", native: "Русский", speech: "natural Russian" },
  { id: "japanese", label: "Japanese", native: "日本語", speech: "natural Japanese" },
  { id: "chinese", label: "Chinese", native: "中文", speech: "Mandarin Chinese" },
  { id: "danish", label: "Danish", native: "Dansk", speech: "natural Danish" },
  { id: "german", label: "German", native: "Deutsch", speech: "natural German" },
  { id: "italian", label: "Italian", native: "Italiano", speech: "natural Italian" },
  { id: "polish", label: "Polish", native: "Polski", speech: "natural Polish" },
  { id: "dutch", label: "Dutch", native: "Nederlands", speech: "natural Dutch" },
] as const;

export type DialogueLanguage = (typeof DIALOGUE_LANGUAGES)[number]["id"];

export function isVisualStyle(value: unknown): value is VisualStyle {
  return value === "pixar" || value === "claymation" || value === "realistic";
}

export function isDialogueLanguage(value: unknown): value is DialogueLanguage {
  return DIALOGUE_LANGUAGES.some((item) => item.id === value);
}

export function dialogueLanguageInfo(value: unknown) {
  return DIALOGUE_LANGUAGES.find((item) => item.id === value) || DIALOGUE_LANGUAGES[0];
}

export type AspectRatio = "16:9" | "9:16";
// Seedance tier for the film's takes. Flash is quicker and cheaper; it tops out at 720p and fewer references.
export type VideoModel = "seedance-2.5" | "seedance-2.5-flash";

export function isVideoModel(value: unknown): value is VideoModel {
  return value === "seedance-2.5" || value === "seedance-2.5-flash";
}
export type WorkflowStep = "script" | "structure" | "song" | "setup" | "review" | "cast" | "produce";
export type AgentMode = "plan" | "produce";

export type ChatRole = "user" | "assistant" | "system";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  attachments?: Array<{
    kind: "video" | "image";
    src: string;
    poster?: string;
    label?: string;
  }>;
};

export type DialogueLine = {
  speaker: string;
  line: string;
  voiceover?: boolean;
};

export type SceneShot = {
  seconds: number;
  camera: string;
  action: string;
};

export type Scene = {
  id: string;
  index: number;
  title: string;
  summary: string;
  location: string;
  characterNames: string[];
  extraNames: string[];
  dialogue: DialogueLine[];
  estimatedSeconds: number;
  camera: string;
  shots?: SceneShot[];
};

export type CharacterClip = {
  id: string;
  fileName: string;
  publicPath: string;
  remoteUrl: string;
  batchIndex: number;
  characterNames: string[];
};

export type Character = {
  id: string;
  name: string;
  slug: string;
  description: string;
  descriptionEdited?: boolean;
  voiceNotes: string;
  isExtra: boolean;
  lookConfirmed: boolean;
  lookRevisionUsed?: boolean;
  // Realistic song videos: no photo was uploaded, so this person is written in words.
  wordsOnly?: boolean;
  sourceRefId?: string;
  portraitFileName?: string;
  portraitPublicPath?: string;
  portraitRemoteUrl?: string;
  anchorVideoPublicPath?: string;
  anchorVideoRemoteUrl?: string;
  anchorVideoTaskId?: string;
  anchorAttempts?: number;
  anchorRetryAt?: string;
  anchorSourceUrl?: string;
  latestVideoFileName?: string;
  latestVideoPublicPath?: string;
  latestVideoRemoteUrl?: string;
  clips: CharacterClip[];
};

export type ScriptCastMember = {
  name: string;
  role: string;
};

export type ReferenceKind = "character" | "product" | "logo" | "location" | "other";

export type ScriptRefCue = {
  kind: ReferenceKind;
  cue: string;
  sceneIndexes: number[];
};

export type ReferenceAsset = {
  id: string;
  kind: ReferenceKind;
  label: string;
  notes: string;
  lookNotes?: string;
  pageUrl?: string;
  pageContext?: string;
  useNotes?: string;
  whenNotes?: string;
  extraContext?: string;
  productRead?: string;
  productReadKey?: string;
  useVideoFileName?: string;
  useVideoPublicPath?: string;
  useVideoRemoteUrl?: string;
  useVideoNote?: string;
  imageNote?: string;
  isApp?: boolean;
  savedProductId?: string;
  extraImagePaths?: string[];
  includeInVideo: boolean;
  originalFileName?: string;
  originalPublicPath?: string;
  originalRemoteUrl?: string;
  stylizedFileName?: string;
  stylizedPublicPath?: string;
  stylizedRemoteUrl?: string;
  status: "empty" | "uploaded" | "stylizing" | "ready" | "error";
  error?: string;
};

export type BatchStatus =
  | "planned"
  | "needs_frame"
  | "generating_frame"
  | "generating_video"
  | "done"
  | "error";

export type BatchFailure = {
  at: string;
  message: string;
  taskId?: string;
};

export type Batch = {
  id: string;
  index: number;
  duration: number;
  sceneIndexes: number[];
  characterNames: string[];
  extraNames: string[];
  introducesNewLead: boolean;
  newLeadNames: string[];
  cameraPlan: string;
  videoPrompt: string;
  promptReady?: boolean;
  faceRefsDropped?: boolean;
  framePrompt: string;
  pacingNotes: string;
  status: BatchStatus;
  error?: string;
  failures?: BatchFailure[];
  frameFileName?: string;
  framePublicPath?: string;
  frameRemoteUrl?: string;
  videoFileName?: string;
  videoPublicPath?: string;
  videoRemoteUrl?: string;
  kieVideoTaskId?: string;
  attempts?: number;
  nextRetryAt?: string;
  continuityFlags?: string[];
  submittedAt?: string;
  readyAt?: string;
  storedAt?: string;
  tailPublicPath?: string;
  tailRemoteUrl?: string;
  tailCutKey?: string;
  tailAttempts?: number;
  voiceRefs?: Array<{ name: string; publicPath: string; remoteUrl: string }>;
  voiceRefKey?: string;
  voiceCuts?: string;
  voiceCutKey?: string;
  voiceCutAttempts?: number;
  seenContinuity?: string;
  seenContinuityKey?: string;
  seenAttempts?: number;
};

export type PendingTask = {
  kind: "plan" | "cast";
  startedAt: string;
};

export type VideoEditJob = {
  id: string;
  sourcePath: string;
  mode: "edit" | "add";
  start: number;
  end: number;
  note: string;
  characters: string[];
  outputSeconds?: number;
  referenceFragment?: boolean;
  prompt?: string;
  status: "preparing" | "generating" | "splicing" | "done" | "error";
  taskId?: string;
  clipPath?: string;
  error?: string;
  resultPath?: string;
  splicingAt?: string;
  createdAt: string;
};

export type NarratorVoice = {
  source: string;
  taskId?: string;
  remoteUrl?: string;
  publicPath?: string;
  attempts?: number;
};

export type ArchivedVideo = {
  id: string;
  title: string;
  publicPath: string;
  posterPath?: string;
  duration: number;
  index: number;
  createdAt: string;
};

export type ProjectClip = {
  id: string;
  kind: "edit" | "scene";
  title: string;
  note: string;
  publicPath: string;
  duration: number;
  createdAt: string;
  sourcePath?: string;
};

export type LocationPlate = {
  name: string;
  publicPath: string;
  remoteUrl: string;
};

export type SongClip = {
  index: number;
  startSeconds: number;
  durationSeconds: number;
  publicPath: string;
  bridgePublicPath?: string;
};

export type SongPerformance = "voiceover" | "lipsync";

export type SongWord = {
  text: string;
  start: number;
  end: number;
};

export type SongLine = {
  text: string;
  start: number;
  end: number;
  part: number;
};

// One beat of the user's brief, matched to the song's clock.
export type SongBeat = {
  start: number;
  end: number;
  section: string;
  picture: string;
  lyric: string;
  product: boolean;
};

export type Song = {
  fileName: string;
  durationSeconds: number;
  lyrics: string;
  words?: SongWord[];
  lines?: SongLine[];
  timedLyrics?: string;
  lyricSource?: "gemini";
  productBrief?: string;
  brief?: string;
  briefName?: string;
  beats?: SongBeat[];
  performance?: SongPerformance;
  fullPublicPath?: string;
  clips: SongClip[];
};

export type Project = {
  id: string;
  title: string;
  style: VisualStyle;
  dialogueLanguage?: DialogueLanguage;
  aspectRatio: AspectRatio;
  videoModel?: VideoModel;
  scriptName: string;
  scriptText: string;
  storyMode?: "manual" | "automatic";
  scriptSource?: string;
  storyBrief?: string;
  storyBriefKey?: string;
  productShownKey?: string;
  productShownIndexes?: number[];
  placeReadKey?: string;
  scriptCast?: ScriptCastMember[];
  song?: Song;
  characters: Character[];
  scenes: Scene[];
  batches: Batch[];
  archivedVideos?: ArchivedVideo[];
  clips?: ProjectClip[];
  references: ReferenceAsset[];
  locationPlates?: LocationPlate[];
  scriptRefCues: ScriptRefCue[];
  skippedRefs: boolean;
  ownerId?: string;
  paidAt?: string;
  paymentId?: string;
  targetDurationSeconds?: number;
  recommendedDurationSeconds?: number;
  durationPending?: boolean;
  durationAuto?: boolean;
  workflowStep?: WorkflowStep;
  lastVideoFileName?: string;
  lastVideoRemoteUrl?: string;
  lastVideoPublicPath?: string;
  joinedVideoPublicPath?: string;
  joinedVideoRemoteUrl?: string;
  joinedVideoFileName?: string;
  joinedSource?: string;
  produceStartedAt?: string;
  keepGenerating?: boolean;
  platesTried?: boolean;
  narratorVoice?: NarratorVoice;
  pendingTask?: PendingTask;
  taskError?: string;
  produceError?: string;
  videoEdit?: VideoEditJob;
  pendingQuestions: string[];
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
};

export type StudioEvent =
  | { type: "status"; text: string }
  | { type: "message"; message: ChatMessage }
  | { type: "project"; project: Project }
  | { type: "error"; text: string }
  | { type: "done" };
