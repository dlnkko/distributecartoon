export type LibraryVideo = {
  key: string;
  projectId: string;
  title: string;
  src: string;
  poster?: string;
  duration: number;
  index: number;
  parts: number;
  createdAt: string;
  badge?: string;
};

export type LibraryGenerating = {
  projectId: string;
  title: string;
  duration: number;
  label?: string;
  kind?: "edit" | "scene";
};

export type LibraryFilter = "all" | "60" | "120" | "processing";
export type LibrarySort = "newest" | "oldest" | "longest";
export type LibraryView = "grid" | "list";
export type LibraryZone = "videos" | "drafts" | "products" | "stories" | "clone" | "teams";

export type LibraryDraft = {
  id: string;
  title: string;
  kind: "Script" | "Song";
  step: string;
  updatedAt: string;
};

export type LibraryProfile = {
  email: string;
  displayName: string;
  avatarUrl?: string;
};
