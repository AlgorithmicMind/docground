import sharp from "sharp";

export interface TestImage {
  mimeType: string;
  base64: string;
  width: number;
  height: number;
  buffer: Buffer;
}

export async function createBlankImage(
  width: number,
  height: number,
  mimeType: "image/png" | "image/jpeg" = "image/png"
): Promise<TestImage> {
  const pipeline = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: "white",
    },
  });
  const buf = mimeType === "image/jpeg" ? await pipeline.jpeg().toBuffer() : await pipeline.png().toBuffer();
  return {
    mimeType,
    base64: buf.toString("base64"),
    width,
    height,
    buffer: buf,
  };
}
