/**
 * What the shader canvas shows: the finished picture, or a before/after view.
 *
 * Coordinates are fractions of the canvas (0..1), so the view survives a resize
 * or a pipeline rebuild without being recomputed.
 */
export interface ShaderView {
  comparing: boolean;
  /** Divider position: untouched source on its left, shader output on its right. */
  split: number;
  zoom: number;
  /** Point of the picture shown at the middle of the canvas. */
  centerX: number;
  centerY: number;
  /** Replaces the right side with an amplified map of what the shader changed. */
  difference: boolean;
}

export const SHADER_ZOOM_LEVELS = [1, 2, 4, 8] as const;

export const DEFAULT_SHADER_VIEW: ShaderView = {
  comparing: false,
  split: 0.5,
  zoom: 1,
  centerX: 0.5,
  centerY: 0.5,
  difference: false,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keep the divider on the picture and the zoomed window inside its edges. */
export function normalizeShaderView(view: ShaderView): ShaderView {
  const zoom = Math.max(1, view.zoom);
  const margin = 0.5 / zoom;
  return {
    ...view,
    zoom,
    split: clamp(view.split, 0, 1),
    centerX: clamp(view.centerX, margin, 1 - margin),
    centerY: clamp(view.centerY, margin, 1 - margin),
  };
}

/** Next zoom step, keeping the picture point under the cursor where it is. */
export function zoomShaderViewAt(
  view: ShaderView,
  direction: 1 | -1,
  cursorX: number,
  cursorY: number
): ShaderView {
  const levels: readonly number[] = SHADER_ZOOM_LEVELS;
  const index = levels.indexOf(view.zoom);
  const zoom = levels[clamp(index + direction, 0, levels.length - 1)];
  if (zoom === view.zoom) return view;
  const shift = 1 / view.zoom - 1 / zoom;
  return normalizeShaderView({
    ...view,
    zoom,
    centerX: view.centerX + (cursorX - 0.5) * shift,
    centerY: view.centerY + (cursorY - 0.5) * shift,
  });
}
