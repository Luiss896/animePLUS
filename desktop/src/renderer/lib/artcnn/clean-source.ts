/**
 * Removes the damage of video compression before the picture is enlarged.
 *
 * Streams carry three kinds of damage that an upscaler takes for drawing and
 * makes more visible: noise and serrated lines, colour stored in coarse blocks
 * that spills over the lines, and all of it changing from frame to frame, which
 * is seen as flicker. Each has its own step:
 *
 * 1. steady: where nothing moves, average with the previous frames;
 * 2. brightness: smooth along lines, never across them;
 * 3. colour: rebuild it from neighbours of similar brightness, so that it ends
 *    where the line is.
 */
import type { ShaderPass } from "../shader-render-loop";

const FORMAT: GPUTextureFormat = "rgba16float";
const WORKGROUP = 8;

const COMMON = /* wgsl */ `
const LUMA = vec3f(0.2126, 0.7152, 0.0722);

fn clampTo(position: vec2i, size: vec2i) -> vec2i {
  return clamp(position, vec2i(0), size - 1);
}
`;

/** Output: brightness in alpha, colour difference in rgb. */
const STEADY_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;
@group(0) @binding(2) var previous: texture_2d<f32>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(picture));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  let color = textureLoad(picture, pixel, 0).rgb;
  let y = dot(color, LUMA);
  let current = vec4f(color - y, y);

  // Noise changes sign from pixel to pixel, movement does not: averaging the
  // signed difference over a small area tells them apart.
  var drift = vec4f(0.0);
  var change = 0.0;
  for (var row = -2; row <= 2; row++) {
    for (var column = -2; column <= 2; column++) {
      let position = clampTo(pixel + vec2i(column, row), size);
      let near = textureLoad(picture, position, 0).rgb;
      let nearY = dot(near, LUMA);
      let difference = vec4f(near - nearY, nearY) - textureLoad(previous, position, 0);
      drift += difference;
      change += abs(difference.a);
    }
  }
  drift = abs(drift) / 25.0;
  let moved = max(max(drift.a * 2.0, change / 25.0), max(drift.r, max(drift.g, drift.b)));
  let keep = 0.7 * (1.0 - smoothstep(0.008, 0.022, moved));
  textureStore(target_, pixel, mix(current, textureLoad(previous, pixel, 0), keep));
}
`;

const BRIGHTNESS_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var steady: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(steady));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  var y: array<array<f32, 7>, 7>;
  for (var row = 0; row < 7; row++) {
    for (var column = 0; column < 7; column++) {
      let position = clampTo(pixel + vec2i(column - 3, row - 3), size);
      y[row][column] = textureLoad(steady, position, 0).a;
    }
  }

  // Direction of the drawing around the pixel.
  var xx = 0.0;
  var yy = 0.0;
  var xy = 0.0;
  for (var row = 1; row < 6; row++) {
    for (var column = 1; column < 6; column++) {
      let dx = (y[row][column + 1] - y[row][column - 1]) * 0.5;
      let dy = (y[row + 1][column] - y[row - 1][column]) * 0.5;
      let away = vec2f(f32(column - 3), f32(row - 3));
      let weight = exp(-dot(away, away) / 4.0);
      xx += weight * dx * dx;
      yy += weight * dy * dy;
      xy += weight * dx * dy;
    }
  }
  let spread = sqrt((xx - yy) * (xx - yy) + 4.0 * xy * xy);
  let energy = xx + yy;
  let angle = 0.5 * atan2(2.0 * xy, xx - yy + 1e-12) + 1.5707963;
  let along = vec2f(cos(angle), sin(angle));
  // 0 on flat areas and corners, 1 on a clean straight line.
  let line = smoothstep(0.35, 0.85, spread / (energy + 1e-9)) * smoothstep(1e-4, 8e-4, energy);

  // Compare with a small average rather than with the pixel itself, otherwise a
  // stray dot would find no neighbour like it and survive.
  var center = 0.0;
  for (var row = 2; row < 5; row++) {
    for (var column = 2; column < 5; column++) {
      let away = vec2f(f32(column - 3), f32(row - 3));
      let across = away.x * along.y - away.y * along.x;
      center += y[row][column] * exp(-across * across * mix(0.7, 3.0, line));
    }
  }
  var total = 0.0;
  for (var row = 2; row < 5; row++) {
    for (var column = 2; column < 5; column++) {
      let away = vec2f(f32(column - 3), f32(row - 3));
      let across = away.x * along.y - away.y * along.x;
      total += exp(-across * across * mix(0.7, 3.0, line));
    }
  }
  center /= total;

  let tolerance = mix(0.006, 0.045, line);
  let acrossWeight = mix(0.25, 1.6, line);
  let alongWeight = mix(0.3, 0.16, line);
  var sum = 0.0;
  var weights = 0.0;
  for (var row = 0; row < 7; row++) {
    for (var column = 0; column < 7; column++) {
      let away = vec2f(f32(column - 3), f32(row - 3));
      let forward = dot(away, along);
      let across = away.x * along.y - away.y * along.x;
      let difference = (y[row][column] - center) / tolerance;
      let weight = exp(
        -forward * forward * alongWeight - across * across * acrossWeight - 0.5 * difference * difference
      );
      sum += weight * y[row][column];
      weights += weight;
    }
  }
  let own = textureLoad(steady, pixel, 0);
  let smoothed = select(own.a, sum / weights, weights > 1e-4);
  // Compression leaves faint dots. A strong one away from lines was drawn: a
  // freckle, a spark, the shine in an eye.
  let drawn = (1.0 - line) * smoothstep(0.025, 0.06, abs(own.a - smoothed));
  textureStore(target_, pixel, vec4f(own.rgb, mix(smoothed, own.a, drawn)));
}
`;

const COLOR_SHADER = /* wgsl */ `
${COMMON}
@group(0) @binding(0) var cleaned: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<${FORMAT}, write>;

@compute @workgroup_size(${WORKGROUP}, ${WORKGROUP})
fn main(@builtin(global_invocation_id) global: vec3u) {
  let size = vec2i(textureDimensions(cleaned));
  let pixel = vec2i(global.xy);
  if (any(pixel >= size)) {
    return;
  }
  let own = textureLoad(cleaned, pixel, 0);
  var sum = vec3f(0.0);
  var weights = 0.0;
  // Every other pixel is enough: video stores colour at half the resolution.
  for (var row = -3; row <= 3; row++) {
    for (var column = -3; column <= 3; column++) {
      let away = vec2f(f32(column), f32(row)) * 2.0;
      let near = textureLoad(cleaned, clampTo(pixel + vec2i(column, row) * 2, size), 0);
      let brightness = (near.a - own.a) / 0.03;
      let color = (near.rgb - own.rgb) / 0.04;
      let weight = exp(
        -dot(away, away) / 14.0 - 0.5 * brightness * brightness - 0.5 * dot(color, color)
      );
      sum += weight * near.rgb;
      weights += weight;
    }
  }
  textureStore(target_, pixel, vec4f(clamp(sum / weights + own.a, vec3f(0.0), vec3f(1.0)), 1.0));
}
`;

export async function createCleanSourcePass(
  device: GPUDevice,
  picture: GPUTexture
): Promise<ShaderPass> {
  const { width, height } = picture;
  const createTarget = () =>
    device.createTexture({
      size: [width, height],
      format: FORMAT,
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.COPY_SRC |
        GPUTextureUsage.COPY_DST,
    });
  const previous = createTarget();
  const steady = createTarget();
  const brightness = createTarget();
  const output = createTarget();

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
  const steps = await Promise.all([
    createStep(STEADY_SHADER, [picture, steady, previous]),
    createStep(BRIGHTNESS_SHADER, [steady, brightness]),
    createStep(COLOR_SHADER, [brightness, output]),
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
      encoder.copyTextureToTexture({ texture: steady }, { texture: previous }, [width, height]);
    },
    getOutputTexture: () => output,
  };
}
