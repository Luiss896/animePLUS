/**
 * Sharpens drawn lines and leaves everything that is meant to be soft alone.
 *
 * An edge in focus goes from dark to light within a few pixels. A defocused
 * background, a motion trail or a glow does it over many. So around each pixel
 * we compare the steepest step with the total change in brightness:
 *
 *   ratio = steepest step / (brightest - darkest)
 *
 * On a wide ramp the ratio falls to 1 / window size however strong the contrast
 * is, and on a line it is several times larger. This makes the test independent
 * of how bright the scene is, which matters for dark, high contrast anime.
 *
 * The same ratio sets the amount: some shows, and distant characters in any
 * show, are drawn with softer lines than a close-up, and need more sharpening to
 * look the same. The constants were tuned on frames of Bleach and Frieren.
 */
import type { ShaderPass } from "../shader-render-loop";

const FORMAT: GPUTextureFormat = "rgba16float";
const WORKGROUP = 8;

const COMMON = /* wgsl */ `
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
/** Pixels on each side that decide whether a point belongs to a line. */
const REACH = 5;

fn clampTo(position: vec2i, size: vec2i) -> vec2i {
  return clamp(position, vec2i(0), size - 1);
}
fn gaussian(offset: i32) -> f32 {
  return exp(-f32(offset * offset) / 4.5);
}
`;

/** Brightness, its slope in x and y, and the steepness. */
const GRADIENT_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(picture));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  var y: array<array<f32, 3>, 3>;
  for (var row = 0; row < 3; row++) {
    for (var column = 0; column < 3; column++) {
      let position = clampTo(pixel + vec2i(column - 1, row - 1), size);
      y[row][column] = dot(textureLoad(picture, position, 0).rgb, LUMA);
    }
  }
  let dx = (y[0][2] + 2.0 * y[1][2] + y[2][2]) - (y[0][0] + 2.0 * y[1][0] + y[2][0]);
  let dy = (y[2][0] + 2.0 * y[2][1] + y[2][2]) - (y[0][0] + 2.0 * y[0][1] + y[0][2]);
  let slope = vec2f(dx, dy) / 8.0;
  textureStore(target_, pixel, vec4f(y[1][1], slope, length(slope)));
}
`;

/** Horizontal half of: darkest, brightest, steepest, blurred. */
const GATHER_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var gradient: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(gradient));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  var found = vec4f(1.0, 0.0, 0.0, 0.0);
  var total = 0.0;
  for (var i = -REACH; i <= REACH; i++) {
    let value = textureLoad(gradient, clampTo(pixel + vec2i(i, 0), size), 0).ra;
    let weight = gaussian(i);
    found = vec4f(
      min(found.x, value.r), max(found.y, value.r), max(found.z, value.g), found.w + weight * value.r
    );
    total += weight;
  }
  found.w /= total;
  textureStore(target_, pixel, found);
}
`;

/** How much brighter or darker each point has to become, how active, local contrast. */
const CORRECTION_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var gathered: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;
@group(0) @binding(2) var picture: texture_2d<f32>;
@group(0) @binding(3) var<uniform> strength: vec4f;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(picture));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  var found = vec4f(1.0, 0.0, 0.0, 0.0);
  var total = 0.0;
  for (var i = -REACH; i <= REACH; i++) {
    let value = textureLoad(gathered, clampTo(pixel + vec2i(0, i), size), 0);
    let weight = gaussian(i);
    found = vec4f(
      min(found.x, value.x), max(found.y, value.y), max(found.z, value.z), found.w + weight * value.w
    );
    total += weight;
  }
  let contrast = max(found.y - found.x, 1e-4);
  let ratio = found.z / contrast;

  let focus = smoothstep(0.12, 0.20, ratio);
  // Faint texture is film grain or compression noise. How faint is judged
  // against the brightness, otherwise dark scenes would never be sharpened.
  // The steepness test keeps the noise of glows and dark gradients out.
  let presence = smoothstep(0.018, 0.050, contrast / (0.25 + found.y)) *
    smoothstep(0.005, 0.012, found.z);
  let need = 1.0 - 0.3 * smoothstep(0.20, 0.38, ratio);

  let y = dot(textureLoad(picture, pixel, 0).rgb, LUMA);
  let detail = y - found.w / total;
  // Next to a strong line, the noise of the flat area must stay as it is.
  let significant = smoothstep(0.01, 0.03, abs(detail) / contrast);
  let wanted = 2.0 * strength.x * need * focus * presence * significant * detail;

  // Approaches the brightest or darkest neighbour without passing it: passing
  // draws halos, and stopping abruptly draws staircases.
  let room = max(select(y - found.x, found.y - y, wanted > 0.0), 1e-5);
  let correction = sign(wanted) * room * (1.0 - exp(-abs(wanted) / room));
  textureStore(target_, pixel, vec4f(correction, focus * presence, contrast, 0.0));
}
`;

/**
 * Finds the outlines of the drawing. Output: direction in rg, how much of an
 * outline it is in b, how much ink to add in a.
 *
 * An outline is a dark stroke with an even colour on at least one side. Painted
 * backgrounds have texture on both, and are left alone.
 */
const OUTLINE_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var gradient: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;
@group(0) @binding(2) var corrections: texture_2d<f32>;
@group(0) @binding(3) var linearSampler: sampler;

/** Distance in pixels from the middle of a stroke to the area beside it. */
const SIDE = 5.0;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(gradient));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  let active_ = textureLoad(corrections, pixel, 0).g;
  if (active_ == 0.0) {
    textureStore(target_, pixel, vec4f(0.0));
    return;
  }

  // Opposite slopes on the two sides of a thin line cancel out in a plain
  // average; their products do not.
  var xx = 0.0;
  var yy = 0.0;
  var xy = 0.0;
  for (var row = -1; row <= 1; row++) {
    for (var column = -1; column <= 1; column++) {
      let slope = textureLoad(gradient, clampTo(pixel + vec2i(column, row), size), 0).gb;
      xx += slope.x * slope.x;
      yy += slope.y * slope.y;
      xy += slope.x * slope.y;
    }
  }
  // atan2 is undefined for (0, 0), which is what a flat area gives.
  let angle = 0.5 * atan2(2.0 * xy, xx - yy + 1e-12) + 1.5707963;
  // Corners have no single direction to follow and would be rounded off.
  let spread = sqrt((xx - yy) * (xx - yy) + 4.0 * xy * xy);
  let straight = smoothstep(0.6, 0.9, spread / (xx + yy + 1e-9));
  let along = vec2f(cos(angle), sin(angle));

  let texel = 1.0 / vec2f(size);
  let middle = (vec2f(pixel) + 0.5) * texel;
  let across = vec2f(-along.y, along.x) * texel * SIDE;
  let here = textureLoad(gradient, pixel, 0).r;
  let sideA = textureSampleLevel(gradient, linearSampler, middle + across, 0.0);
  let sideB = textureSampleLevel(gradient, linearSampler, middle - across, 0.0);
  let depth = max(min(sideA.r, sideB.r) - here, 0.0);
  let even = 1.0 - smoothstep(0.08, 0.22, min(sideA.a, sideB.a) / max(depth, 1e-4));
  let outline = active_ * even * smoothstep(0.03, 0.10, depth / (0.25 + here));
  // A stroke that is already bold needs no more ink: it would lose its colour,
  // turning brown or dark red into black. Where strokes cross there is no single
  // direction, and ink would fill the corners into a blot.
  let bold = smoothstep(0.45, 0.75, depth / (here + depth + 1e-4));
  let ink = outline * depth * (1.0 - bold) * straight;
  // The length of the direction says how much to trust it.
  textureStore(target_, pixel, vec4f(along * (0.01 + 0.99 * straight), outline, ink));
}
`;

/** Applies the correction, and makes outlines darker and thinner. */
const APPLY_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var corrections: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;
@group(0) @binding(2) var picture: texture_2d<f32>;
@group(0) @binding(3) var gradient: texture_2d<f32>;
@group(0) @binding(4) var linearSampler: sampler;
@group(0) @binding(5) var<uniform> strength: vec4f;
@group(0) @binding(6) var outlines: texture_2d<f32>;

const THINNING = 0.8;
const DARKENING = 0.9;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(picture));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  let wanted = textureLoad(corrections, pixel, 0);
  let active_ = wanted.g;
  if (active_ == 0.0) {
    textureStore(target_, pixel, vec4f(textureLoad(picture, pixel, 0).rgb, 1.0));
    return;
  }
  let own = textureLoad(outlines, pixel, 0);
  let straight = length(own.rg);
  let texel = 1.0 / vec2f(size);
  let along = own.rg / max(straight, 1e-4) * texel;
  let middle = (vec2f(pixel) + 0.5) * texel;
  let amount = min(strength.x * 0.5, 1.5);

  // Reading slightly towards the brighter side moves the edges of a stroke
  // inwards. Whether there is a stroke is known at its middle, a few pixels
  // towards the darker side; at the middle itself nothing slopes or moves.
  let slope = textureLoad(gradient, pixel, 0).gb;
  let steepness = length(slope);
  let brighter = slope / max(steepness, 1e-4) * texel;
  // Averaged along the line, or the edge would be notched where this varies.
  var stroke = 0.0;
  for (var i = -2; i <= 2; i++) {
    let position = middle + along * f32(i) * 1.5;
    stroke += max(
      textureSampleLevel(outlines, linearSampler, position - brighter * 1.5, 0.0).b,
      textureSampleLevel(outlines, linearSampler, position - brighter * 3.0, 0.0).b
    ) / 5.0;
  }
  let sloping = smoothstep(0.03, 0.12, steepness / max(wanted.b, 1e-3));
  let center = middle + brighter * THINNING * min(amount, 1.0) * stroke * sloping;

  // Everything is averaged along the line, to keep its edge smooth and its
  // darkness even.
  const WEIGHTS = array(1.6, 0.9, 0.4);
  let moved = textureSampleLevel(picture, linearSampler, center, 0.0).rgb;
  var smoothed = 2.0 * moved;
  var correction = 2.0 * textureSampleLevel(corrections, linearSampler, center, 0.0).r;
  var ink = 2.0 * textureSampleLevel(outlines, linearSampler, center, 0.0).a;
  for (var i = 0; i < 3; i++) {
    let forward = center + along * f32(i + 1);
    let backward = center - along * f32(i + 1);
    smoothed += WEIGHTS[i] * (
      textureSampleLevel(picture, linearSampler, forward, 0.0).rgb +
      textureSampleLevel(picture, linearSampler, backward, 0.0).rgb
    );
    correction += WEIGHTS[i] * (
      textureSampleLevel(corrections, linearSampler, forward, 0.0).r +
      textureSampleLevel(corrections, linearSampler, backward, 0.0).r
    );
    // Further apart: darkness may vary slowly along a stroke, not in dots.
    ink += WEIGHTS[i] * (
      textureSampleLevel(outlines, linearSampler, middle + along * f32(i + 1) * 2.0, 0.0).a +
      textureSampleLevel(outlines, linearSampler, middle - along * f32(i + 1) * 2.0, 0.0).a
    );
  }
  let sharpened = mix(moved, smoothed / 7.8, straight * active_) + correction / 7.8;
  // Scaling keeps the hue of the line, subtracting would shift it.
  let y = max(dot(sharpened, LUMA), 1e-3);
  let result = sharpened * max(1.0 - DARKENING * amount * ink / 7.8 / y, 0.25);
  textureStore(target_, pixel, vec4f(clamp(result, vec3f(0.0), vec3f(1.0)), 1.0));
}
`;

export async function createAdaptiveSharpenPass(
  device: GPUDevice,
  picture: GPUTexture
): Promise<ShaderPass & { setStrength: (strength: number) => void }> {
  const { width, height } = picture;
  const createTarget = () =>
    device.createTexture({
      size: [width, height],
      format: FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
  const gradient = createTarget();
  const gathered = createTarget();
  const corrections = createTarget();
  const outlines = createTarget();
  const output = createTarget();
  const linearSampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const strengthBuffer = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const createStep = async (code: string, resources: GPUBindingResource[]) => {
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
  const steps = await Promise.all([
    createStep(GRADIENT_SHADER, [picture.createView(), gradient.createView()]),
    createStep(GATHER_SHADER, [gradient.createView(), gathered.createView()]),
    createStep(CORRECTION_SHADER, [
      gathered.createView(),
      corrections.createView(),
      picture.createView(),
      { buffer: strengthBuffer },
    ]),
    createStep(OUTLINE_SHADER, [
      gradient.createView(),
      outlines.createView(),
      corrections.createView(),
      linearSampler,
    ]),
    createStep(APPLY_SHADER, [
      corrections.createView(),
      output.createView(),
      picture.createView(),
      gradient.createView(),
      linearSampler,
      { buffer: strengthBuffer },
      outlines.createView(),
    ]),
  ]);

  return {
    pass: (encoder) => {
      for (const step of steps) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(step.pipeline);
        pass.setBindGroup(0, step.bindings);
        pass.dispatchWorkgroups(Math.ceil(width / WORKGROUP), Math.ceil(height / WORKGROUP));
        pass.end();
      }
    },
    getOutputTexture: () => output,
    setStrength: (strength) => {
      device.queue.writeBuffer(strengthBuffer, 0, new Float32Array([strength, 0, 0, 0]));
    },
  };
}
