"use client";

import { CreateCard, ProcessingCard, VideoCard } from "@/components/library/VideoCard";
import type { LibraryGenerating, LibraryVideo, LibraryView } from "@/components/library/types";

export function VideoGrid({
  videos,
  generating,
  view,
  resolveSrc,
  downloadName,
  onPlay,
  onEdit,
  onDelete,
  onCreate,
  createLocked = false,
  createNotice = "",
  showCreate = true,
}: {
  videos: LibraryVideo[];
  generating: LibraryGenerating[];
  view: LibraryView;
  resolveSrc: (path?: string) => string;
  downloadName: (item: LibraryVideo) => string;
  onPlay: (item: LibraryVideo) => void;
  onEdit: (item: LibraryVideo) => void;
  onDelete?: (item: LibraryVideo) => Promise<void> | void;
  onCreate: () => void;
  createLocked?: boolean;
  createNotice?: string;
  showCreate?: boolean;
}) {
  return (
    <div className={view === "list" ? "cf-list" : "cf-grid"}>
      {showCreate ? <CreateCard onCreate={onCreate} view={view} locked={createLocked} notice={createNotice} /> : null}
      {generating.map((item) => (
        <ProcessingCard key={`generating-${item.projectId}-${item.label || "film"}`} item={item} view={view} />
      ))}
      {videos.map((item) => (
        <VideoCard
          key={item.key}
          item={item}
          view={view}
          resolveSrc={resolveSrc}
          downloadName={downloadName(item)}
          onPlay={() => onPlay(item)}
          onEdit={() => onEdit(item)}
          onDelete={item.badge === "Folder" && onDelete ? () => onDelete(item) : undefined}
        />
      ))}
    </div>
  );
}
