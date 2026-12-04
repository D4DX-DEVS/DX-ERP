"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ImageUp, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { uploadFile } from "@/components/ui/file-upload";
import { ActionForm, Field, FormActions, FormGrid, SubmitButton } from "@/components/ui/form";
import { Checkbox, Input, Select } from "@/components/ui/input";
import type { CardView } from "@/lib/id-card/card";
import { CARD_W, PHOTO_SHIFT, PHOTO_ZOOM } from "@/lib/id-card/layout";
import { removeBackground } from "@/lib/id-card/remove-background";
import type { IdCardPhotoFit } from "@/lib/models";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limit";
import { BLOOD_GROUPS } from "../../_lib/constants";
import { saveIdCard } from "../actions";
import { IdCardFace } from "./id-card-face";

export interface CardDefaults {
  name: string;
  designation: string;
  email: string;
  phone: string;
  location: string;
  bloodGroup: string;
}

const MAX_SIDE = 700;
const MIN_SIDE = 320;

type Picture = ImageBitmap | HTMLCanvasElement;

/**
 * The part of the picture that isn't transparent, in its own pixels, and whether it has a transparent background at
 * all. Background removers keep the original canvas, so a cut-out often comes with wide empty margins; trimming them
 * lets the person fill the card's photo area.
 */
function scanAlpha(picture: Picture): { x: number; y: number; w: number; h: number; transparent: boolean } {
  const full = { x: 0, y: 0, w: picture.width, h: picture.height, transparent: false };
  const scale = Math.min(1, 1000 / Math.max(picture.width, picture.height));
  const [w, h] = [Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale))];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return full;
  ctx.drawImage(picture, 0, 0, w, h);
  const alpha = ctx.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1, clear] = [w, h, -1, -1, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = alpha[(y * w + x) * 4 + 3];
      if (a < 128) clear++;
      if (a > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return full;
  const x = Math.max(0, Math.floor(x0 / scale) - 1);
  const top = Math.max(0, Math.floor(y0 / scale) - 1);
  return {
    x,
    y: top,
    w: Math.min(picture.width, Math.ceil((x1 + 1) / scale) + 1) - x,
    h: Math.min(picture.height, Math.ceil((y1 + 1) / scale) + 1) - top,
    transparent: clear > w * h * 0.01,
  };
}

/**
 * Re-draws the photo as a PNG, trimmed to the person: the background removed first when asked (unless the picture is
 * already a cut-out), in black and white when asked, at most 700 px (enough for the 300 dpi print) and small enough
 * for the upload limit.
 */
async function preparePhoto(file: File, opts: { cutOut: boolean; mono: boolean; onStatus: (status: string) => void }): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    let picture: Picture = bitmap;
    let crop = scanAlpha(bitmap);
    if (opts.cutOut && !crop.transparent) {
      picture = await removeBackground(bitmap, (stage, megabytes) =>
        opts.onStatus(
          stage === "remove"
            ? "Removing the background…"
            : `Loading the background remover (first time only)…${megabytes ? ` ${Math.round(megabytes)} of about 28 MB` : ""}`,
        ),
      );
      crop = scanAlpha(picture);
    }
    opts.onStatus("Uploading…");
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("This browser can't process images.");
    const longest = Math.max(crop.w, crop.h);
    for (let side = Math.min(MAX_SIDE, longest); ; side = Math.round(side * 0.85)) {
      const scale = side / longest;
      canvas.width = Math.max(1, Math.round(crop.w * scale));
      canvas.height = Math.max(1, Math.round(crop.h * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(picture, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
      if (opts.mono) {
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = image.data;
        for (let i = 0; i < px.length; i += 4) {
          const l = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
          px[i] = px[i + 1] = px[i + 2] = l;
        }
        ctx.putImageData(image, 0, 0);
      }
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not read this image.");
      if (blob.size <= MAX_UPLOAD_BYTES || side <= MIN_SIDE) return new File([blob], "id-card-photo.png", { type: "image/png" });
    }
  } finally {
    bitmap.close();
  }
}

const FITTED: IdCardPhotoFit = { zoom: 1, x: 0, y: 0 };
const clampShift = (v: number) => Math.max(-PHOTO_SHIFT, Math.min(PHOTO_SHIFT, Math.round(v * 10) / 10));

/** The card front with the photo HR can drag into place (and nudge with the arrow keys). */
function PhotoFrame({ view, fit, onChange }: { view: CardView; fit: IdCardPhotoFit; onChange: (fit: IdCardPhotoFit) => void }) {
  const drag = useRef<{ id: number; x: number; y: number; fit: IdCardPhotoFit; scale: number } | null>(null);
  const movable = Boolean(view.photoUrl);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!movable || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, fit, scale: CARD_W / e.currentTarget.getBoundingClientRect().width };
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    onChange({ ...d.fit, x: clampShift(d.fit.x + (e.clientX - d.x) * d.scale), y: clampShift(d.fit.y + (e.clientY - d.y) * d.scale) });
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 20 : 4;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!movable || !move) return;
    e.preventDefault();
    onChange({ ...fit, x: clampShift(fit.x + move[0]), y: clampShift(fit.y + move[1]) });
  }

  return (
    <div
      className={movable ? "cursor-grab touch-none rounded-[4%/2.6%] outline-offset-2 select-none active:cursor-grabbing" : undefined}
      tabIndex={movable ? 0 : undefined}
      aria-label={movable ? "Photo position: drag, or use the arrow keys" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKeyDown}
    >
      <IdCardFace view={{ ...view, photoFit: fit }} side="front" className="pointer-events-none" />
    </div>
  );
}

/** HR's form for a person's ID card: the text printed on it and the photo. */
export function IdCardForm({
  userId,
  defaults,
  cardPhoto,
  profilePhoto,
  photoFit,
  view,
  submitLabel,
}: {
  userId: string;
  defaults: CardDefaults;
  /** The card's own photo, if it has one. */
  cardPhoto?: string;
  /** The profile photo the card falls back to (only ours: Google pictures can't go in the PDF). */
  profilePhoto?: string;
  /** How the photo is framed on the saved card. */
  photoFit?: IdCardPhotoFit;
  /** The card as saved (or as it would print from the profile): the front the photo is framed on. */
  view: CardView;
  submitLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<string>("keep");
  const [uploaded, setUploaded] = useState<string>();
  const [fit, setFit] = useState<IdCardPhotoFit>(photoFit ?? FITTED);
  const [cutOut, setCutOut] = useState(true);
  const [mono, setMono] = useState(true);
  const [status, setStatus] = useState<string>();
  const busy = status !== undefined;

  const shown = choice === "profile" ? profilePhoto : choice === "keep" ? (cardPhoto ?? profilePhoto) : uploaded;
  const source = choice === "profile" || (choice === "keep" && !cardPhoto) ? "Profile photo" : choice === "keep" ? "Card photo" : "New photo (saved with the card)";

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.type === "image/gif") {
      toast.error("Choose a PNG or JPG image.");
      return;
    }
    setStatus("Preparing the photo…");
    try {
      const photo = await preparePhoto(file, { cutOut, mono, onStatus: setStatus });
      const result = await uploadFile(photo, { entityType: "avatar", entityId: userId, isPublic: true }, { keepPng: true });
      setUploaded(result.url);
      setChoice(result.id);
      setFit(FITTED);
    } catch (error) {
      toast.error((error as Error).message || "Upload failed");
    } finally {
      setStatus(undefined);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <ActionForm action={(input) => saveIdCard(userId, input)} successMessage={false} onSuccess={() => setChoice("keep")}>
      <FormGrid>
        <Field label="Name on the card" name="name" required hint="Printed in capitals">
          <Input id="name" name="name" defaultValue={defaults.name} maxLength={60} />
        </Field>
        <Field label="Designation" name="designation">
          <Input id="designation" name="designation" defaultValue={defaults.designation} maxLength={60} />
        </Field>
        <Field label="Email" name="email">
          <Input id="email" name="email" type="email" defaultValue={defaults.email} />
        </Field>
        <Field label="Phone / WhatsApp" name="phone">
          <Input id="phone" name="phone" inputMode="tel" defaultValue={defaults.phone} maxLength={30} />
        </Field>
        <Field label="Location" name="location" hint="e.g. Vellimadukunnu, Kozhikode">
          <Input id="location" name="location" defaultValue={defaults.location} maxLength={60} />
        </Field>
        <Field label="Blood group" name="bloodGroup">
          <Select id="bloodGroup" name="bloodGroup" defaultValue={defaults.bloodGroup}>
            <option value="">Not printed</option>
            {[...new Set([...BLOOD_GROUPS, defaults.bloodGroup].filter(Boolean))].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </Field>
      </FormGrid>

      <Field label="Photo" name="photo">
        <input type="hidden" name="photo" value={choice} />
        <input type="hidden" name="photoZoom" value={fit.zoom} />
        <input type="hidden" name="photoX" value={fit.x} />
        <input type="hidden" name="photoY" value={fit.y} />
        <div className="flex flex-wrap items-start gap-4">
          <div className="w-44 shrink-0 sm:w-48">
            <PhotoFrame view={{ ...view, photoUrl: shown }} fit={fit} onChange={setFit} />
          </div>
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-2.5">
            <span className="text-[13px] text-ink-2">{shown ? source : "No photo — the card prints without one"}</span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} icon={busy ? <Loader2 className="size-4 animate-spin" /> : <ImageUp className="size-4" />} onClick={() => inputRef.current?.click()}>
                Upload photo
              </Button>
              {profilePhoto && choice !== "profile" && (cardPhoto || choice !== "keep") && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setChoice("profile");
                    setFit(FITTED);
                  }}
                >
                  Use profile photo
                </Button>
              )}
            </div>
            {status && (
              <p className="text-[13px] text-ink-2" role="status">
                {status}
              </p>
            )}
            <Checkbox checked={cutOut} disabled={busy} onChange={(e) => setCutOut(e.target.checked)} label="Remove the background (done in this browser)" />
            <Checkbox checked={mono} disabled={busy} onChange={(e) => setMono(e.target.checked)} label="Convert to black & white (as in the design)" />
            {shown && (
              <div className="mt-1 flex flex-col gap-1.5">
                <label htmlFor="photo-size" className="flex items-center justify-between text-[13px] text-ink-2">
                  <span>Size</span>
                  <span className="tabular-nums text-muted">{Math.round(fit.zoom * 100)}%</span>
                </label>
                <input
                  id="photo-size"
                  type="range"
                  min={PHOTO_ZOOM.min * 100}
                  max={PHOTO_ZOOM.max * 100}
                  step={1}
                  value={Math.round(fit.zoom * 100)}
                  onChange={(e) => setFit({ ...fit, zoom: Number(e.target.value) / 100 })}
                  className="w-full accent-[#2848D0]"
                />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xs text-muted">Drag the photo on the card to move it.</span>
                  {(fit.zoom !== 1 || fit.x !== 0 || fit.y !== 0) && (
                    <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setFit(FITTED)}>
                      Reset
                    </Button>
                  )}
                </div>
              </div>
            )}
            <p className="text-xs text-muted">
              Upload a clear photo from the chest up. The background is cut out on this device — the first time it downloads the remover (about 28 MB).
              Card text updates in the preview after saving.
            </p>
            <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic" className="sr-only" tabIndex={-1} onChange={(e) => void onFile(e.target.files?.[0])} />
          </div>
        </div>
      </Field>

      <FormActions>
        <SubmitButton disabled={busy}>{submitLabel}</SubmitButton>
      </FormActions>
    </ActionForm>
  );
}
