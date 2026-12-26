/**
 * Resizes a picture to the exact number of pixels it covers on screen.
 *
 * The shaders always produce twice the source size, and the screen usually needs
 * less than that. A plain bilinear read looks at 2x2 pixels only, so going from
 * 3840 to 2560 (or to a small window) skips part of the picture and leaves
 * jagged lines. Here the filter widens with the reduction, so every pixel counts.
 */
export type ResampleFilter =
  /** Same result as the browser when enlarging. Used for the untouched picture. */
  | "linear"
  /** Catmull-Rom: keeps lines crisp. */
  | "sharp";

export interface Resampler {
  output: GPUTexture;
  run: (encoder: GPUCommandEncoder) => void;
  destroy: () => void;
}

const FORMAT: GPUTextureFormat = "rgba16float";
const WORKGROUP = 8;

const KERNELS: Record<ResampleFilter, { radius: number; code: string }> = {
  linear: { radius: 1, code: "return max(0.0, 1.0 - x);" },
  sharp: {
    radius: 2,
    code: `
  if (x < 1.0) { return (1.5 * x - 2.5) * x * x + 1.0; }
  if (x < 2.0) { return ((-0.5 * x + 2.5) * x - 4.0) * x + 2.0; }
  return 0.0;`,
  },
};

const createShader = (filter: ResampleFilter, axis: "x" | "y") => /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;

fn kernel(distance: f32) -> f32 {
  let x = abs(distance);
  ${KERNELS[filter].code}
}

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let targetSize = textureDimensions(target_);
  if (any(global.xy >= targetSize)) {
    return;
  }
  let sourceLength = i32(textureDimensions(source).${axis});
  let ratio = f32(sourceLength) / f32(targetSize.${axis});
  let stretch = max(ratio, 1.0);
  let center = (f32(global.${axis}) + 0.5) * ratio - 0.5;
  let reach = ${KERNELS[filter].radius}.0 * stretch;

  var sum = vec3f(0.0);
  var total = 0.0;
  for (var i = i32(ceil(center - reach)); i <= i32(floor(center + reach)); i++) {
    let weight = kernel((f32(i) - center) / stretch);
    var position = vec2i(global.xy);
    position.${axis} = clamp(i, 0, sourceLength - 1);
    sum += weight * textureLoad(source, position, 0).rgb;
    total += weight;
  }
  let color = clamp(sum / total, vec3f(0.0), vec3f(1.0));
  textureStore(target_, global.xy, vec4f(color, 1.0));
}
`;

export type ResamplerFactory = (
  source: GPUTexture,
  size: { width: number; height: number }
) => Resampler;

/** Compiles the filter once; the factory is then cheap enough to call on a resize. */
export async function createResamplerFactory(
  device: GPUDevice,
  filter: ResampleFilter
): Promise<ResamplerFactory> {
  const compile = (axis: "x" | "y") =>
    device.createComputePipelineAsync({
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code: createShader(filter, axis) }),
        entryPoint: "main",
      },
    });
  const [horizontal, vertical] = await Promise.all([compile("x"), compile("y")]);

  return (source, size) => {
    const createTarget = (width: number, height: number) =>
      device.createTexture({
        size: [width, height],
        format: FORMAT,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      });
    const middle = createTarget(size.width, source.height);
    const output = createTarget(size.width, size.height);

    const createStep = (pipeline: GPUComputePipeline, from: GPUTexture, to: GPUTexture) => ({
      pipeline,
      bindings: device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: from.createView() },
          { binding: 1, resource: to.createView() },
        ],
      }),
      columns: Math.ceil(to.width / WORKGROUP),
      rows: Math.ceil(to.height / WORKGROUP),
    });
    const steps = [createStep(horizontal, source, middle), createStep(vertical, middle, output)];

    return {
      output,
      run: (encoder) => {
        for (const step of steps) {
          const pass = encoder.beginComputePass();
          pass.setPipeline(step.pipeline);
          pass.setBindGroup(0, step.bindings);
          pass.dispatchWorkgroups(step.columns, step.rows);
          pass.end();
        }
      },
      destroy: () => {
        middle.destroy();
        output.destroy();
      },
    };
  };
}
