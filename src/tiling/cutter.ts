import sharp from "sharp";
import type { PageImage } from "../providers/types.js";
import type { Tile } from "./tiler.js";

function base64ToBuffer(base64: string): Buffer {
  return Buffer.from(base64, "base64");
}

function bufferToBase64(buf: Buffer): string {
  return buf.toString("base64");
}

export async function getImageMetadata(
  image: Pick<PageImage, "base64" | "mimeType">
): Promise<{ width: number; height: number; format: string }> {
  const meta = await sharp(base64ToBuffer(image.base64)).metadata();
  if (!meta.width || !meta.height) {
    throw new Error("Could not read image metadata");
  }
  return {
    width: meta.width,
    height: meta.height,
    format: meta.format ?? image.mimeType.replace("image/", ""),
  };
}

/**
 * Crop a `Tile` out of a full-page `PageImage`.
 *
 * The output keeps the same MIME type when possible, falling back to PNG.
 */
export async function cropTile(image: PageImage, tile: Tile): Promise<PageImage> {
  const pageW = image.width;
  const pageH = image.height;

  const left = Math.round(tile.bbox[1] * pageW);
  const top = Math.round(tile.bbox[0] * pageH);
  const width = Math.min(pageW - left, Math.round((tile.bbox[3] - tile.bbox[1]) * pageW));
  const height = Math.min(pageH - top, Math.round((tile.bbox[2] - tile.bbox[0]) * pageH));

  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid tile dimensions: ${width}x${height}`);
  }

  const format = image.mimeType === "image/jpeg" ? "jpeg" : "png";

  const buf = await sharp(base64ToBuffer(image.base64))
    .extract({ left, top, width, height })
    .toFormat(format as "png" | "jpeg")
    .toBuffer();

  return {
    mimeType: format === "jpeg" ? "image/jpeg" : "image/png",
    base64: bufferToBase64(buf),
    width,
    height,
  };
}
