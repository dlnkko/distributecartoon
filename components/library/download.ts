function fileStem(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
}

export function videoDownloadName(title: string, label = "") {
  const stem = fileStem(title).slice(0, 80) || "Video";
  const extra = fileStem(label).slice(0, 40);
  if (!extra || extra.toLowerCase() === stem.toLowerCase()) return `${stem}.mp4`;
  return `${stem} - ${extra}.mp4`;
}

export function contentDisposition(name: string) {
  const file = `${fileStem(name.replace(/\.mp4$/i, "")).slice(0, 140) || "Video"}.mp4`;
  const ascii =
    file
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\x20-\x7E]/g, "")
      .replace(/["\\]/g, "")
      .trim() || "video.mp4";
  const fallback = ascii.toLowerCase().endsWith(".mp4") ? ascii : `${ascii}.mp4`;
  const encoded = encodeURIComponent(file).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function downloadHref(src: string, name: string) {
  const params = new URLSearchParams({ src, name });
  return `/api/download?${params.toString()}`;
}
