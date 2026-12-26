/**
 * Anime4K via WebGPU, applied on top of the plain <video> element.
 *
 * Design constraints (all learned from this codebase, not guessed):
 *
 * 1. The player is `@videojs/react@10-beta` with an HlsVideo surface driven by
 *    MSE. We must NOT replace or wrap that element — the skin, the injected
 *    `<track>` subtitles and the parent's stable-ref tricks all depend on it.
 *    So the shader renders *over* the video: a canvas layered above it, fed by
 *    the same media element. Controls and subtitles stay on top of both.
 *
 * 2. WebGPU is optional at runtime. `navigator.gpu` is undefined unless the main
 *    process passed `enable-unsafe-webgpu`, and the adapter request can fail on
 *    blacklisted drivers or software rendering. Every failure path must fall
 *    back to plain video rather than a black screen.
 *
 * 3. There is deliberately NO automatic quality reduction. The gap between two
 *    `requestVideoFrameCallback` calls is the *source frame interval* (41.7 ms at
 *    24 fps), not GPU cost, so it must never be used to downgrade a preset. The
 *    real cost is measured with GPU timestamps and shown to the user, who decides.
 */
import type { ShaderPresetId } from "@/shared/shader-presets";

import {
  type CanvasSize,
  type ShaderCapture,
  type ShaderFrameStats,
  type ShaderPass,
  startShaderRenderLoop,
} from "./shader-render-loop";
import type { ShaderView } from "./shader-view";

export interface ShaderPipelineHandle {
  /** Stop the render loop and release GPU resources. Safe to call twice. */
  dispose: () => void;
  /** Change the before/after view without rebuilding the pipeline. */
  setView: (view: ShaderView) => void;
  resize: (size: CanvasSize) => void;
  setStrength: (strength: number) => void;
  capture: () => Promise<ShaderCapture>;
  /** Preset actually in use. Equals the requested preset — never auto-changed. */
  activePreset: () => ShaderPresetId;
  /** Adapter description, when the browser exposes it (useful for diagnosis). */
  adapterInfo: () => string | null;
}

export interface ShaderStartOptions {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  preset: ShaderPresetId;
  /** Screen pixels covered by the picture. */
  size: CanvasSize;
  /** Amount of line sharpening, for the presets that support it. */
  strength: number;
  view?: ShaderView;
  /** Aborted when a newer start replaces this one on the same canvas. */
  signal?: AbortSignal;
  /** Called about once per second while frames are being processed. */
  onStats?: (stats: ShaderFrameStats) => void;
  /** Called when the pipeline could not start, with the reason. */
  onUnsupported?: (reason: string) => void;
  /** Called on any unrecoverable GPU error so the caller can drop to plain video. */
  onError?: (error: Error) => void;
}

type ArtCnnPresetId = "artcnn" | "artcnn-sharp" | "artcnn-smart";
type Anime4kPresetId = Exclude<ShaderPresetId, "off" | ArtCnnPresetId>;
type PassBuilder = (
  device: GPUDevice,
  inputTexture: GPUTexture
) => ShaderPass | Promise<ShaderPass>;

function isArtCnnPreset(preset: ShaderPresetId): preset is ArtCnnPresetId {
  return preset === "artcnn" || preset === "artcnn-sharp" || preset === "artcnn-smart";
}

/** Loaded on demand for the same reason as `anime4k-webgpu`: the weights are large. */
async function loadArtCnn(preset: ArtCnnPresetId): Promise<PassBuilder> {
  if (preset === "artcnn-smart") return loadSmart();
  const [{ createArtCnnPass }, weights] = await Promise.all([
    import("./artcnn/artcnn-pass"),
    preset === "artcnn" ? import("./artcnn/weights-neutral") : import("./artcnn/weights-sharp"),
  ]);
  return (device, inputTexture) => createArtCnnPass(device, inputTexture, weights.default);
}

/**
 * The networks already give crisp lines, so the final sharpening only needs a
 * part of the strength the user picked.
 */
const SHARPEN_SHARE = 0.35;

/** Clean -> deblur what is in focus -> enlarge -> finish the outlines. */
async function loadSmart(): Promise<PassBuilder> {
  const [
    { createCleanSourcePass },
    { createCompactPass },
    { createFocusBlendPass },
    { createAdaptiveSharpenPass },
    deblurWeights,
    upscaleWeights,
  ] = await Promise.all([
    import("./artcnn/clean-source"),
    import("./artcnn/compact-pass"),
    import("./artcnn/focus-blend"),
    import("./artcnn/adaptive-sharpen"),
    import("./artcnn/weights-hurrdeblur"),
    import("./artcnn/weights-animejanai"),
  ]);
  return async (device, inputTexture) => {
    const clean = await createCleanSourcePass(device, inputTexture);
    const cleaned = clean.getOutputTexture();
    const deblur = await createCompactPass(device, cleaned, deblurWeights.default, 1);
    const focus = await createFocusBlendPass(device, cleaned, deblur.getOutputTexture());
    const upscale = await createCompactPass(
      device,
      focus.getOutputTexture(),
      upscaleWeights.default,
      2
    );
    const sharpen = await createAdaptiveSharpenPass(device, upscale.getOutputTexture());
    const steps = [clean, deblur, focus, upscale, sharpen];
    return {
      getOutputTexture: sharpen.getOutputTexture,
      setStrength: (strength) => {
        focus.setStrength(strength);
        sharpen.setStrength(strength * SHARPEN_SHARE);
      },
      pass: (encoder) => steps.forEach((step) => step.pass(encoder)),
    };
  };
}

/** Renditions lighter than this are not worth the GPU cost. */
const MIN_HEIGHT_FOR_SHADER = 700;

type ModuleExports = Record<string, unknown>;

let modulePromise: Promise<ModuleExports | null> | null = null;

/**
 * Load `anime4k-webgpu` lazily. It is a sizeable dependency and is useless when
 * the user never enables a shader, so it must not sit on the startup path.
 */
function loadAnime4k(): Promise<ModuleExports | null> {
  modulePromise ??= import("anime4k-webgpu")
    .then((mod) => mod as unknown as ModuleExports)
    .catch(() => null);
  return modulePromise;
}

export interface WebGpuSupport {
  ok: boolean;
  reason?: string;
  adapterDescription?: string;
}

/**
 * Check for a usable WebGPU adapter and describe it.
 *
 * `requestAdapter` returning null is the common failure on machines where WebGPU
 * was not enabled or the GPU is blocklisted, so the reason is surfaced to the UI
 * instead of a bare boolean.
 */
export async function checkWebGpuSupport(): Promise<WebGpuSupport> {
  const nav = navigator as Navigator & { gpu?: GPU };
  if (!nav.gpu) {
    return {
      ok: false,
      reason: "WebGPU not available (navigator.gpu missing)",
    };
  }
  try {
    // Prefer the discrete GPU on hybrid laptops; fall back to whatever exists.
    const adapter =
      (await nav.gpu.requestAdapter({ powerPreference: "high-performance" })) ??
      (await nav.gpu.requestAdapter());
    if (!adapter) {
      return { ok: false, reason: "No WebGPU adapter (GPU may be blocklisted)" };
    }
    const info = (adapter as GPUAdapter & { info?: GPUAdapterInfo }).info;
    const description = [info?.vendor, info?.architecture, info?.description]
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .join(" ");
    return { ok: true, adapterDescription: description || undefined };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "WebGPU adapter request failed",
    };
  }
}

export async function isWebGpuAvailable(): Promise<boolean> {
  return (await checkWebGpuSupport()).ok;
}

/**
 * Build the Anime4K pipeline for a preset.
 *
 * The preset classes already include their own chains (Mode B = restore-soft →
 * upscale → upscale, per Anime4K's advanced guide), so no manual chain assembly
 * is needed here.
 */
function buildPipeline(mod: ModuleExports, preset: Anime4kPresetId, video: HTMLVideoElement) {
  const PresetCtor = resolvePresetConstructor(mod, preset);
  if (!PresetCtor) return null;

  return (device: GPUDevice, inputTexture: GPUTexture) => {
    const presetInstance = new PresetCtor({
      device,
      inputTexture,
      nativeDimensions: { width: video.videoWidth, height: video.videoHeight },
      // Always the plain 2x: the render loop fits the result to the screen with
      // a better filter, and the shader need not be rebuilt when that changes.
      targetDimensions: { width: video.videoWidth * 2, height: video.videoHeight * 2 },
    });
    return presetInstance;
  };
}

function resolvePresetConstructor(
  mod: ModuleExports,
  preset: Anime4kPresetId
): (new (options: Record<string, unknown>) => ShaderPass) | null {
  // Names verified against anime4k-webgpu@1.0.0 (lib/pipelines/presets):
  // ModeA, ModeB, ModeC, ModeAA, ModeBB, ModeCA.
  const names: Record<Anime4kPresetId, string[]> = {
    "mode-a": ["ModeA"],
    "mode-b": ["ModeB"],
    "mode-c": ["ModeC"],
    "mode-aa": ["ModeAA"],
    "mode-bb": ["ModeBB"],
  };
  for (const name of names[preset]) {
    const value = mod[name];
    if (typeof value === "function") {
      return value as new (options: Record<string, unknown>) => ShaderPass;
    }
  }
  return null;
}

/**
 * True when applying a shader to this source is worth the GPU cost.
 *
 * Anime4K's own guidance is that it is built for native 1080p material and is
 * not a detail-recovery tool for heavily downscaled video. Running an aggressive
 * restore chain on a 480p stream produces ringing and oversharpening, not
 * fidelity, so we refuse rather than make the picture worse.
 */
export function isSourceWorthShader(video: HTMLVideoElement): boolean {
  const height = video.videoHeight;
  if (!Number.isFinite(height) || height <= 0) return false;
  return height >= MIN_HEIGHT_FOR_SHADER;
}

/**
 * Start the shader pipeline. Resolves to null when WebGPU, the package or the
 * preset is unavailable — callers then simply keep the plain video visible.
 */
export async function startShaderPipeline(
  options: ShaderStartOptions
): Promise<ShaderPipelineHandle | null> {
  const { video, canvas, onUnsupported, onError } = options;
  const preset = options.preset;

  if (preset === "off") return null;

  const support = await checkWebGpuSupport();
  if (!support.ok) {
    onUnsupported?.(support.reason ?? "WebGPU unavailable");
    return null;
  }

  if (options.signal?.aborted) return null;

  let buildPass: PassBuilder | null;
  if (isArtCnnPreset(preset)) {
    try {
      buildPass = await loadArtCnn(preset);
    } catch {
      onUnsupported?.("ArtCNN could not be loaded");
      return null;
    }
  } else {
    const mod = await loadAnime4k();
    if (!mod) {
      onUnsupported?.("anime4k-webgpu module could not be loaded");
      return null;
    }
    buildPass = buildPipeline(mod, preset, video);
    if (!buildPass) {
      onUnsupported?.(`Preset "${preset}" is not exported by anime4k-webgpu`);
      return null;
    }
  }

  const hideCanvas = () => {
    canvas.style.display = "none";
  };

  try {
    const loop = await startShaderRenderLoop({
      video,
      canvas,
      buildPass,
      size: options.size,
      strength: options.strength,
      view: options.view,
      signal: options.signal,
      onStats: options.onStats,
      onError: (error) => {
        hideCanvas();
        onError?.(error);
      },
    });
    // The canvas is only revealed once the pipeline is bound; otherwise a GPU
    // stall would show as a black screen instead of video.
    canvas.style.display = "block";

    return {
      dispose: () => {
        hideCanvas();
        loop.stop();
      },
      setView: loop.setView,
      resize: loop.resize,
      setStrength: loop.setStrength,
      capture: loop.capture,
      activePreset: () => preset,
      adapterInfo: () => support.adapterDescription ?? null,
    };
  } catch (error) {
    // The canvas and the reported status now belong to the newer start.
    if (options.signal?.aborted) return null;
    hideCanvas();
    onError?.(error instanceof Error ? error : new Error(String(error)));
    return null;
  }
}
