/**
 * Render loop for the shader canvas.
 *
 * This replaces the `render()` helper of `anime4k-webgpu`, which cannot be
 * stopped, keeps its GPU device alive forever, ignores frames that arrive while
 * the video is paused (a paused seek showed the old picture) and leaves no room
 * for a before/after view or for timing. The Anime4K passes are unchanged.
 */
import { type Resampler, createResamplerFactory } from "./resampler";
import { DEFAULT_SHADER_VIEW, type ShaderView } from "./shader-view";

/** The part of an `anime4k-webgpu` pipeline that the loop needs. */
export interface ShaderPass {
  pass: (encoder: GPUCommandEncoder) => void;
  getOutputTexture: () => GPUTexture;
  /** Only for shaders with an adjustable amount of sharpening. */
  setStrength?: (strength: number) => void;
}

export interface CanvasSize {
  width: number;
  height: number;
}

/** The same frame at three points of the pipeline. */
export interface ShaderCapture {
  /** Exactly what the source delivered, at its own resolution. */
  source: ImageData;
  /** The source enlarged to the screen size without any shader. */
  before: ImageData;
  after: ImageData;
}

export interface ShaderFrameStats {
  /** Average GPU time of the shader per frame; null when it cannot be measured. */
  gpuMs: number | null;
  /** Time between two source frames, i.e. the budget `gpuMs` must stay under. */
  frameIntervalMs: number | null;
  /** Video frames that never reached the shader since the previous report. */
  skippedFrames: number;
}

export interface ShaderRenderLoop {
  setView: (view: ShaderView) => void;
  /** Follows the on-screen size without rebuilding the shader. */
  resize: (size: CanvasSize) => void;
  setStrength: (strength: number) => void;
  capture: () => Promise<ShaderCapture>;
  stop: () => void;
}

interface ShaderRenderLoopOptions {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  buildPass: (device: GPUDevice, inputTexture: GPUTexture) => ShaderPass | Promise<ShaderPass>;
  size: CanvasSize;
  strength: number;
  view?: ShaderView;
  /** Gives up on a start that is still compiling; `stop` ends a running loop. */
  signal?: AbortSignal;
  onStats?: (stats: ShaderFrameStats) => void;
  onError: (error: Error) => void;
}

const STATS_INTERVAL_MS = 1000;
/** A larger gap is a seek or a stall, not the frame rate of the source. */
const MAX_FRAME_INTERVAL_MS = 200;
const VIEW_UNIFORM_FLOATS = 8;

const PRESENT_SHADER = /* wgsl */ `
struct View {
  center: vec2f,
  zoom: f32,
  split: f32,
  comparing: f32,
  difference: f32,
}

@group(0) @binding(0) var beforeTexture: texture_2d<f32>;
@group(0) @binding(1) var afterTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> view: View;

@vertex
fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

// Without this, the last rounding to 8 bits draws bands in dark gradients.
fn dither(pixel: vec2i) -> f32 {
  let noise = fract(52.9829189 * fract(dot(vec2f(pixel), vec2f(0.06711056, 0.00583715))));
  return (noise - 0.5) / 255.0;
}

@fragment
fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
  // Both textures already have the size of the canvas, so pixels are copied one
  // to one. Zooming repeats them: it magnifies the picture as it is shown at 1x.
  let canvasSize = vec2f(textureDimensions(afterTexture));
  let screen = position.xy / canvasSize;
  let point = view.center + (screen - 0.5) / view.zoom;
  let pixel = select(vec2i(position.xy), vec2i(point * canvasSize), view.zoom > 1.0);

  let after = textureLoad(afterTexture, pixel, 0).rgb;
  var color = after + dither(pixel);
  if (view.comparing > 0.5) {
    let before = textureLoad(beforeTexture, pixel, 0).rgb;
    if (screen.x < view.split) {
      color = before;
    } else if (view.difference > 0.5) {
      color = vec3f(0.5) + (after - before) * 4.0;
    }
  }
  return vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

const COPY_SHADER = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) global: vec3u) {
  if (all(global.xy < textureDimensions(target_))) {
    textureStore(target_, global.xy, vec4f(textureLoad(source, global.xy, 0).rgb, 1.0));
  }
}
`;

/** Copies a texture back from the GPU as ordinary 8-bit pixels. */
async function readTexture(device: GPUDevice, source: GPUTexture): Promise<ImageData> {
  const { width, height } = source;
  const target = device.createTexture({
    size: [width, height],
    format: "rgba8unorm",
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
  });
  // Rows have to start at multiples of 256 bytes.
  const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const pipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module: device.createShaderModule({ code: COPY_SHADER }), entryPoint: "main" },
  });
  const bindings = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: source.createView() },
      { binding: 1, resource: target.createView() },
    ],
  });

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindings);
  pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
  pass.end();
  encoder.copyTextureToBuffer({ texture: target }, { buffer, bytesPerRow }, [width, height]);
  device.queue.submit([encoder.finish()]);

  await buffer.mapAsync(GPUMapMode.READ);
  const rows = new Uint8Array(buffer.getMappedRange());
  const image = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    const start = y * bytesPerRow;
    image.data.set(rows.subarray(start, start + width * 4), y * width * 4);
  }
  buffer.destroy();
  target.destroy();
  return image;
}

/** Measures the GPU time between the first and the last pass of a frame. */
class GpuTimer {
  private readonly querySet: GPUQuerySet;
  private readonly resolveBuffer: GPUBuffer;
  private readonly readBuffer: GPUBuffer;
  private reading = false;

  constructor(
    device: GPUDevice,
    private readonly onSample: (milliseconds: number) => void
  ) {
    this.querySet = device.createQuerySet({ type: "timestamp", count: 2 });
    this.resolveBuffer = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readBuffer = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  /** False while the previous sample is still being read back. */
  get ready() {
    return !this.reading;
  }

  get endOfFrame(): GPURenderPassTimestampWrites {
    return { querySet: this.querySet, endOfPassWriteIndex: 1 };
  }

  /**
   * Timestamps can only be written by a pass, and Anime4K opens its own passes
   * internally, so the start mark is attached to whichever pass comes first.
   */
  markFirstPass(encoder: GPUCommandEncoder) {
    const timestampWrites = { querySet: this.querySet, beginningOfPassWriteIndex: 0 };
    // Own properties shadow the native methods until the first call removes them.
    const restore = () => {
      Reflect.deleteProperty(encoder, "beginComputePass");
      Reflect.deleteProperty(encoder, "beginRenderPass");
    };
    encoder.beginComputePass = (descriptor) => {
      restore();
      return encoder.beginComputePass({ ...descriptor, timestampWrites });
    };
    encoder.beginRenderPass = (descriptor) => {
      restore();
      return encoder.beginRenderPass({ ...descriptor, timestampWrites });
    };
  }

  resolve(encoder: GPUCommandEncoder) {
    encoder.resolveQuerySet(this.querySet, 0, 2, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.readBuffer, 0, 16);
  }

  async read() {
    this.reading = true;
    try {
      await this.readBuffer.mapAsync(GPUMapMode.READ);
      const [start, end] = new BigUint64Array(this.readBuffer.getMappedRange());
      this.readBuffer.unmap();
      if (end > start) this.onSample(Number(end - start) / 1e6);
      this.reading = false;
    } catch {
      // The device is gone. Leaving `reading` set stops further samples.
    }
  }
}

export async function startShaderRenderLoop(
  options: ShaderRenderLoopOptions
): Promise<ShaderRenderLoop> {
  const { video, canvas, buildPass, signal, onStats, onError } = options;

  const adapter =
    (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })) ??
    (await navigator.gpu.requestAdapter());
  if (!adapter) throw new Error("No WebGPU adapter");

  const canMeasure = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({
    requiredFeatures: canMeasure ? ["timestamp-query"] : [],
    // ArtCNN packs its channels side by side in textures far wider than the video.
    requiredLimits: { maxTextureDimension2D: adapter.limits.maxTextureDimension2D },
  });

  let stopped = false;
  let frameRequest = 0;
  let statsTimer = 0;
  let started = false;
  let startupError: Error | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    video.cancelVideoFrameCallback(frameRequest);
    window.clearInterval(statsTimer);
    // Releases every texture and buffer of the pipeline with it.
    device.destroy();
  };

  const fail = (error: Error) => {
    if (stopped) return;
    stop();
    // Until the caller has the loop, the failure is reported by throwing.
    if (started) onError(error);
    else startupError = error;
  };

  void device.lost.then((info) => fail(new Error(info.message || "GPU device lost")));
  device.addEventListener("uncapturederror", (event) => fail(new Error(event.error.message)));

  try {
    signal?.throwIfAborted();
    signal?.addEventListener("abort", stop, { once: true });

    const context = canvas.getContext("webgpu");
    if (!context) throw new Error("WebGPU canvas context unavailable");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: "opaque" });

    const sourceSize = { width: video.videoWidth, height: video.videoHeight };
    const inputTexture = device.createTexture({
      size: sourceSize,
      format: "rgba16float",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.RENDER_ATTACHMENT,
    });
    const shaderPass = await buildPass(device, inputTexture);

    const presentModule = device.createShaderModule({ code: PRESENT_SHADER });
    const presentPipeline = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: presentModule, entryPoint: "vertexMain" },
      fragment: { module: presentModule, entryPoint: "fragmentMain", targets: [{ format }] },
    });
    const viewBuffer = device.createBuffer({
      size: VIEW_UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const [enlargeSource, shrinkResult] = await Promise.all([
      createResamplerFactory(device, "linear"),
      createResamplerFactory(device, "sharp"),
    ]);

    let before: Resampler;
    let after: Resampler;
    let presentBindings: GPUBindGroup;
    const setSize = (size: CanvasSize) => {
      canvas.width = size.width;
      canvas.height = size.height;
      before = enlargeSource(inputTexture, size);
      after = shrinkResult(shaderPass.getOutputTexture(), size);
      presentBindings = device.createBindGroup({
        layout: presentPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: before.output.createView() },
          { binding: 1, resource: after.output.createView() },
          { binding: 2, resource: { buffer: viewBuffer } },
        ],
      });
    };
    setSize(options.size);
    shaderPass.setStrength?.(options.strength);

    let currentView = options.view ?? DEFAULT_SHADER_VIEW;
    const writeView = (view: ShaderView) => {
      const values = new Float32Array(VIEW_UNIFORM_FLOATS);
      values.set([
        view.centerX,
        view.centerY,
        view.zoom,
        view.split,
        view.comparing ? 1 : 0,
        view.difference ? 1 : 0,
      ]);
      device.queue.writeBuffer(viewBuffer, 0, values);
    };

    const present = (
      encoder: GPUCommandEncoder,
      timestampWrites?: GPURenderPassTimestampWrites
    ) => {
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          { view: context.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store" },
        ],
        timestampWrites,
      });
      pass.setPipeline(presentPipeline);
      pass.setBindGroup(0, presentBindings);
      pass.draw(3);
      pass.end();
    };

    let gpuSamples: number[] = [];
    let frameIntervalMs: number | null = null;
    let skippedFrames = 0;
    let previousFrame: VideoFrameCallbackMetadata | null = null;
    const timer = canMeasure ? new GpuTimer(device, (ms) => gpuSamples.push(ms)) : null;

    /** Redraws the current frame; the shader itself runs only when asked to. */
    const draw = (runShader: boolean) => {
      const encoder = device.createCommandEncoder();
      const activeTimer = runShader && timer?.ready ? timer : null;
      activeTimer?.markFirstPass(encoder);
      if (runShader) shaderPass.pass(encoder);
      after.run(encoder);
      if (currentView.comparing) before.run(encoder);
      present(encoder, activeTimer?.endOfFrame);
      activeTimer?.resolve(encoder);
      device.queue.submit([encoder.finish()]);
      void activeTimer?.read();
    };

    const processFrame = () => {
      device.queue.copyExternalImageToTexture(
        { source: video },
        { texture: inputTexture },
        sourceSize
      );
      draw(true);
    };

    const countFrame = (metadata: VideoFrameCallbackMetadata) => {
      if (previousFrame) {
        const frames = metadata.presentedFrames - previousFrame.presentedFrames;
        const elapsedMs = (metadata.mediaTime - previousFrame.mediaTime) * 1000;
        if (frames > 0 && elapsedMs > 0 && elapsedMs < MAX_FRAME_INTERVAL_MS) {
          frameIntervalMs = elapsedMs / frames;
          skippedFrames += frames - 1;
        }
      }
      previousFrame = metadata;
    };

    const onVideoFrame: VideoFrameRequestCallback = (_now, metadata) => {
      if (stopped) return;
      try {
        countFrame(metadata);
        processFrame();
        frameRequest = video.requestVideoFrameCallback(onVideoFrame);
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    };

    writeView(currentView);
    // A paused video delivers no frame callback, so draw what is already there.
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) processFrame();
    frameRequest = video.requestVideoFrameCallback(onVideoFrame);

    if (onStats) {
      statsTimer = window.setInterval(() => {
        if (gpuSamples.length === 0 && skippedFrames === 0) return;
        const total = gpuSamples.reduce((sum, ms) => sum + ms, 0);
        onStats({
          gpuMs: gpuSamples.length > 0 ? total / gpuSamples.length : null,
          frameIntervalMs,
          skippedFrames,
        });
        gpuSamples = [];
        skippedFrames = 0;
      }, STATS_INTERVAL_MS);
    }

    if (startupError) throw startupError;
    signal?.throwIfAborted();
    started = true;
    return {
      setView: (view) => {
        if (stopped) return;
        currentView = view;
        writeView(view);
        draw(false);
      },
      resize: (size) => {
        if (stopped || (size.width === canvas.width && size.height === canvas.height)) return;
        const replaced = [before, after];
        setSize(size);
        // Setting the size clears the canvas, so draw again before it is shown.
        draw(false);
        replaced.forEach((resampler) => resampler.destroy());
      },
      setStrength: (strength) => {
        if (stopped || !shaderPass.setStrength) return;
        shaderPass.setStrength(strength);
        draw(true);
      },
      capture: async () => {
        const encoder = device.createCommandEncoder();
        before.run(encoder);
        device.queue.submit([encoder.finish()]);
        // All three copies are queued before the next video frame can arrive.
        const [source, beforeImage, afterImage] = await Promise.all([
          readTexture(device, inputTexture),
          readTexture(device, before.output),
          readTexture(device, after.output),
        ]);
        return { source, before: beforeImage, after: afterImage };
      },
      stop,
    };
  } catch (error) {
    stop();
    // Destroying the device makes pending calls fail too; the first error is the
    // one that explains what went wrong.
    throw startupError ?? error;
  }
}
