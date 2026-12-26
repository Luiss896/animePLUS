import { seededRandom } from "@/renderer/lib/motion";

export interface Size {
  width: number;
  height: number;
}

function createLayer({ width, height }: Size, draw: (context: CanvasRenderingContext2D) => void) {
  const layer = document.createElement("canvas");
  layer.width = Math.max(1, Math.round(width));
  layer.height = Math.max(1, Math.round(height));
  const context = layer.getContext("2d");
  if (context) draw(context);
  return layer;
}

/** Screentone that gets denser towards one side. */
function dots(
  context: CanvasRenderingContext2D,
  { width, height }: Size,
  pitch: number,
  radiusAt: (x: number, y: number) => number
) {
  context.beginPath();
  for (let row = 0; row * pitch < height + pitch; row++) {
    for (let x = row % 2 ? pitch / 2 : 0; x < width + pitch; x += pitch) {
      const y = row * pitch;
      const radius = radiusAt(x, y);
      if (radius < 0.3) continue;
      context.moveTo(x + radius, y);
      context.arc(x, y, radius, 0, Math.PI * 2);
    }
  }
  context.fill();
}

/** A heart, white, which the two halves of the screen share. */
export function createHeart(size: Size): HTMLCanvasElement {
  const unit = Math.min(size.height * 0.31, size.width * 0.2);
  return createLayer(size, (context) => {
    context.translate(size.width / 2, size.height / 2);
    context.scale(unit, unit);
    const heart = () => {
      context.beginPath();
      context.moveTo(0, 0.98);
      context.bezierCurveTo(-0.55, 0.5, -1.12, 0.12, -1.06, -0.42);
      context.bezierCurveTo(-1, -0.98, -0.28, -1.05, 0, -0.5);
      context.bezierCurveTo(0.28, -1.05, 1, -0.98, 1.06, -0.42);
      context.bezierCurveTo(1.12, 0.12, 0.55, 0.5, 0, 0.98);
      context.closePath();
    };
    context.fillStyle = "#fff";
    heart();
    context.fill();
    context.scale(1.24, 1.24);
    context.lineWidth = 0.035;
    context.strokeStyle = "#fff";
    heart();
    context.stroke();
  });
}

export function createPanel(size: Size, colours: [string, string], towards: 1 | -1) {
  return createLayer(size, (context) => {
    const fill = context.createLinearGradient(0, 0, 0, size.height);
    fill.addColorStop(0, colours[0]);
    fill.addColorStop(1, colours[1]);
    context.fillStyle = fill;
    context.fillRect(0, 0, size.width, size.height);
    context.fillStyle = "rgb(0 0 0 / 0.3)";
    dots(context, size, 15, (x, y) => {
      const share = towards === 1 ? 1 - x / size.width : x / size.width;
      return 8.5 * Math.max(0, share + (y / size.height) * 0.35 - 0.45);
    });
  });
}

export function createNight(size: Size): HTMLCanvasElement {
  return createLayer(size, (context) => {
    const { width, height } = size;
    const fill = context.createRadialGradient(
      width / 2,
      height * 0.46,
      0,
      width / 2,
      height * 0.46,
      width * 0.62
    );
    fill.addColorStop(0, "#4b1238");
    fill.addColorStop(0.45, "#1d0a26");
    fill.addColorStop(1, "#07040e");
    context.fillStyle = fill;
    context.fillRect(0, 0, width, height);
    for (let i = 0; i < 170; i++) {
      context.globalAlpha = 0.25 + seededRandom(i + 40) * 0.7;
      context.fillStyle = i % 5 === 0 ? "#ffb3c4" : "#e8eeff";
      const radius = 0.5 + seededRandom(i + 80) * 1.3;
      context.beginPath();
      context.arc(seededRandom(i) * width, seededRandom(i + 20.5) * height, radius, 0, Math.PI * 2);
      context.fill();
    }
  });
}

/** The morning after: sky, sun, a screentone halo and two banks of clouds. */
export function createMorning(size: Size): HTMLCanvasElement {
  return createLayer(size, (context) => {
    const { width, height } = size;
    const sky = context.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#3c6fd0");
    sky.addColorStop(0.34, "#8db7f3");
    sky.addColorStop(0.62, "#ffd9e0");
    sky.addColorStop(1, "#ff9db4");
    context.fillStyle = sky;
    context.fillRect(0, 0, width, height);

    const sunX = width / 2;
    const sunY = height * 0.44;
    const glow = context.createRadialGradient(sunX, sunY, 0, sunX, sunY, height * 0.72);
    glow.addColorStop(0, "rgb(255 255 255 / 0.95)");
    glow.addColorStop(0.35, "rgb(255 244 240 / 0.55)");
    glow.addColorStop(1, "rgb(255 230 235 / 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
    context.fillStyle = "rgb(255 255 255 / 0.5)";
    dots(context, size, 14, (x, y) => {
      const distance = Math.hypot(x - sunX, y - sunY) / height;
      return 6 * Math.max(0, 1 - Math.abs(distance - 0.46) / 0.24);
    });
    context.fillStyle = "#fffdfb";
    context.beginPath();
    context.arc(sunX, sunY, height * 0.31, 0, Math.PI * 2);
    context.fill();

    [
      { y: 0.86, colour: "rgb(255 255 255 / 0.75)", seed: 1 },
      { y: 0.95, colour: "rgb(255 214 224 / 0.95)", seed: 60 },
    ].forEach(({ y, colour, seed }) => {
      context.fillStyle = colour;
      context.beginPath();
      context.rect(0, y * height, width, height);
      for (let i = 0; i < 19; i++) {
        const radius = height * (0.035 + seededRandom(seed + i) * 0.075);
        const x = ((i + seededRandom(seed + i + 30) * 0.6) / 18) * width;
        context.moveTo(x + radius, y * height);
        context.arc(x, y * height, radius, 0, Math.PI * 2);
      }
      context.fill();
    });
  });
}

/** One petal of cherry blossom, notched at the tip. */
export function createPetals(): HTMLCanvasElement[] {
  return ["#ffd3de", "#ffb4c8", "#ff8fae"].map((colour) =>
    createLayer({ width: 48, height: 40 }, (context) => {
      context.beginPath();
      context.moveTo(3, 20);
      context.bezierCurveTo(10, 0, 34, 0, 45, 13);
      context.lineTo(38, 20);
      context.lineTo(45, 27);
      context.bezierCurveTo(34, 40, 10, 40, 3, 20);
      context.fillStyle = colour;
      context.fill();
      context.beginPath();
      context.moveTo(4, 20);
      context.lineTo(26, 20);
      context.lineWidth = 1.5;
      context.strokeStyle = "rgb(214 70 110 / 0.45)";
      context.stroke();
    })
  );
}
