/** On-screen area of the picture, relative to its container. */
export interface VideoBox {
  /** Position and size in CSS pixels, aligned to whole screen pixels. */
  css: { left: number; top: number; width: number; height: number };
  /** The same size in screen pixels: what the canvas has to render. */
  pixels: { width: number; height: number };
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where `object-fit: contain` puts the picture inside the <video> element.
 *
 * The edges are rounded to physical pixels. With display scaling (125%, 150%)
 * CSS positions rarely fall on them, and a canvas that is off by a fraction of a
 * pixel gets resampled by the browser, which blurs everything the shader did.
 *
 * Returns null while the layout or the video has no size yet.
 */
export function resolveVideoBox(
  source: { width: number; height: number },
  videoRect: Rect,
  containerRect: Rect,
  pixelRatio: number
): VideoBox | null {
  if (source.width <= 0 || source.height <= 0) return null;
  if (videoRect.width < 1 || videoRect.height < 1) return null;

  const scale = Math.min(videoRect.width / source.width, videoRect.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  const left = videoRect.left + (videoRect.width - width) / 2;
  const top = videoRect.top + (videoRect.height - height) / 2;

  const snap = (value: number) => Math.round(value * pixelRatio);
  const pixelLeft = snap(left);
  const pixelTop = snap(top);
  const pixels = {
    width: Math.max(1, snap(left + width) - pixelLeft),
    height: Math.max(1, snap(top + height) - pixelTop),
  };
  return {
    css: {
      left: pixelLeft / pixelRatio - containerRect.left,
      top: pixelTop / pixelRatio - containerRect.top,
      width: pixels.width / pixelRatio,
      height: pixels.height / pixelRatio,
    },
    pixels,
  };
}
