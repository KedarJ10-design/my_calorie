import React, { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, ImagePlus, Loader2, ShieldCheck, X } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { SAMPLE_PHOTO_SCENARIOS } from "@/lib/ai/replay-library";
import { animateGlassSheet, springTap } from "@/lib/client/apple-motion";
import { compressMealImageFile } from "@/lib/client/image-compress";
import { useDialogA11y } from "@/lib/client/use-dialog-a11y";

export function PhotoModal() {
  const { photoModalOpen, setPhotoModalOpen, logPhoto, submitting } = useDiary();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [compressedBase64, setCompressedBase64] = useState<string | null>(null);
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState<string | null>(null);

  useDialogA11y(photoModalOpen, sheetRef, () => setPhotoModalOpen(false));

  useEffect(() => {
    if (!photoModalOpen) return;
    const cleanupAnim = animateGlassSheet(backdropRef.current, sheetRef.current);

    return () => {
      cleanupAnim?.();
    };
  }, [photoModalOpen]);

  if (!photoModalOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setSelectedSampleId(null);

    if (file.size > 10 * 1024 * 1024) {
      setError("Please select an image smaller than 10 MB.");
      return;
    }

    try {
      const [compressed, thumb] = await Promise.all([
        compressMealImageFile(file, 1024, 0.82),
        compressMealImageFile(file, 320, 0.65),
      ]);
      setPreviewUrl(compressed.dataUrl);
      setThumbnailDataUrl(thumb.dataUrl.length <= 40_000 ? thumb.dataUrl : null);
      setCompressedBase64(compressed.base64);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process image.");
    }
  };

  const handleSelectSample = (sampleId: string, defaultCaption: string, el: HTMLButtonElement) => {
    springTap(el);
    setSelectedSampleId(sampleId);
    setPreviewUrl(null);
    setThumbnailDataUrl(null);
    setCompressedBase64(null);
    setCaption(defaultCaption);
    setError(null);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!compressedBase64 && !selectedSampleId) {
      setError("Choose a meal photo or pick a sample Indian plate below.");
      return;
    }

    const res = await logPhoto({
      imageBase64: compressedBase64 ?? undefined,
      thumbnailDataUrl: thumbnailDataUrl ?? undefined,
      caption: caption.trim() || undefined,
      samplePhotoId: selectedSampleId ?? undefined,
    });

    if (!res.ok) {
      setError(res.error || "Could not analyze photo.");
    } else {
      setPreviewUrl(null);
      setThumbnailDataUrl(null);
      setCompressedBase64(null);
      setSelectedSampleId(null);
      setCaption("");
    }
  };

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) setPhotoModalOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-modal-title"
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="ios-glass-sheet studio-scroll relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[28px] p-5 sm:p-6"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/25 sm:hidden" />

        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#0A84FF]/30 bg-[#0A84FF]/15 text-[#0A84FF]">
              <Camera className="h-5 w-5" />
            </span>
            <div>
              <h2 id="photo-modal-title" className="text-[18px] font-bold text-white">
                Meal Photo
              </h2>
              <p className="text-[12px] text-[#98989F]">
                EXIF stripped in memory · never saved on disk
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPhotoModalOpen(false)}
            className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#98989F] hover:text-white"
            aria-label="Close photo sheet"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleAnalyze} className="space-y-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="ios-glass-surface group relative flex w-full flex-col items-center justify-center overflow-hidden rounded-[20px] border-dashed border-white/20 p-6 text-center transition hover:border-[#0A84FF]"
          >
            {previewUrl ? (
              <div className="relative w-full overflow-hidden rounded-[14px]">
                <img src={previewUrl} alt="Selected meal" className="h-44 w-full object-cover" />
                <span className="ios-glass-pill absolute bottom-2 right-2 rounded-full px-3 py-1 text-[12px] font-semibold text-white">
                  Change Photo
                </span>
              </div>
            ) : (
              <>
                <span className="ios-glass-pill flex h-12 w-12 items-center justify-center rounded-full text-[#0A84FF]">
                  <ImagePlus className="h-6 w-6" />
                </span>
                <p className="mt-3 text-[15px] font-semibold text-white">
                  Choose or Take a Photo
                </p>
                <p className="mt-0.5 text-[12px] text-[#98989F]">
                  JPEG, PNG, or WebP up to 10 MB
                </p>
              </>
            )}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          <div>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]">
              Sample Indian Plates
            </p>
            <div className="grid grid-cols-2 gap-2">
              {SAMPLE_PHOTO_SCENARIOS.map((s) => {
                const active = selectedSampleId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={(e) => handleSelectSample(s.id, s.defaultCaption, e.currentTarget)}
                    className={`flex items-start gap-2.5 rounded-[16px] p-3 text-left transition ${
                      active
                        ? "border border-[#0A84FF] bg-[#0A84FF]/20"
                        : "ios-glass-surface hover:bg-white/10"
                    }`}
                  >
                    <span className="text-xl leading-none">{s.emoji}</span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-white">{s.title}</p>
                      <p className="line-clamp-2 text-[11px] text-[#98989F]">{s.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="photo-caption"
              className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]"
            >
              Optional Note (Ghee, Oil, Portion)
            </label>
            <input
              id="photo-caption"
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="e.g., 2 dry phulkas, homemade dal tadka, 1 tsp ghee"
              className="ios-glass-input h-11 w-full rounded-[14px] px-3.5 text-[14px] text-white placeholder:text-[#6E6E73] focus:outline-none"
            />
          </div>

          <div className="ios-glass-surface flex items-center gap-2 px-3.5 py-2.5 text-[12px] text-[#98989F]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#30D158]" />
            <span>GPS &amp; camera EXIF metadata are stripped before analysis.</span>
          </div>

          {error && (
            <p
              role="alert"
              aria-live="polite"
              className="rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/15 px-3.5 py-2.5 text-[13px] font-medium text-[#FF6961]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="ios-glass-prominent flex h-12 w-full items-center justify-center gap-2 rounded-[16px] text-[15px] font-semibold text-white disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Estimating Meal…
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" /> Estimate Calories &amp; Macros
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
