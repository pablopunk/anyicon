/** Images people attach to a message: shrunk in the browser, sent as base64 the way the model reads them. */
export type Attachment = { data: string; mimeType: string };

export const MAX_IMAGES = 4;
/** Longest side the model gets; bigger only costs upload time and tokens. */
const MAX_SIDE = 1568;

export const dataUrl = (image: Attachment) => `data:${image.mimeType};base64,${image.data}`;

/** The image files among dropped, pasted or picked files. */
export const imageFiles = (files: Iterable<File> | ArrayLike<File> | null | undefined): File[] =>
  Array.from(files ?? []).filter((file) => file.type.startsWith("image/"));

/**
 * Any image the browser can open (SVG included), redrawn at most MAX_SIDE across: PNG where it may be transparent,
 * JPEG for photos.
 */
export async function readImage(file: File): Promise<Attachment> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error(`Couldn't read ${file.name || "that image"}.`);
    });
    const width = image.naturalWidth || 512;
    const height = image.naturalHeight || 512;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const mimeType = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    const encoded = canvas.toDataURL(mimeType, 0.9);
    return { mimeType, data: encoded.slice(encoded.indexOf(",") + 1) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
