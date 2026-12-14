/**
 * Resize a picked photo to at most `max` px on its long side and encode it as a JPEG small enough
 * for the server's upload cap (services/media.ts: 600 KB), lowering the quality step by step for
 * busy photos instead of failing the upload.
 */
const LIMIT_BYTES = 560 * 1024;
const QUALITIES = [0.85, 0.78, 0.7, 0.6, 0.5, 0.4];

export async function fitImage(file: File, max = 1600): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("That file isn't an image we can read"));
      i.src = url;
    });
    let size = max;
    for (let pass = 0; pass < 3; pass++, size = Math.round(size * 0.75)) {
      const scale = Math.min(1, size / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      for (const q of QUALITIES) {
        const data = c.toDataURL("image/jpeg", q);
        // base64 is 4 characters per 3 bytes.
        if ((data.length - data.indexOf(",") - 1) * 0.75 <= LIMIT_BYTES) return data;
      }
    }
    throw new Error("That photo is too detailed to upload. Try a smaller one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
