"use client";
import { useActionState, useRef, useState, startTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { removePhoto, uploadPhoto } from "./actions";

const SIZE = 512;

/** Crops to a centred square, scales to 512 px and re-encodes as JPEG, which also drops EXIF data (GPS etc.). */
async function squareJpeg(file: File) {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(img.width, img.height);
  const out = Math.min(SIZE, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  img.close();
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/jpeg", 0.86));
}

/** Upload, change or remove the photo on the member card. */
export function PhotoForm({ hasPhoto }: { hasPhoto: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [upState, upload, uploading] = useActionState(uploadPhoto, null);
  const [rmState, remove, removing] = useActionState(removePhoto, null);
  const [readError, setReadError] = useState("");
  const [last, setLast] = useState<"up" | "rm">("up");
  const state = last === "up" ? upState : rmState;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setReadError("");
    setLast("up");
    try {
      const fd = new FormData();
      fd.set("photo", await squareJpeg(file), "photo.jpg");
      startTransition(() => upload(fd));
    } catch {
      setReadError("Couldn’t read that image. Try a JPEG, PNG or WebP photo.");
    } finally {
      if (input.current) input.current.value = ""; // picking the same file again still triggers a change
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} id="card-photo" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} onChange={(e) => pick(e.target.files?.[0])} />
        <Button type="button" small variant="secondary" disabled={uploading || removing} onClick={() => input.current?.click()}>
          {uploading ? "Uploading…" : hasPhoto ? "Change photo" : "Add your photo"}
        </Button>
        {hasPhoto && (
          <Button type="button" small variant="ghost" disabled={uploading || removing} onClick={() => { setLast("rm"); startTransition(() => remove()); }}>
            {removing ? "Removing…" : "Remove"}
          </Button>
        )}
      </div>
      <p className="text-sm text-muted">Shown on your member card, cropped to a circle from the centre of the photo.</p>
      <div aria-live="polite">
        {readError && <Notice tone="error">{readError}</Notice>}
        {!readError && state?.error && <Notice tone="error">{state.error}</Notice>}
        {!readError && state?.ok && <Notice tone="success">{state.ok}</Notice>}
      </div>
    </div>
  );
}
