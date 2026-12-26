/**
 * ArtCNN C4F32 as WebGPU compute passes: a 2x upscaler trained on anime.
 *
 * The network only sees brightness, like the original mpv shader. Colour is
 * enlarged with a plain bilinear filter and the brightness is then corrected to
 * what the network produced, so hues can never drift.
 *
 * Graph: conv -> 4 x (conv + ReLU) -> conv -> + first conv -> conv -> 2x2 shuffle.
 */
import type { ShaderPass } from "../shader-render-loop";

/** The 32 channels live in one texture, as 4x2 texels of 4 channels per pixel. */
const TILE = { x: 4, y: 2 };
const GROUPS = TILE.x * TILE.y;
const KERNEL_SIZE = 9;
const WORKGROUP = 8;
const FEATURE_FORMAT: GPUTextureFormat = "rgba16float";
/**
 * The network was trained with zeros outside the picture. Feature textures get
 * one extra pixel per side that is never written, and WebGPU clears textures to
 * zero, so the shaders can read past the edge without checking for it.
 */
const BORDER = 1;

interface Layer {
  inputGroups: number;
  outputGroups: number;
  relu: boolean;
}

const HIDDEN: Layer = { inputGroups: GROUPS, outputGroups: GROUPS, relu: true };
const LAYERS: Layer[] = [
  { inputGroups: 1, outputGroups: GROUPS, relu: false },
  HIDDEN,
  HIDDEN,
  HIDDEN,
  HIDDEN,
  { ...HIDDEN, relu: false },
  { inputGroups: GROUPS, outputGroups: 1, relu: false },
];

const matrixCount = (layer: Layer) => layer.outputGroups * KERNEL_SIZE * layer.inputGroups;
const floatCount = (layer: Layer) => matrixCount(layer) * 16 + layer.outputGroups * 4;
const indices = (count: number) => Array.from({ length: count }, (_, index) => index);

const LUMA = "const LUMA = vec3f(0.2126, 0.7152, 0.0722);";

/**
 * One 3x3 convolution, fully unrolled with its weights as constants.
 *
 * Measured on an RTX 5070 under Electron 31: this form takes 3.0 ms per layer
 * and compiles in 3 s. Weights in a uniform buffer with a loop over the outputs
 * and shared workgroup memory took 5.8 ms and 28 s.
 */
function convolutionShader(layer: Layer, index: number, weights: Float32Array): string {
  const isFirst = index === 0;
  const isLast = index === LAYERS.length - 1;
  const { inputGroups, outputGroups } = layer;
  const biasOffset = matrixCount(layer) * 16;

  const vector = (offset: number) =>
    `vec4f(${indices(4)
      .map((i) => weights[offset + i].toPrecision(9))
      .join(",")})`;
  const matrix = (offset: number) =>
    `mat4x4f(${indices(4)
      .map((column) => vector(offset + column * 4))
      .join(",")})`;
  const tile = (group: number) => `vec2i(${group % TILE.x}, ${Math.floor(group / TILE.x)})`;

  const read = (position: number, group: number) => {
    const neighbour = `pixel + vec2i(${(position % 3) - 1}, ${Math.floor(position / 3) - 1})`;
    if (isFirst) return `brightnessAt(${neighbour}, size)`;
    const texel = `(${neighbour} + ${BORDER}) * TILE + ${tile(group)}, 0)`;
    const value = `textureLoad(source, ${texel}`;
    return isLast ? `${value} + textureLoad(skip, ${texel}` : value;
  };

  const inputs = indices(KERNEL_SIZE).flatMap((position) =>
    indices(inputGroups).map((group) => ({ position, group, name: `c${position}_${group}` }))
  );
  const outputs = indices(outputGroups).map((output) => {
    const terms = inputs.map(({ position, group, name }) => {
      const matrixIndex = (output * KERNEL_SIZE + position) * inputGroups + group;
      return `sum += ${matrix(matrixIndex * 16)} * ${name};`;
    });
    const target = isLast ? "pixel" : `(pixel + ${BORDER}) * TILE + ${tile(output)}`;
    const value = layer.relu ? "max(sum, vec4f(0.0))" : "sum";
    return `{
    var sum = ${vector(biasOffset + output * 4)};
    ${terms.join("\n    ")}
    textureStore(target_, ${target}, ${value});
  }`;
  });

  return /* wgsl */ `
${LUMA}
const TILE = vec2i(${TILE.x}, ${TILE.y});

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FEATURE_FORMAT}, write>;
${isLast ? "@group(0) @binding(2) var skip: texture_2d<f32>;" : ""}

fn brightnessAt(pixel: vec2i, size: vec2i) -> vec4f {
  let inside = all(pixel >= vec2i(0)) && all(pixel < size);
  let value = dot(textureLoad(source, pixel, 0).rgb, LUMA);
  return vec4f(select(0.0, value, inside), 0.0, 0.0, 0.0);
}

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(source))${isFirst ? "" : ` / TILE - ${2 * BORDER}`};
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  ${inputs.map(({ position, group, name }) => `let ${name} = ${read(position, group)};`).join("\n  ")}
  ${outputs.join("\n  ")}
}
`;
}

const COMBINE_SHADER = /* wgsl */ `
${LUMA}
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FEATURE_FORMAT}, write>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var brightness: texture_2d<f32>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = textureDimensions(target_);
  if (any(global.xy >= size)) {
    return;
  }
  // Each network output holds the four pixels of one 2x2 block.
  let block = textureLoad(brightness, global.xy / 2u, 0);
  let wanted = clamp(block[(global.y % 2u) * 2u + global.x % 2u], 0.0, 1.0);

  let position = (vec2f(global.xy) + 0.5) / vec2f(size);
  let colour = textureSampleLevel(picture, linearSampler, position, 0.0).rgb;
  let result = clamp(colour + (wanted - dot(colour, LUMA)), vec3f(0.0), vec3f(1.0));
  textureStore(target_, global.xy, vec4f(result, 1.0));
}
`;

function decodeWeights(base64: string): Float32Array {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  const weights = new Float32Array(bytes.buffer);
  const expected = LAYERS.reduce((sum, layer) => sum + floatCount(layer), 0);
  if (weights.length !== expected) {
    throw new Error(`ArtCNN weights: expected ${expected} values, got ${weights.length}`);
  }
  return weights;
}

interface Step {
  pipeline: GPUComputePipeline;
  bindings: GPUBindGroup;
}

export async function createArtCnnPass(
  device: GPUDevice,
  inputTexture: GPUTexture,
  base64Weights: string
): Promise<ShaderPass> {
  const { width, height } = inputTexture;
  const packedWidth = (width + 2 * BORDER) * TILE.x;
  const packedHeight = (height + 2 * BORDER) * TILE.y;
  if (Math.max(packedWidth, packedHeight) > device.limits.maxTextureDimension2D) {
    throw new Error(`ArtCNN cannot process a ${width}x${height} source on this GPU`);
  }

  const createTarget = (targetWidth: number, targetHeight: number) =>
    device.createTexture({
      size: [targetWidth, targetHeight],
      format: FEATURE_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
  const createFeatures = () => createTarget(packedWidth, packedHeight);

  const createStep = async (code: string, resources: GPUBindingResource[]): Promise<Step> => {
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module: device.createShaderModule({ code }), entryPoint: "main" },
    });
    const entries = resources.map((resource, binding) => ({ binding, resource }));
    return {
      pipeline,
      bindings: device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }),
    };
  };

  const weights = decodeWeights(base64Weights);
  // The first layer's output is needed again at the end; the layers in between
  // take turns on two textures.
  const skip = createFeatures();
  const scratch = [createFeatures(), createFeatures()];
  const brightness = createTarget(width, height);
  const output = createTarget(width * 2, height * 2);

  let source = inputTexture;
  let weightOffset = 0;
  const layerSteps = LAYERS.map((layer, index) => {
    const layerWeights = weights.subarray(weightOffset, weightOffset + floatCount(layer));
    weightOffset += layerWeights.length;

    const isLast = index === LAYERS.length - 1;
    const target = index === 0 ? skip : isLast ? brightness : scratch[index % 2];
    const resources = [source.createView(), target.createView()];
    if (isLast) resources.push(skip.createView());
    source = target;
    return createStep(convolutionShader(layer, index, layerWeights), resources);
  });

  // Started together, so the driver can compile the layers in parallel.
  const [combine, ...steps] = await Promise.all([
    createStep(COMBINE_SHADER, [
      inputTexture.createView(),
      output.createView(),
      device.createSampler({ magFilter: "linear", minFilter: "linear" }),
      brightness.createView(),
    ]),
    ...layerSteps,
  ]);

  const run = (encoder: GPUCommandEncoder, step: Step, columns: number, rows: number) => {
    const pass = encoder.beginComputePass();
    pass.setPipeline(step.pipeline);
    pass.setBindGroup(0, step.bindings);
    pass.dispatchWorkgroups(Math.ceil(columns / WORKGROUP), Math.ceil(rows / WORKGROUP));
    pass.end();
  };

  return {
    pass: (encoder) => {
      steps.forEach((step) => run(encoder, step, width, height));
      run(encoder, combine, width * 2, height * 2);
    },
    getOutputTexture: () => output,
  };
}
