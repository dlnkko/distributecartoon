"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import type { Project } from "@/lib/types";
import { MAX_PRODUCT_PHOTOS, MAX_PRODUCT_VIDEOS, type SavedMedia, type SavedProduct } from "@/lib/saved-products";

const CARD =
  "rounded-[22px] border border-white/80 bg-[var(--cf-surface)] shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_18px_40px_-24px_rgba(12,12,12,0.28),0_2px_6px_rgba(12,12,12,0.05)]";
const FIELD =
  "mt-2 h-11 w-full rounded-2xl border border-black/[0.06] bg-[rgba(247,248,250,0.92)] px-3.5 text-sm text-[var(--cf-ink)] outline-none shadow-[inset_0_1px_2px_rgba(12,12,12,0.04)] placeholder:text-[var(--cf-muted)] focus:border-[#3d5afe]/40 focus:bg-white focus:shadow-[0_0_0_4px_rgba(61,90,254,0.12)]";
const AREA =
  "mt-2 min-h-[5.5rem] w-full resize-none rounded-2xl border border-black/[0.06] bg-[rgba(247,248,250,0.92)] px-3.5 py-3 text-sm leading-6 text-[var(--cf-ink)] outline-none shadow-[inset_0_1px_2px_rgba(12,12,12,0.04)] placeholder:text-[var(--cf-muted)] focus:border-[#3d5afe]/40 focus:bg-white focus:shadow-[0_0_0_4px_rgba(61,90,254,0.12)]";

function mediaSrc(publicPath?: string) {
  if (!publicPath) return "";
  if (/^https?:\/\//i.test(publicPath)) return publicPath;
  const relative = publicPath.replace(/^\/(?:generated|api\/media)\//, "").replace(/^\//, "");
  return `/api/media/${relative}`;
}

function LocalPhoto({ file }: { file: File }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!src) return <span className="h-full w-full rounded-xl bg-black/[0.04]" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className="h-full w-full object-cover" />;
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-[var(--cf-ink)]">{label}</span>
        {hint ? <span className="text-[11px] text-[var(--cf-muted)]">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

function DropZone({
  label,
  hint,
  accept,
  multiple,
  disabled,
  onFiles,
}: {
  label: string;
  hint: string;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: FileList | null) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  function take(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setOver(false);
    if (!disabled) onFiles(event.dataTransfer.files);
  }

  return (
    <label
      htmlFor={id}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={take}
      className={`flex min-h-[8.5rem] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-6 text-center transition ${
        disabled
          ? "cursor-not-allowed border-black/[0.06] bg-black/[0.02] opacity-60"
          : over
            ? "border-[#3d5afe] bg-[rgba(61,90,254,0.08)]"
            : "border-black/[0.12] bg-[rgba(247,248,250,0.7)] hover:border-[#3d5afe]/40 hover:bg-white"
      }`}
    >
      <span className="grid size-11 place-items-center rounded-2xl bg-white shadow-[0_8px_20px_-12px_rgba(61,90,254,0.7),0_1px_0_rgba(255,255,255,1)_inset]">
        <svg viewBox="0 0 24 24" className="size-5 text-[#3d5afe]" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <path d="M12 16V7m0 0 3.5 3.5M12 7 8.5 10.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 16.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1.5" strokeLinecap="round" />
        </svg>
      </span>
      <span className="mt-3 text-sm font-medium text-[var(--cf-ink)]">{label}</span>
      <span className="mt-1 max-w-[16rem] text-[12px] leading-5 text-[var(--cf-muted)]">{hint}</span>
      <input
        id={id}
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </label>
  );
}

export function ProductsPanel() {
  const [products, setProducts] = useState<SavedProduct[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string>("");
  const [name, setName] = useState("");
  const [pageUrl, setPageUrl] = useState("");
  const [useNotes, setUseNotes] = useState("");
  const [whenNotes, setWhenNotes] = useState("");
  const [extraContext, setExtraContext] = useState("");
  const [isApp, setIsApp] = useState(false);
  const [keptPhotos, setKeptPhotos] = useState<SavedMedia[]>([]);
  const [keptVideos, setKeptVideos] = useState<SavedMedia[]>([]);
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [videoFiles, setVideoFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState("");
  const [confirmId, setConfirmId] = useState("");

  async function load() {
    const res = await fetch("/api/products");
    const json = (await res.json().catch(() => ({}))) as { products?: SavedProduct[]; error?: string };
    if (!res.ok) {
      setError(json.error || "Couldn't load products.");
      return;
    }
    setProducts(json.products || []);
  }

  useEffect(() => {
    void load();
  }, []);

  function blank() {
    setEditing("");
    setName("");
    setPageUrl("");
    setUseNotes("");
    setWhenNotes("");
    setExtraContext("");
    setIsApp(false);
    setKeptPhotos([]);
    setKeptVideos([]);
    setPhotoFiles([]);
    setVideoFiles([]);
    setError("");
    setConfirmId("");
  }

  function startAdd() {
    blank();
    setOpen(true);
  }

  function edit(product: SavedProduct) {
    setEditing(product.id);
    setName(product.name);
    setPageUrl(product.pageUrl);
    setUseNotes(product.useNotes);
    setWhenNotes(product.whenNotes);
    setExtraContext(product.extraContext);
    setIsApp(product.isApp);
    setKeptPhotos(product.photos);
    setKeptVideos(product.videos);
    setPhotoFiles([]);
    setVideoFiles([]);
    setError("");
    setConfirmId("");
    setOpen(true);
  }

  async function fillFromPage() {
    const url = pageUrl.trim();
    if (!url || filling || busy) return;
    setFilling(true);
    setError("");
    try {
      const res = await fetch("/api/products/fill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const json = (await res.json().catch(() => ({}))) as { useNotes?: string; whenNotes?: string; error?: string };
      if (!res.ok || !json.useNotes || !json.whenNotes) {
        setError(json.error || "Couldn't read that product page.");
        return;
      }
      setUseNotes(json.useNotes);
      setWhenNotes(json.whenNotes);
    } catch {
      setError("Couldn't read that product page.");
    } finally {
      setFilling(false);
    }
  }

  function addPhotos(list: FileList | null) {
    const incoming = Array.from(list || []);
    const room = MAX_PRODUCT_PHOTOS - keptPhotos.length - photoFiles.length;
    if (incoming.length > room) setError(isApp ? "You can add up to 5 screens." : "You can add up to 5 photos.");
    if (room > 0) setPhotoFiles((current) => [...current, ...incoming.slice(0, room)]);
  }

  function addVideos(list: FileList | null) {
    const incoming = Array.from(list || []);
    const room = MAX_PRODUCT_VIDEOS - keptVideos.length - videoFiles.length;
    if (incoming.length > room) setError("You can add up to 2 videos.");
    if (room > 0) setVideoFiles((current) => [...current, ...incoming.slice(0, room)]);
  }

  function remember(product: SavedProduct) {
    setProducts((current) => [product, ...current.filter((item) => item.id !== product.id)]);
  }

  async function upload(id: string, kind: "image" | "video", file: File) {
    const form = new FormData();
    form.set("id", id);
    form.set("kind", kind);
    form.set("file", file);
    const res = await fetch("/api/products", { method: "POST", body: form });
    const json = (await res.json().catch(() => ({}))) as { product?: SavedProduct; error?: string };
    if (!json.product) throw new Error(json.error || "Couldn't add that file.");
    return json.product;
  }

  async function saveText() {
    setBusy(true);
    setError("");
    const res = await fetch("/api/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editing || undefined,
        name,
        pageUrl,
        useNotes,
        whenNotes,
        extraContext,
        isApp,
        photoPaths: keptPhotos.map((item) => item.path),
        videoPaths: keptVideos.map((item) => item.path),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { product?: SavedProduct; error?: string };
    if (!json.product) {
      setError(json.error || "Couldn't save that product.");
      setBusy(false);
      return;
    }
    let product = json.product;
    const photos = photoFiles;
    const videos = videoFiles;
    setPhotoFiles([]);
    setVideoFiles([]);
    try {
      for (const file of photos) product = await upload(product.id, "image", file);
      for (const file of videos) product = await upload(product.id, "video", file);
    } catch (reason) {
      remember(product);
      setEditing(product.id);
      setKeptPhotos(product.photos);
      setKeptVideos(product.videos);
      setError(reason instanceof Error ? reason.message : "Couldn't add that file.");
      setBusy(false);
      return;
    }
    remember(product);
    blank();
    setOpen(false);
    setBusy(false);
  }

  async function remove(id: string) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/products?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) setError(json.error || "Couldn't delete that product.");
    else {
      setProducts((current) => current.filter((item) => item.id !== id));
      if (editing === id) {
        blank();
        setOpen(false);
      }
    }
    setConfirmId("");
    setBusy(false);
  }

  const photoCount = keptPhotos.length + photoFiles.length;
  const videoCount = keptVideos.length + videoFiles.length;

  if (!open) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {error ? <p className="text-sm text-[#e11d48]">{error}</p> : null}
        {products.length === 0 ? (
          <button
            type="button"
            onClick={startAdd}
            className={`${CARD} flex min-h-56 flex-col items-center justify-center px-6 py-12 text-center`}
          >
            <span className="grid size-14 place-items-center rounded-2xl bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white shadow-[0_12px_28px_-10px_rgba(61,90,254,0.7)]">
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                <path d="M12 7v10M7 12h10" strokeLinecap="round" />
              </svg>
            </span>
            <span className="display mt-5 text-3xl">Add your first product</span>
            <span className="mt-2 max-w-sm text-sm leading-6 text-[var(--cf-muted)]">
              Save the page, the photos, and how it is used. Then pick it in any video.
            </span>
          </button>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-[var(--cf-muted)]">
                {products.length} {products.length === 1 ? "product" : "products"} ready for any video.
              </p>
              <button
                type="button"
                onClick={startAdd}
                className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-xl bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] px-4 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgba(61,90,254,0.7)]"
              >
                <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <path d="M8 3.5v9M3.5 8h9" strokeLinecap="round" />
                </svg>
                Add product
              </button>
            </div>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {products.map((product) => {
                const photo = product.photos[0]?.path || product.imagePath;
                const deleting = confirmId === product.id;
                return (
                  <li key={product.id}>
                    <article className={`${CARD} flex h-full flex-col overflow-hidden p-3`}>
                      <div className="flex items-start gap-3">
                        {photo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={mediaSrc(photo)} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover shadow-[0_8px_18px_-10px_rgba(12,12,12,0.5)]" />
                        ) : (
                          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-black/[0.04] text-xs font-medium text-[var(--cf-muted)]">
                            {product.name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0 flex-1 pt-0.5">
                          <h3 className="truncate text-[15px] font-semibold tracking-[-0.02em]">{product.name}</h3>
                          <p className="mt-1 truncate text-xs text-[var(--cf-muted)]">
                            {product.pageUrl ? product.pageUrl.replace(/^https?:\/\//, "") : "No page yet"}
                          </p>
                          <p className="mt-2 text-[11px] text-[var(--cf-muted)]">
                            {product.photos.length} {product.isApp ? (product.photos.length === 1 ? "screen" : "screens") : product.photos.length === 1 ? "photo" : "photos"}
                            <span className="px-1.5 text-black/20">·</span>
                            {product.videos.length} {product.videos.length === 1 ? "video" : "videos"}
                          </p>
                        </div>
                      </div>
                      {deleting ? (
                        <div className="mt-3 flex items-center gap-2">
                          <p className="min-w-0 flex-1 text-xs text-[var(--cf-muted)]">Delete this product?</p>
                          <button type="button" onClick={() => setConfirmId("")} className="h-9 rounded-xl px-3 text-xs">
                            Keep
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void remove(product.id)}
                            className="h-9 rounded-xl bg-[#e11d48] px-3 text-xs font-semibold text-white disabled:opacity-40"
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <div className="mt-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => edit(product)}
                            className="h-10 flex-1 rounded-xl bg-black/[0.05] text-sm font-medium hover:bg-black/[0.08]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmId(product.id)}
                            className="h-10 rounded-xl px-3 text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </article>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <button
        type="button"
        onClick={() => {
          blank();
          setOpen(false);
        }}
        className="inline-flex items-center gap-1.5 self-start text-sm text-[var(--cf-muted)] hover:text-[var(--cf-ink)]"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <path d="M10 3.5 5.5 8 10 12.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        All products
      </button>
      <form
        className={`${CARD} p-5 sm:p-6`}
        onSubmit={(event) => {
          event.preventDefault();
          void saveText();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--cf-muted)]">
              {editing ? "Edit product" : "New product"}
            </p>
            <h3 className="display mt-1 text-2xl">{editing ? "Update this product" : "Save a product"}</h3>
          </div>
        </div>

        <div className="mt-6 grid gap-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Name">
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Backbrace" className={FIELD} />
            </Field>
            <Field label="Product page">
              <input
                value={pageUrl}
                onChange={(event) => setPageUrl(event.target.value)}
                placeholder="https://"
                inputMode="url"
                className={FIELD}
              />
            </Field>
          </div>
          {pageUrl.trim() ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-5 text-[var(--cf-muted)]">Read the page and fill how and when it is used. You can edit both after.</p>
              <button
                type="button"
                disabled={filling || busy}
                onClick={() => void fillFromPage()}
                className="h-11 shrink-0 rounded-xl border border-[#3d5afe]/30 bg-[rgba(61,90,254,0.08)] px-4 text-sm font-semibold text-[#2a3fcf] disabled:opacity-40"
              >
                {filling ? "Reading the page…" : "Fill from page"}
              </button>
            </div>
          ) : null}
          <button
            type="button"
            aria-pressed={isApp}
            onClick={() => setIsApp((value) => !value)}
            className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left ${
              isApp ? "border-[#3d5afe] bg-[rgba(61,90,254,0.08)]" : "border-black/[0.08] bg-[rgba(247,248,250,0.92)]"
            }`}
          >
            <span
              className={`grid size-5 shrink-0 place-items-center rounded-md border text-[11px] font-semibold ${
                isApp ? "border-[#3d5afe] bg-[#3d5afe] text-white" : "border-black/20 bg-white text-transparent"
              }`}
            >
              ✓
            </span>
            <span>
              <span className="block text-sm font-medium">Is your product an app?</span>
              <span className="mt-0.5 block text-xs leading-5 text-[var(--cf-muted)]">
                {isApp ? "Every video keeps it inside an iPhone screen." : "Turn this on for an app, then upload screens."}
              </span>
            </span>
          </button>
          <Field label="How it is used" hint="What someone does with it">
            <textarea
              value={useNotes}
              onChange={(event) => setUseNotes(event.target.value)}
              placeholder="Worn on the lower back, over a shirt."
              className={AREA}
            />
          </Field>
          <Field label="When it is used" hint="The moment it appears">
            <textarea
              value={whenNotes}
              onChange={(event) => setWhenNotes(event.target.value)}
              placeholder="After lifting, at a desk, before bed."
              className={AREA}
            />
          </Field>
          <Field label="Anything else" hint="Optional">
            <textarea
              value={extraContext}
              onChange={(event) => setExtraContext(event.target.value)}
              placeholder="Color, size, or a detail the story should keep."
              className={AREA}
            />
          </Field>
        </div>

        <div className="mt-7 grid gap-5 sm:grid-cols-2">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[13px] font-medium">{isApp ? "Screens" : "Photos"}</p>
              <p className="text-[11px] text-[var(--cf-muted)]">{photoCount} of 5</p>
            </div>
            <div className="mt-2">
              <DropZone
                label={isApp ? "Drop screens here" : "Drop photos here"}
                hint={isApp ? "Or tap to choose. Up to 5 screens of the app." : "Or tap to choose. Up to 5 photos of the product and the pack."}
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                disabled={busy || photoCount >= MAX_PRODUCT_PHOTOS}
                onFiles={addPhotos}
              />
            </div>
            {photoCount ? (
              <ul className="mt-3 grid grid-cols-3 gap-2">
                {keptPhotos.map((item) => (
                  <li key={item.path} className="group relative overflow-hidden rounded-2xl bg-black/[0.04] shadow-[0_8px_18px_-12px_rgba(12,12,12,0.45)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mediaSrc(item.path)} alt="" className="aspect-square w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setKeptPhotos((current) => current.filter((photo) => photo.path !== item.path))}
                      className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/70 text-white"
                      aria-label={isApp ? "Remove screen" : "Remove photo"}
                    >
                      ×
                    </button>
                  </li>
                ))}
                {photoFiles.map((file, index) => (
                  <li key={`${file.name}-${file.lastModified}-${index}`} className="relative overflow-hidden rounded-2xl bg-black/[0.04] shadow-[0_8px_18px_-12px_rgba(12,12,12,0.45)]">
                    <span className="block aspect-square overflow-hidden">
                      <LocalPhoto file={file} />
                    </span>
                    <button
                      type="button"
                      onClick={() => setPhotoFiles((current) => current.filter((_, item) => item !== index))}
                      className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/70 text-white"
                      aria-label={isApp ? "Remove screen" : "Remove photo"}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[13px] font-medium">Use videos</p>
              <p className="text-[11px] text-[var(--cf-muted)]">{videoCount} of 2</p>
            </div>
            <div className="mt-2">
              <DropZone
                label="Drop a use video"
                hint="Up to 2 videos, 20 seconds each, of someone using it."
                accept="video/mp4,video/quicktime,video/webm"
                multiple
                disabled={busy || videoCount >= MAX_PRODUCT_VIDEOS}
                onFiles={addVideos}
              />
            </div>
            {videoCount ? (
              <ul className="mt-3 flex flex-col gap-2">
                {keptVideos.map((item) => (
                  <li key={item.path} className="flex items-center gap-2 rounded-2xl bg-[rgba(247,248,250,0.9)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
                    <span className="grid size-9 place-items-center rounded-xl bg-white text-[11px] font-medium shadow-[0_4px_10px_-6px_rgba(12,12,12,0.4)]">
                      MP4
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs">{item.path.split("/").pop()}</span>
                    <button
                      type="button"
                      onClick={() => setKeptVideos((current) => current.filter((video) => video.path !== item.path))}
                      className="grid size-7 place-items-center rounded-full text-[var(--cf-muted)] hover:bg-black/[0.06]"
                      aria-label="Remove video"
                    >
                      ×
                    </button>
                  </li>
                ))}
                {videoFiles.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-2xl bg-[rgba(247,248,250,0.9)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
                    <span className="grid size-9 place-items-center rounded-xl bg-white text-[11px] font-medium shadow-[0_4px_10px_-6px_rgba(12,12,12,0.4)]">
                      MP4
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setVideoFiles((current) => current.filter((_, item) => item !== index))}
                      className="grid size-7 place-items-center rounded-full text-[var(--cf-muted)] hover:bg-black/[0.06]"
                      aria-label="Remove video"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        <p className="mt-5 text-[12px] leading-5 text-[var(--cf-muted)]">This stays on your account and can be used in any video.</p>
        {error ? <p className="mt-3 text-sm text-[#e11d48]">{error}</p> : null}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => {
              blank();
              setOpen(false);
            }}
            className="h-11 rounded-xl px-4 text-sm text-[var(--cf-muted)] hover:bg-black/[0.04] hover:text-[var(--cf-ink)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="btn-primary h-11 rounded-xl bg-[linear-gradient(135deg,var(--cf-accent-a),var(--cf-accent-b))] px-5 text-sm font-semibold text-white shadow-[0_12px_28px_-12px_rgba(61,90,254,0.8)] disabled:opacity-40"
          >
            {busy ? "Saving…" : editing ? "Save changes" : "Save product"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function SavedProductPicker({
  projectId,
  selectedIds,
  disabled,
  onChanged,
  onOpenProducts,
}: {
  projectId: string;
  selectedIds: string[];
  disabled?: boolean;
  onChanged: (project: Project) => void;
  onOpenProducts: () => void;
}) {
  const [products, setProducts] = useState<SavedProduct[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    let stop = false;
    void fetch("/api/products")
      .then((res) => res.json())
      .then((json: { products?: SavedProduct[] }) => {
        if (!stop) setProducts(json.products || []);
      })
      .catch(() => {
        if (!stop) setError("Couldn't load saved products.");
      });
    return () => {
      stop = true;
    };
  }, [projectId]);

  async function toggle(productId: string) {
    setBusyId(productId);
    setError("");
    const res = await fetch("/api/products/use", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, productId }),
    });
    const json = (await res.json().catch(() => ({}))) as { project?: Project; error?: string };
    if (json.project) onChanged(json.project);
    else setError(json.error || "Couldn't use that product.");
    setBusyId("");
  }

  const chosen = products.filter((product) => selectedIds.includes(product.id));

  function row(product: SavedProduct, selected: boolean) {
    return (
      <button
        key={product.id}
        type="button"
        disabled={disabled || Boolean(busyId)}
        onClick={() => void toggle(product.id)}
        className={`flex w-full items-center gap-3 px-3 py-2.5 text-left disabled:opacity-50 ${selected ? "bg-[rgba(61,90,254,0.08)]" : "hover:bg-black/[0.04]"}`}
      >
        {product.imagePath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaSrc(product.imagePath)} alt="" className="size-11 shrink-0 rounded-xl object-cover shadow-[0_6px_14px_-8px_rgba(12,12,12,0.5)]" />
        ) : (
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-black/[0.06] text-sm font-medium text-[var(--muted)]">
            {product.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{product.name}</span>
          <span className="block text-[11px] text-[var(--muted)]">{selected ? "Selected" : "Use this product"}</span>
        </span>
        <span
          className={`grid size-5 shrink-0 place-items-center rounded-full ${selected ? "bg-[linear-gradient(135deg,#3d5afe,#5b6cff)] text-white" : "border border-black/10"}`}
          aria-hidden
        >
          {selected ? (
            <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M3.5 8.2 6.4 11l6.1-6.2" />
            </svg>
          ) : null}
        </span>
      </button>
    );
  }

  return (
    <div>
      <div className="overflow-hidden rounded-[22px] border border-white/80 bg-[var(--cf-surface)] shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_18px_40px_-24px_rgba(12,12,12,0.28),0_2px_6px_rgba(12,12,12,0.05)]">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((value) => !value)}
          className="flex h-12 w-full items-center justify-between px-4 text-sm font-medium disabled:opacity-50"
          aria-expanded={open}
        >
          Choose product
          <svg viewBox="0 0 16 16" className={`size-4 text-[var(--muted)] transition ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <path d="M4 6.5 8 10.5 12 6.5" />
          </svg>
        </button>
        {chosen.length && !open ? <div className="border-t border-black/[0.06]">{chosen.map((product) => row(product, true))}</div> : null}
        {open ? (
          <div className="border-t border-black/[0.06]">
            {products.length ? (
              products.map((product) => row(product, selectedIds.includes(product.id)))
            ) : (
              <p className="px-4 py-3 text-sm text-[var(--muted)]">No saved products yet.</p>
            )}
            <button
              type="button"
              onClick={onOpenProducts}
              className="flex w-full items-center gap-3 border-t border-black/[0.06] px-3 py-2.5 text-left text-sm text-[var(--muted)] hover:bg-black/[0.04] hover:text-[var(--ink)]"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-dashed border-black/10 text-lg leading-none">+</span>
              Add new product
            </button>
          </div>
        ) : null}
      </div>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
