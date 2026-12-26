/**
 * Keeps the work of the deblurring network only where the drawing is in focus.
 *
 * The network cannot know that a background was painted soft on purpose. As in
 * adaptive-sharpen.ts, focus is judged from the steepest step around a pixel
 * relative to the total change in brightness: high on a line, low on a blur.
 */
import type { ShaderPass } from "../shader-render-loop";

const FORMAT: GPUTextureFormat = "rgba16float";
const WORKGROUP = 8;

const SHADER = /* wgsl */ `
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
const REACH = 3;
/** Share of a bold line's own brightness that has to survive. */
const KEPT_COLOUR = 0.8;

@group(0) @binding(0) var original: texture_2d<f32>;
@group(0) @binding(1) var restored: texture_2d<f32>;
@group(0) @binding(2) var target_: texture_storage_2d<${FORMAT}, write>;
@group(0) @binding(3) var<uniform> strength: vec4f;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(original));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  var darkest = 1.0;
  var brightest = 0.0;
  var steepest = 0.0;
  var above: array<f32, 7>;
  for (var row = -REACH; row <= REACH; row++) {
    var before = 0.0;
    for (var column = -REACH; column <= REACH; column++) {
      let position = clamp(pixel + vec2i(column, row), vec2i(0), size - 1);
      let y = dot(textureLoad(original, position, 0).rgb, LUMA);
      let dx = select(y - before, 0.0, column == -REACH);
      let dy = select(y - above[column + REACH], 0.0, row == -REACH);
      steepest = max(steepest, length(vec2f(dx, dy)));
      darkest = min(darkest, y);
      brightest = max(brightest, y);
      before = y;
      above[column + REACH] = y;
    }
  }
  let contrast = max(brightest - darkest, 1e-4);
  let focus = smoothstep(0.24, 0.38, steepest / contrast) *
    smoothstep(0.018, 0.050, contrast / (0.25 + brightest));
  let from_ = textureLoad(original, pixel, 0).rgb;
  let to = textureLoad(restored, pixel, 0).rgb;

  // The network drives every dark line towards black. A soft line needs that, a
  // line that is already bold would lose the colour it was drawn with, so it may
  // only become a little darker than the darkest point of the original.
  let bold = smoothstep(0.45, 0.75, contrast / max(brightest, 1e-3));
  let lowest = darkest * KEPT_COLOUR * bold;
  let fromY = dot(from_, LUMA);
  let toY = dot(to, LUMA);
  let allowed = select(1.0, clamp((fromY - lowest) / max(fromY - toY, 1e-4), 0.0, 1.0), toY < lowest);
  let amount = focus * min(strength.x * 0.5, 1.0) * allowed;
  textureStore(target_, pixel, vec4f(mix(from_, to, amount), 1.0));
}
`;

export interface FocusBlendPass extends ShaderPass {
  setStrength: (strength: number) => void;
}

export async function createFocusBlendPass(
  device: GPUDevice,
  original: GPUTexture,
  restored: GPUTexture
): Promise<FocusBlendPass> {
  const { width, height } = original;
  const output = device.createTexture({
    size: [width, height],
    format: FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
  });
  const strengthBuffer = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: "main" },
  });
  const bindings = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: original.createView() },
      { binding: 1, resource: restored.createView() },
      { binding: 2, resource: output.createView() },
      { binding: 3, resource: { buffer: strengthBuffer } },
    ],
  });

  return {
    setStrength: (strength) =>
      device.queue.writeBuffer(strengthBuffer, 0, new Float32Array([strength, 0, 0, 0])),
    pass: (encoder) => {
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindings);
      pass.dispatchWorkgroups(Math.ceil(width / WORKGROUP), Math.ceil(height / WORKGROUP));
      pass.end();
    },
    getOutputTexture: () => output,
  };
}
