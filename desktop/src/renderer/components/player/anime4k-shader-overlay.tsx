import React, { useEffect, useRef } from "react";
import ReactDOM from "react-dom";

import {
  type ShaderPipelineHandle,
  checkWebGpuSupport,
  isSourceWorthShader,
  startShaderPipeline,
} from "@/renderer/lib/anime4k-webgpu-renderer";
import type { ShaderFrameStats } from "@/renderer/lib/shader-render-loop";
import type { ShaderView } from "@/renderer/lib/shader-view";
import type { ShaderPresetId } from "@/shared/shader-presets";
import { type VideoBox, resolveVideoBox } from "@/shared/video-box";

import { ShaderCompareLayer } from "./shader-compare-layer";

interface Anime4kShaderOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement>;
  /** Bumped whenever a new stream is attached, so the pipeline is rebuilt. */
  streamRevision: number;
  preset: ShaderPresetId;
  /** Amount of line sharpening, for the presets that support it. */
  strength: number;
  /** Receives the running pipeline, or null while there is none. */
  handleRef: React.MutableRefObject<ShaderPipelineHandle | null>;
  /** Before/after view; ignored while no shader is running. */
  view: ShaderView;
  onViewChange: (view: ShaderView) => void;
  /** Fired about once per second while the shader processes frames. */
  onStats?: (stats: ShaderFrameStats) => void;
  /** Fired when the pipeline starts or fails, so the shell can show the state. */
  onStatusChange?: (status: Anime4kShaderStatus) => void;
}

export type Anime4kShaderStatus =
  | { kind: "idle" }
  | { kind: "preparing"; preset: ShaderPresetId }
  | { kind: "active"; preset: ShaderPresetId; adapter: string | null; output: string }
  | { kind: "unsupported"; reason: string };

function applyBox(element: HTMLElement | null, { css }: VideoBox) {
  if (!element) return;
  element.style.left = `${css.left}px`;
  element.style.top = `${css.top}px`;
  element.style.width = `${css.width}px`;
  element.style.height = `${css.height}px`;
}

/**
 * Find the element videojs binds its container listeners to.
 *
 * This is the portal target for the canvas: it must be an ancestor of the media
 * element so that pointer events over the picture reach the player, and it stays
 * inside the fullscreen element when fullscreen is entered.
 */
function findPlayerContainer(from: HTMLElement | null): HTMLElement | null {
  if (!from) return null;

  const skin =
    from.closest(".oa-videojs-player") ??
    from.closest(".media-default-skin") ??
    from.closest("[data-media-player]");
  if (skin instanceof HTMLElement) return skin;

  // Fall back to the nearest ancestor that actually holds the media element.
  let node: HTMLElement | null = from;
  while (node) {
    if (node.querySelector("video")) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * Renders an Anime4K WebGPU pass over the existing <video>.
 *
 * The video element itself is never replaced: this canvas is absolutely
 * positioned on top of it and below the player controls, so the @videojs skin,
 * its controls and the injected subtitle <track>s keep working untouched.
 * When WebGPU is unavailable, the canvas stays hidden and the plain video — which
 * is already decoding underneath — remains visible.
 */
export function Anime4kShaderOverlay({
  videoRef,
  streamRevision,
  preset,
  strength,
  handleRef,
  view,
  onViewChange,
  onStats,
  onStatusChange,
}: Anime4kShaderOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef(onStatusChange);
  statusRef.current = onStatusChange;
  const statsRef = useRef(onStats);
  statsRef.current = onStats;
  const viewRef = useRef(view);
  viewRef.current = view;
  const strengthRef = useRef(strength);
  strengthRef.current = strength;
  const compareBoxRef = useRef<HTMLDivElement | null>(null);
  const [isRunning, setIsRunning] = React.useState(false);

  // The canvas is portalled into the player's own container rather than mounted
  // where this component sits in the tree.
  //
  // Two reasons, both real:
  //  1. @videojs shows its controls from `listen(container, "pointermove")` on
  //     the player root. A canvas outside that root is a dead zone: moving the
  //     mouse over the picture produced no event on the container, so with a
  //     shader active the controls never reappeared.
  //  2. Entering fullscreen promotes the player root; anything outside it stops
  //     being rendered, which made the shader vanish in fullscreen.
  //
  // A portal keeps React's bookkeeping honest while letting the DOM node live
  // inside the player, which moving the node around by hand would not.
  const [portalTarget, setPortalTarget] = React.useState<HTMLElement | null>(null);

  useEffect(() => {
    handleRef.current?.setView(view);
  }, [handleRef, view]);

  useEffect(() => {
    handleRef.current?.setStrength(strength);
  }, [handleRef, strength]);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!video || !canvas || !container) return;

    canvas.style.display = "none";
    if (preset === "off") {
      setIsRunning(false);
      statusRef.current?.({ kind: "idle" });
      return;
    }

    const startup = new AbortController();

    /** Puts the canvas exactly over the picture and returns where that is. */
    const place = (): VideoBox | null => {
      const box = resolveVideoBox(
        { width: video.videoWidth, height: video.videoHeight },
        video.getBoundingClientRect(),
        container.getBoundingClientRect(),
        window.devicePixelRatio || 1
      );
      if (!box) return null;
      applyBox(canvas, box);
      applyBox(compareBoxRef.current, box);
      return box;
    };

    const reportActive = (handle: ShaderPipelineHandle, box: VideoBox) => {
      statusRef.current?.({
        kind: "active",
        preset: handle.activePreset(),
        adapter: handle.adapterInfo(),
        output: `${box.pixels.width}x${box.pixels.height}`,
      });
    };

    const fail = (reason: string) => {
      setIsRunning(false);
      statusRef.current?.({ kind: "unsupported", reason });
    };

    // The preview, a resized window and fullscreen all show the picture at a
    // different size. The canvas follows it, so the result always has one pixel
    // per screen pixel and the browser never scales it a second time.
    const followLayout = () => {
      const box = place();
      const handle = handleRef.current;
      if (!box || !handle) return;
      handle.resize(box.pixels);
      reportActive(handle, box);
    };

    const boot = async () => {
      if (!isSourceWorthShader(video)) {
        fail(`source is ${video.videoHeight || "?"}p, below the 700p these shaders need`);
        return;
      }
      const support = await checkWebGpuSupport();
      if (startup.signal.aborted) return;
      if (!support.ok) {
        fail(support.reason ?? "WebGPU unavailable");
        return;
      }
      const box = place();
      if (!box) {
        fail("the player has no size yet");
        return;
      }

      // The first start compiles the shader, which can take seconds; the plain
      // video keeps playing meanwhile.
      statusRef.current?.({ kind: "preparing", preset });
      const handle = await startShaderPipeline({
        video,
        canvas,
        preset,
        size: box.pixels,
        strength: strengthRef.current,
        view: viewRef.current,
        signal: startup.signal,
        onStats: (stats) => statsRef.current?.(stats),
        onUnsupported: fail,
        onError: (error) => fail(error.message),
      });
      if (startup.signal.aborted || !handle) return;

      handleRef.current = handle;
      // These may have changed while the pipeline was being built.
      handle.setView(viewRef.current);
      handle.setStrength(strengthRef.current);
      setIsRunning(true);
      followLayout();
    };

    const layoutObserver = new ResizeObserver(followLayout);
    layoutObserver.observe(container);
    layoutObserver.observe(video);
    // Moving the window to a screen with another scaling changes no CSS size.
    window.addEventListener("resize", followLayout);

    // videoHeight is 0 until the metadata arrives.
    const onMetadata = () => {
      void boot();
    };
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) onMetadata();
    else video.addEventListener("loadedmetadata", onMetadata, { once: true });

    return () => {
      startup.abort();
      video.removeEventListener("loadedmetadata", onMetadata);
      window.removeEventListener("resize", followLayout);
      layoutObserver.disconnect();
      handleRef.current?.dispose();
      handleRef.current = null;
    };
  }, [preset, streamRevision, videoRef, handleRef, portalTarget]);

  useEffect(() => {
    // Resolve from the <video> element, never from the canvas: once portalled,
    // the canvas's parent IS the player container, so deriving the target from it
    // would be circular.
    const resolve = () => {
      const video = videoRef.current;
      if (!video) return null;
      const owner = video.closest(".oa-videojs-player, .media-default-skin") as HTMLElement | null;
      return owner ?? findPlayerContainer(video.parentElement);
    };

    const sync = () => {
      const target = resolve();
      setPortalTarget((current) => (current === target ? current : target));
    };

    sync();
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);

    // The media surface mounts asynchronously, so the root may not exist on the
    // first attempt. A short-lived watcher covers that without polling forever.
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      sync();
      if (resolve() || attempts > 25) window.clearInterval(timer);
    }, 200);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, [videoRef, streamRevision, preset]);

  const elements = (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="oa-shader-canvas pointer-events-none absolute"
        style={{ display: "none", left: 0, top: 0 }}
      />
      {/* Always mounted, so it follows the canvas geometry from the first frame. */}
      <div ref={compareBoxRef} className="oa-shader-compare pointer-events-none absolute">
        {isRunning && view.comparing ? (
          <ShaderCompareLayer view={view} onViewChange={onViewChange} />
        ) : null}
      </div>
    </>
  );

  return portalTarget ? ReactDOM.createPortal(elements, portalTarget) : elements;
}
