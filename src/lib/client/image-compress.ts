/**
 * Client-side Canvas image downscaler (max 1024x1024, JPEG quality 0.82).
 * Drawing to Canvas also strips client-side EXIF/GPS metadata prior to upload,
 * providing defense-in-depth alongside server-side magic-byte & EXIF stripping.
 */
export async function compressMealImageFile(
  file: File,
  maxDim = 1024,
  quality = 0.82
): Promise<{ dataUrl: string; base64: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Selected file is not a valid image."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        const base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
        resolve({ dataUrl, base64, width, height });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
