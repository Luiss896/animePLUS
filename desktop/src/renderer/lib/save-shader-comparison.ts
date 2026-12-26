import type { ShaderPipelineHandle } from "./anime4k-webgpu-renderer";

async function encodePng(image: ImageData): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  context.putImageData(image, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await blob.arrayBuffer());
}

/** Writes the current frame to disk and returns the folder. */
export async function saveShaderComparison(
  handle: ShaderPipelineHandle,
  frame: { title: string; second: number; strength: number }
): Promise<string> {
  const capture = await handle.capture();
  const [source, before, after] = await Promise.all([
    encodePng(capture.source),
    encodePng(capture.before),
    encodePng(capture.after),
  ]);
  return window.app.saveShaderCapture({
    title: frame.title,
    source,
    before,
    after,
    details: {
      title: frame.title,
      second: Number(frame.second.toFixed(2)),
      preset: handle.activePreset(),
      strength: frame.strength,
      output: `${capture.after.width}x${capture.after.height}`,
    },
  });
}
