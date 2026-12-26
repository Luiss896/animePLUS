/**
 * Real-ESRGAN "SuperUltraCompact" networks as WebGPU compute passes.
 *
 * Unlike ArtCNN they see colour, so they also repair coloured lines and small
 * marks such as freckles. ArtCNN Smart uses two of them, one after the other:
 *
 * - HurrDeblur (1x) undoes the softness of streamed anime;
 * - AnimeJaNai V3 sharp (2x) enlarges, and is trained on compressed releases.
 *
 * Graph: 9 x (conv + PReLU) -> conv -> shuffle -> + picture.
 */
import type { ShaderPass } from "../shader-render-loop";

/** The 24 channels live in one texture, as 3x2 texels of 4 channels per pixel. */
const TILE = { x: 3, y: 2 };
const GROUPS = TILE.x * TILE.y;
const HIDDEN_LAYERS = 8;
const KERNEL_SIZE = 9;
const WORKGROUP = 8;
const FORMAT: GPUTextureFormat = "rgba16float";
/** One pixel per side that stays zero: the network was trained with zeros outside. */
const BORDER = 1;

type Scale = 1 | 2;

interface Layer {
  inputGroups: number;
  outputGroups: number;
  prelu: boolean;
}

const createLayers = (scale: Scale): Layer[] => [
  { inputGroups: 1, outputGroups: GROUPS, prelu: true },
  ...Array.from({ length: HIDDEN_LAYERS }, () => ({
    inputGroups: GROUPS,
    outputGroups: GROUPS,
    prelu: true,
  })),
  // At 2x one group per colour, holding the four pixels of a 2x2 block. At 1x
  // the colour itself.
  { inputGroups: GROUPS, outputGroups: scale === 2 ? 3 : 1, prelu: false },
];

const matrixFloats = (layer: Layer) => layer.outputGroups * KERNEL_SIZE * layer.inputGroups * 16;
const floatCount = (layer: Layer) =>
  matrixFloats(layer) + layer.outputGroups * 4 * (layer.prelu ? 2 : 1);
const indices = (count: number) => Array.from({ length: count }, (_, index) => index);

/** One 3x3 convolution, unrolled with constant weights: see artcnn-pass.ts for why. */
function convolutionShader(layer: Layer, isFirst: boolean, weights: Float32Array): string {
  const { inputGroups, outputGroups, prelu } = layer;
  const biasOffset = matrixFloats(layer);
  const slopeOffset = biasOffset + outputGroups * 4;

  const vector = (offset: number) =>
    `vec4f(${indices(4)
      .map((i) => weights[offset + i].toPrecision(9))
      .join(",")})`;
  const matrix = (offset: number) =>
    `mat4x4f(${indices(4)
      .map((column) => vector(offset + column * 4))
      .join(",")})`;
  const tile = (group: number) => `vec2i(${group % TILE.x}, ${Math.floor(group / TILE.x)})`;

  const inputs = indices(KERNEL_SIZE).flatMap((position) =>
    indices(inputGroups).map((group) => ({ position, group, name: `c${position}_${group}` }))
  );
  const reads = inputs.map(({ position, group, name }) => {
    const neighbour = `pixel + vec2i(${(position % 3) - 1}, ${Math.floor(position / 3) - 1})`;
    const value = isFirst
      ? `colorAt(${neighbour}, size)`
      : `textureLoad(source, (${neighbour} + ${BORDER}) * TILE + ${tile(group)}, 0)`;
    return `let ${name} = ${value};`;
  });
  const outputs = indices(outputGroups).map((output) => {
    const terms = inputs.map(({ position, group, name }) => {
      const matrixIndex = (output * KERNEL_SIZE + position) * inputGroups + group;
      return `sum += ${matrix(matrixIndex * 16)} * ${name};`;
    });
    const value = prelu
      ? `max(sum, vec4f(0.0)) + ${vector(slopeOffset + output * 4)} * min(sum, vec4f(0.0))`
      : "sum";
    return `{
    var sum = ${vector(biasOffset + output * 4)};
    ${terms.join("\n    ")}
    textureStore(target_, (pixel + ${BORDER}) * TILE + ${tile(output)}, ${value});
  }`;
  });

  return /* wgsl */ `
const TILE = vec2i(${TILE.x}, ${TILE.y});

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;

fn colorAt(pixel: vec2i, size: vec2i) -> vec4f {
  let inside = all(pixel >= vec2i(0)) && all(pixel < size);
  return vec4f(select(vec3f(0.0), textureLoad(source, pixel, 0).rgb, inside), 0.0);
}

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(source))${isFirst ? "" : ` / TILE - ${2 * BORDER}`};
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  ${reads.join("\n  ")}
  ${outputs.join("\n  ")}
}
`;
}

const combineShader = (scale: Scale) => /* wgsl */ `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;
@group(0) @binding(2) var details: texture_2d<f32>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  if (any(global.xy >= textureDimensions(target_))) {
    return;
  }
  let pixel = vec2i(global.xy / ${scale}u);
  let base = (pixel + ${BORDER}) * vec2i(${TILE.x}, ${TILE.y});
  ${
    scale === 2
      ? `let part = (global.y % 2u) * 2u + global.x % 2u;
  let detail = vec3f(
    textureLoad(details, base, 0)[part],
    textureLoad(details, base + vec2i(1, 0), 0)[part],
    textureLoad(details, base + vec2i(2, 0), 0)[part]
  );`
      : "let detail = textureLoad(details, base, 0).rgb;"
  }
  let result = clamp(textureLoad(picture, pixel, 0).rgb + detail, vec3f(0.0), vec3f(1.0));
  textureStore(target_, global.xy, vec4f(result, 1.0));
}
`;

function decodeWeights(base64: string, layers: Layer[]): Float32Array {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  const weights = new Float32Array(bytes.buffer);
  const expected = layers.reduce((sum, layer) => sum + floatCount(layer), 0);
  if (weights.length !== expected) {
    throw new Error(`Compact network weights: expected ${expected} values, got ${weights.length}`);
  }
  return weights;
}

export async function createCompactPass(
  device: GPUDevice,
  inputTexture: GPUTexture,
  base64Weights: string,
  scale: Scale
): Promise<ShaderPass> {
  const { width, height } = inputTexture;
  const packedWidth = (width + 2 * BORDER) * TILE.x;
  const packedHeight = (height + 2 * BORDER) * TILE.y;
  if (Math.max(packedWidth, packedHeight) > device.limits.maxTextureDimension2D) {
    throw new Error(`The network cannot process a ${width}x${height} source on this GPU`);
  }

  const createTarget = (targetWidth: number, targetHeight: number) =>
    device.createTexture({
      size: [targetWidth, targetHeight],
      format: FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
  const createStep = async (code: string, textures: GPUTexture[]) => {
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module: device.createShaderModule({ code }), entryPoint: "main" },
    });
    const entries = textures.map((texture, binding) => ({
      binding,
      resource: texture.createView(),
    }));
    return {
      pipeline,
      bindings: device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }),
    };
  };

  const layers = createLayers(scale);
  const weights = decodeWeights(base64Weights, layers);
  const features = [
    createTarget(packedWidth, packedHeight),
    createTarget(packedWidth, packedHeight),
  ];
  const output = createTarget(width * scale, height * scale);

  let source = inputTexture;
  let weightOffset = 0;
  const layerSteps = layers.map((layer, index) => {
    const layerWeights = weights.subarray(weightOffset, weightOffset + floatCount(layer));
    weightOffset += layerWeights.length;
    const target = features[index % 2];
    const step = createStep(convolutionShader(layer, index === 0, layerWeights), [source, target]);
    source = target;
    return step;
  });
  // Started together, so the driver can compile the layers in parallel.
  const steps = await Promise.all([
    ...layerSteps,
    createStep(combineShader(scale), [inputTexture, output, source]),
  ]);

  return {
    pass: (encoder) => {
      steps.forEach((step, index) => {
        const size = index === steps.length - 1 ? scale : 1;
        const pass = encoder.beginComputePass();
        pass.setPipeline(step.pipeline);
        pass.setBindGroup(0, step.bindings);
        pass.dispatchWorkgroups(
          Math.ceil((width * size) / WORKGROUP),
          Math.ceil((height * size) / WORKGROUP)
        );
        pass.end();
      });
    },
    getOutputTexture: () => output,
  };
}
