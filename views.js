// Screensaver: three scenes on one canvas, with nothing to load. Every scene has the same few parts:
//
//   step(dt)     moves everything along. No drawing and no browser in here, so node --test can run it for hours
//   draw(ctx)    paints what step left behind
//   poke, drag   a finger came down, or moved
//   tell(text)   the time changed, like "9:41", or "" without the clock
//
// Distances are the same on every screen: its short side is 1000 long, and the rest follows. So a small copy in Settings
// is the same scene, drawn with fewer pixels.
//
// What moves is painted once on a small canvas of its own (Sprites) and then only copied, which a slow tablet can
// do 30 times a second. Everything that comes and goes, like bubbles, lives in a list of a fixed length.

const TAU = Math.PI * 2;
const SHORT = 1000;
const { sin, cos, abs, min, max, hypot, floor, round, sqrt, atan2, asin, PI } = Math;
const clamp = (v, low, high) => max(low, min(high, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
/** How much of the way to go in `dt`, so it looks the same at any number of frames a second. */
const ease = (dt, speed) => 1 - Math.exp(-dt * speed);

/**
 * From -1 to 1 and back once every `turn`, and equally long everywhere on the way. A plain sine would wait at the ends,
 * and a bright number shouldn't wait anywhere.
 */
export const sway = (turn) => asin(0.97 * sin(TAU * turn)) / asin(0.97);

// ---------------------------------------------------------------------------------------------------------- The time

/** "9:41" or "21:41", the way the Clock module writes it: "auto" follows the screen. */
export function timeText(now, hours = "auto", language = []) {
  const cycle = hours === "12" ? { hourCycle: "h12" } : hours === "24" ? { hourCycle: "h23" } : {};
  const parts = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit", numberingSystem: "latn", ...cycle }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("hour")}:${get("minute")}`;
}

/** Late in the evening everything is a bit darker still: 1 by day, 0.7 at night, and slowly in between. */
export function brightness(now) {
  const hour = now.getHours() + now.getMinutes() / 60;
  const night = hour < 12 ? 1 - clamp((hour - 6) / 1, 0, 1) : clamp((hour - 20) / 1.5, 0, 1);
  return 1 - 0.3 * night;
}

// Numbers are drawn here, not with a font: they look the same in every theme, and can be made of stars.
// Each is 1 tall and about 0.54 wide around its middle, to be drawn with a thick round line.
const loop = (c, x, y, rx, ry) => { c.moveTo(x + rx, y); c.ellipse(x, y, rx, ry, 0, 0, TAU); };
const GLYPHS = {
  0: (c) => loop(c, 0, 0, 0.27, 0.5),
  1: (c) => { c.moveTo(-0.17, -0.33); c.lineTo(0.05, -0.5); c.lineTo(0.05, 0.5); },
  2: (c) => { c.moveTo(-0.26, -0.27); c.bezierCurveTo(-0.24, -0.58, 0.27, -0.6, 0.27, -0.22); c.bezierCurveTo(0.27, 0.05, -0.12, 0.2, -0.27, 0.5); c.lineTo(0.28, 0.5); },
  3: (c) => { c.moveTo(-0.24, -0.4); c.bezierCurveTo(-0.1, -0.56, 0.25, -0.54, 0.25, -0.26); c.bezierCurveTo(0.25, -0.08, 0.08, -0.03, -0.06, -0.03); c.bezierCurveTo(0.12, -0.03, 0.28, 0.03, 0.28, 0.23); c.bezierCurveTo(0.28, 0.56, -0.14, 0.58, -0.27, 0.37); },
  4: (c) => { c.moveTo(0.12, 0.5); c.lineTo(0.12, -0.5); c.lineTo(-0.3, 0.2); c.lineTo(0.3, 0.2); },
  5: (c) => { c.moveTo(0.23, -0.5); c.lineTo(-0.19, -0.5); c.lineTo(-0.23, -0.06); c.bezierCurveTo(-0.1, -0.17, 0.28, -0.2, 0.28, 0.17); c.bezierCurveTo(0.28, 0.56, -0.12, 0.58, -0.27, 0.38); },
  6: (c) => { c.moveTo(0.17, -0.48); c.bezierCurveTo(-0.08, -0.38, -0.27, -0.1, -0.27, 0.21); loop(c, 0, 0.21, 0.27, 0.29); },
  7: (c) => { c.moveTo(-0.27, -0.5); c.lineTo(0.27, -0.5); c.bezierCurveTo(0.1, -0.2, -0.06, 0.1, -0.08, 0.5); },
  8: (c) => { loop(c, 0, -0.26, 0.22, 0.24); loop(c, 0, 0.24, 0.27, 0.26); },
  9: (c) => { c.moveTo(-0.17, 0.48); c.bezierCurveTo(0.08, 0.38, 0.27, 0.1, 0.27, -0.21); loop(c, 0, -0.21, 0.27, 0.29); },
};

/** Where each of the characters of a time goes, around 0. */
export function layOut(text, wide, colon) {
  const widths = [...text].map((c) => (c === ":" ? colon : wide));
  let x = -widths.reduce((a, b) => a + b, 0) / 2;
  return widths.map((w) => (x += w) - w / 2);
}

// ------------------------------------------------------------------------------------------------------ Which scene

export const NAMES = ["aquarium", "sky", "bed"];
export const EVERY = 15 * 60;

/** Which scene to show: always the chosen one, or the next one every 15 minutes. It never changes under a finger. */
export class Turns {
  constructor(chosen, first = 0, every = EVERY) {
    this.all = !NAMES.includes(chosen);
    this.at = this.all ? first % NAMES.length : NAMES.indexOf(chosen);
    this.every = every;
    this.shown = 0;
    this.quiet = 60;
  }
  get name() { return NAMES[this.at]; }
  touched() { this.quiet = 0; }
  /** True when it's time for another one. */
  step(dt) {
    if (!this.all) return false;
    this.shown += dt;
    this.quiet += dt;
    if (this.shown < this.every || this.quiet < min(30, this.every)) return false;
    this.shown = 0;
    this.at = (this.at + 1) % NAMES.length;
    return true;
  }
}

// ------------------------------------------------------------------------------------------------------ Shared parts

/** Pictures painted once, at the size the screen needs, and copied from then on. */
export class Sprites {
  constructor(scale) { this.scale = scale; this.kept = new Map(); }
  /** `box` is x, y, width and height, in the same distances as everything else. */
  put(ctx, key, box, paint) {
    let image = this.kept.get(key);
    if (!image) {
      image = document.createElement("canvas");
      image.width = max(1, Math.ceil(box[2] * this.scale));
      image.height = max(1, Math.ceil(box[3] * this.scale));
      const c = image.getContext("2d");
      c.scale(image.width / box[2], image.height / box[3]);
      c.translate(-box[0], -box[1]);
      c.lineCap = c.lineJoin = "round";
      paint(c);
      this.kept.set(key, image);
    }
    ctx.drawImage(image, box[0], box[1], box[2], box[3]);
  }
  /** A soft round light. `color` is like "120,200,255". */
  glow(ctx, color, x, y, r, alpha = 1) {
    if (alpha <= 0.004) return;
    let image = this.kept.get(color);
    if (!image) {
      image = document.createElement("canvas");
      image.width = image.height = 64;
      const c = image.getContext("2d");
      const light = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      light.addColorStop(0, `rgba(${color},1)`);
      light.addColorStop(0.18, `rgba(${color},.75)`);
      light.addColorStop(0.45, `rgba(${color},.2)`);
      light.addColorStop(1, `rgba(${color},0)`);
      c.fillStyle = light;
      c.fillRect(0, 0, 64, 64);
      this.kept.set(color, image);
    }
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * min(1, alpha);
    ctx.drawImage(image, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = before;
  }
  clear() {
    for (const image of this.kept.values()) image.width = image.height = 0; // gives the memory back right away
    this.kept.clear();
  }
}

/** A fixed number of things that come and go. The oldest makes room for a new one. */
class Pool {
  constructor(length, make) { this.all = Array.from({ length }, make); this.next = 0; }
  take() {
    const one = this.all[this.next];
    this.next = (this.next + 1) % this.all.length;
    return one;
  }
}

const speck = () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 0, age: 1, life: 0, kind: 0, turn: 0 });

function slope(c, x0, y0, x1, y1, ...colors) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

function bulge(c, x, y, r, ...colors) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

/** A soft closed line through points. */
function through(c, points, size = 1) {
  const n = points.length;
  const at = (i) => points[(i + n) % n];
  c.moveTo(at(0)[0] * size, at(0)[1] * size);
  for (let i = 0; i < n; i++) {
    const [p, a, b, q] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    c.bezierCurveTo((a[0] + (b[0] - p[0]) / 6) * size, (a[1] + (b[1] - p[1]) / 6) * size, (b[0] - (q[0] - a[0]) / 6) * size, (b[1] - (q[1] - a[1]) / 6) * size, b[0] * size, b[1] * size);
  }
  c.closePath();
}

const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };

/** A big round eye that looks somewhere. `lid` is 0 for wide open and 1 for asleep. */
function eye(c, x, y, r, lookX, lookY, lid = 0, white = "#dfe9ee", dark = "#10131f") {
  if (lid > 0.85) {
    c.strokeStyle = dark;
    c.lineWidth = r * 0.3;
    c.beginPath();
    c.arc(x, y - r * 0.25, r * 0.75, 0.15 * PI, 0.85 * PI);
    c.stroke();
    return;
  }
  const open = 1 - lid * 0.9;
  c.fillStyle = white;
  c.beginPath(); c.ellipse(x, y, r, r * open, 0, 0, TAU); c.fill();
  c.fillStyle = dark;
  c.beginPath(); c.ellipse(x + lookX * r * 0.36, y + lookY * r * 0.36 * open, r * 0.6, r * 0.6 * open, 0, 0, TAU); c.fill();
  c.fillStyle = white;
  dot(c, x + lookX * r * 0.36 - r * 0.2, y + lookY * r * 0.36 * open - r * 0.22 * open, r * 0.17 * open);
}

class Scene {
  constructor(stage) {
    this.stage = stage; // { w, h, calm, random }
    this.t = stage.random() * 4000; // so the time doesn't start in the same place every evening
    this.text = "";
    this.fingers = Array.from({ length: 10 }, () => ({ id: null, x: 0, y: 0, held: 0 }));
  }
  touch(id, x, y) {
    const finger = this.fingers.find((f) => f.id === id) ?? this.fingers.find((f) => f.id === null);
    if (!finger) return;
    Object.assign(finger, { id, x, y, held: 0 });
    this.poke(x, y);
  }
  move(id, x, y) {
    const finger = this.fingers.find((f) => f.id === id);
    if (!finger) return;
    const far = hypot(x - finger.x, y - finger.y);
    if (far < 14) return;
    finger.x = x;
    finger.y = y;
    this.drag(x, y, far);
  }
  lift(id) { for (const f of this.fingers) if (f.id === id) f.id = null; }
  /** The nearest finger that's down, within `reach`. */
  near(x, y, reach) {
    let best = null;
    for (const f of this.fingers) {
      if (f.id === null) continue;
      const far = hypot(f.x - x, f.y - y);
      if (far < reach) { reach = far; best = f; }
    }
    return best;
  }
  some(low, high) { return low + this.stage.random() * (high - low); }
  step(dt) {
    this.t += dt;
    for (const f of this.fingers) if (f.id !== null) f.held += dt;
  }
  resize() {}
}

// ------------------------------------------------------------------------------------------------------ Night aquarium

/** Fish look to the right, with the nose at 1 and the tail at -1, before they're made bigger. */
const FISH = {
  clown: {
    tail: -0.8, fin: [0.12, 0.16], eye: [0.55, -0.1, 0.17], mouth: [0.83, 0.13],
    body(c) {
      c.fillStyle = slope(c, 0, -0.75, 0, 0, "#7a2a0c", "#d9651f");
      c.beginPath(); c.moveTo(0.42, -0.4); c.bezierCurveTo(0.2, -0.85, -0.05, -0.62, -0.18, -0.52); c.bezierCurveTo(-0.3, -0.78, -0.62, -0.62, -0.66, -0.2); c.fill();
      c.beginPath(); c.moveTo(-0.05, 0.4); c.bezierCurveTo(-0.2, 0.8, -0.52, 0.7, -0.55, 0.2); c.fill();
      const shape = () => { c.beginPath(); c.moveTo(1, 0.05); c.bezierCurveTo(0.88, -0.42, 0.35, -0.62, -0.2, -0.44); c.bezierCurveTo(-0.5, -0.33, -0.62, -0.18, -0.88, -0.17); c.lineTo(-0.88, 0.19); c.bezierCurveTo(-0.62, 0.2, -0.5, 0.36, -0.2, 0.46); c.bezierCurveTo(0.35, 0.62, 0.88, 0.48, 1, 0.05); c.closePath(); };
      shape();
      c.fillStyle = slope(c, 0, -0.55, 0, 0.55, "#b9480f", "#ee7a26", "#f2a04e");
      c.fill();
      c.save(); shape(); c.clip();
      for (const [x, w, bend] of [[0.24, 0.17, 0.16], [-0.3, 0.2, 0.08], [-0.76, 0.1, 0.02]]) {
        c.beginPath(); c.moveTo(x, -0.7); c.quadraticCurveTo(x + bend, 0, x, 0.7);
        c.strokeStyle = "#1d1420"; c.lineWidth = w + 0.07; c.stroke();
        c.strokeStyle = "#dfe6ea"; c.lineWidth = w; c.stroke();
      }
      c.restore();
    },
    back(c) {
      c.beginPath(); c.moveTo(0.08, -0.13); c.bezierCurveTo(-0.2, -0.42, -0.5, -0.42, -0.56, -0.26); c.bezierCurveTo(-0.6, -0.1, -0.6, 0.12, -0.56, 0.28); c.bezierCurveTo(-0.5, 0.44, -0.2, 0.42, 0.08, 0.15); c.closePath();
      c.fillStyle = "#1d1420"; c.fill();
      c.save(); c.translate(0.02, 0); c.scale(0.84, 0.82); c.fillStyle = slope(c, 0, 0, -0.6, 0, "#ee7a26", "#d9651f"); c.fill(); c.restore();
    },
    flap: "#f39a48",
  },
  tang: {
    tail: -0.82, fin: [0.2, 0.12], eye: [0.62, -0.13, 0.15], mouth: [0.88, 0.1],
    body(c) {
      c.fillStyle = "#1a2f8a";
      c.beginPath(); c.moveTo(0.5, -0.45); c.bezierCurveTo(0.1, -0.86, -0.5, -0.72, -0.8, -0.3); c.lineTo(-0.6, 0); c.lineTo(-0.8, 0.32); c.bezierCurveTo(-0.5, 0.74, 0, 0.8, 0.3, 0.5); c.fill();
      const shape = () => { c.beginPath(); c.moveTo(1, 0.04); c.bezierCurveTo(0.86, -0.4, 0.4, -0.66, -0.15, -0.58); c.bezierCurveTo(-0.5, -0.5, -0.7, -0.14, -0.9, -0.12); c.lineTo(-0.9, 0.14); c.bezierCurveTo(-0.7, 0.16, -0.5, 0.52, -0.15, 0.6); c.bezierCurveTo(0.4, 0.68, 0.86, 0.42, 1, 0.04); c.closePath(); };
      shape();
      c.fillStyle = slope(c, 0, -0.6, 0, 0.6, "#2146b8", "#3f7ff0", "#5fa0f5");
      c.fill();
      c.save(); shape(); c.clip();
      c.fillStyle = "#131a4d";
      c.beginPath(); c.moveTo(0.6, -0.45); c.bezierCurveTo(0.2, -0.2, -0.3, -0.5, -0.95, -0.2); c.lineTo(-0.95, 0.1); c.bezierCurveTo(-0.55, 0.02, -0.4, 0.3, 0, 0.22); c.bezierCurveTo(0.3, 0.12, 0.05, -0.12, 0.35, -0.2); c.bezierCurveTo(0.55, -0.24, 0.6, -0.35, 0.7, -0.5); c.fill();
      c.restore();
    },
    back(c) {
      c.fillStyle = slope(c, 0, 0, -0.6, 0, "#f0b429", "#d99a1c");
      c.beginPath(); c.moveTo(0.08, -0.1); c.bezierCurveTo(-0.15, -0.15, -0.4, -0.5, -0.62, -0.52); c.bezierCurveTo(-0.45, -0.2, -0.45, 0.2, -0.62, 0.54); c.bezierCurveTo(-0.4, 0.52, -0.15, 0.16, 0.08, 0.12); c.fill();
    },
    flap: "#f0b429",
  },
  angel: {
    tail: -0.62, fin: [0.2, 0.14], eye: [0.5, -0.1, 0.14], mouth: [0.8, 0.12],
    body(c) {
      c.fillStyle = slope(c, 0, -1.2, 0, 1.2, "#3b3a78", "#8d86d8", "#3b3a78");
      c.beginPath(); c.moveTo(0.45, -0.35); c.bezierCurveTo(0.1, -0.7, -0.2, -1.05, -0.75, -1.2); c.bezierCurveTo(-0.5, -0.85, -0.55, -0.4, -0.5, 0); c.bezierCurveTo(-0.55, 0.4, -0.5, 0.85, -0.75, 1.22); c.bezierCurveTo(-0.2, 1.05, 0.1, 0.72, 0.45, 0.38); c.fill();
      const shape = () => { c.beginPath(); c.moveTo(0.9, 0.06); c.bezierCurveTo(0.72, -0.4, 0.3, -0.68, -0.05, -0.62); c.bezierCurveTo(-0.4, -0.52, -0.5, -0.16, -0.7, -0.12); c.lineTo(-0.7, 0.14); c.bezierCurveTo(-0.5, 0.18, -0.4, 0.54, -0.05, 0.64); c.bezierCurveTo(0.3, 0.7, 0.72, 0.46, 0.9, 0.06); c.closePath(); };
      shape();
      c.fillStyle = slope(c, 0, -0.65, 0, 0.65, "#8a83d6", "#c7c2f2", "#a9a2e6");
      c.fill();
      c.save(); shape(); c.clip();
      c.strokeStyle = "#4a4696"; c.lineWidth = 0.13;
      for (const [x, bend] of [[0.38, 0.12], [-0.02, 0.1], [-0.42, 0.06]]) { c.beginPath(); c.moveTo(x, -0.8); c.quadraticCurveTo(x + bend, 0, x, 0.8); c.stroke(); }
      c.restore();
    },
    back(c) {
      c.fillStyle = slope(c, 0, 0, -0.6, 0, "#a9a2e6", "#5d58ad");
      c.beginPath(); c.moveTo(0.1, -0.1); c.bezierCurveTo(-0.15, -0.35, -0.5, -0.45, -0.66, -0.4); c.bezierCurveTo(-0.45, -0.1, -0.45, 0.12, -0.66, 0.42); c.bezierCurveTo(-0.5, 0.47, -0.15, 0.36, 0.1, 0.12); c.fill();
    },
    flap: "#cfcaf6",
  },
  puffer: {
    tail: -0.82, fin: [-0.12, 0.05], eye: [0.42, -0.24, 0.23], mouth: [0.86, 0.1],
    body(c) {
      c.fillStyle = "#b98a2c";
      c.beginPath(); c.ellipse(-0.3, -0.68, 0.3, 0.16, -0.25, 0, TAU); c.fill();
      const shape = () => { c.beginPath(); c.moveTo(0.95, 0.06); c.bezierCurveTo(0.92, -0.45, 0.5, -0.76, 0, -0.76); c.bezierCurveTo(-0.5, -0.76, -0.68, -0.3, -0.92, -0.14); c.lineTo(-0.92, 0.16); c.bezierCurveTo(-0.68, 0.32, -0.5, 0.8, 0, 0.8); c.bezierCurveTo(0.5, 0.8, 0.92, 0.55, 0.95, 0.06); c.closePath(); };
      shape();
      c.fillStyle = slope(c, 0, -0.8, 0, 0.8, "#a8741d", "#e0ab3c", "#efd489", "#f0e6c8");
      c.fill();
      c.save(); shape(); c.clip();
      c.fillStyle = "rgba(110,66,14,.6)";
      for (const [x, y, r] of [[-0.05, -0.56, 0.1], [-0.36, -0.42, 0.12], [-0.12, -0.24, 0.08], [-0.6, -0.12, 0.09], [-0.42, -0.05, 0.07], [0.22, -0.62, 0.07], [-0.2, 0.04, 0.06]]) dot(c, x, y, r);
      c.fillStyle = "rgba(235,110,90,.4)";
      dot(c, 0.55, 0.16, 0.13);
      c.restore();
    },
    back(c) {
      c.fillStyle = slope(c, 0, 0, -0.5, 0, "#e0ab3c", "#a8741d");
      c.beginPath(); c.moveTo(0.1, -0.1); c.bezierCurveTo(-0.1, -0.3, -0.35, -0.34, -0.46, -0.24); c.bezierCurveTo(-0.38, -0.08, -0.38, 0.1, -0.46, 0.26); c.bezierCurveTo(-0.35, 0.36, -0.1, 0.32, 0.1, 0.12); c.fill();
    },
    flap: "#d59b33",
  },
};

/** Water makes everything a bit blue and dark, most of all from below. */
const sink = (c, x, y, w, h) => {
  c.globalCompositeOperation = "source-atop";
  c.fillStyle = slope(c, 0, y, 0, y + h, "rgba(60,120,190,.16)", "rgba(6,22,66,.18)", "rgba(4,12,48,.5)");
  c.fillRect(x, y, w, h);
};

class Fish {
  constructor(tank, kind, size, curious) {
    this.kind = kind;
    this.size = size;
    this.curious = curious;
    this.x = tank.some(0.15, 0.85) * tank.stage.w;
    this.y = tank.some(0.15, 0.7) * tank.stage.h;
    this.vx = this.vy = 0;
    this.face = this.x < tank.stage.w / 2 ? 1 : -1;
    this.beat = tank.some(0, TAU);
    this.goalX = this.x; this.goalY = this.y;
    this.wait = 0;     // how long until it goes somewhere else
    this.dart = 0;     // 1 when it's just been startled
    this.puff = 0; this.puffed = 0;
    this.roll = 0;
    this.blink = tank.some(1, 6);
    this.lookX = 1; this.lookY = 0;
  }
  step(dt, tank, place) {
    const { w } = tank.stage;
    const edge = this.size * 1.15;
    const floor = tank.floor - this.size * 0.9;
    this.wait -= dt;
    if (this.wait < 0 || hypot(this.goalX - this.x, this.goalY - this.y) < 50) {
      // Mostly across, so it swims like a fish and turns around now and then.
      // Of three places, the one with the fewest others.
      let best = -1;
      for (let i = 0; i < 3; i++) {
        const x = tank.some(edge, max(edge, w - edge));
        const room = tank.fish ? min(...tank.fish.map((f) => (f === this ? w : abs(f.goalX - x)))) : 0;
        if (room > best) { best = room; this.goalX = x; }
      }
      this.goalY = clamp(this.y + tank.some(-260, 260), 130, floor);
      // Rather above or below the time than behind it.
      const [, my] = tank.middle();
      if (tank.text && abs(this.goalY - my) < 330) this.goalY = clamp(my + ((this.y > my || my < 520) && my < floor - 340 ? 1 : -1) * tank.some(340, 620), 130, floor);
      this.wait = tank.some(8, 20);
    }
    let [gx, gy, speed] = [this.goalX, this.goalY, 46 + this.size * 0.12];
    const call = tank.call;
    if (this.curious && call.left > 0) {
      // Around the finger, each at its own side, close enough to give it a kiss.
      const angle = place * 2.4 + this.beat * 0.02;
      gx = call.x + cos(angle) * (this.size * 1.15 + 20);
      gy = call.y + sin(angle) * (this.size * 0.8 + 20);
      speed = clamp(hypot(gx - this.x, gy - this.y) * 1.6, 12, 430);
    }
    const finger = !this.curious && tank.near(this.x, this.y, 300);
    if (finger) this.startle(finger.x, finger.y, tank);
    this.dart = max(0, this.dart - dt * 0.9);
    const far = hypot(gx - this.x, gy - this.y) || 1;
    speed += this.dart * 420;
    if (tank.stage.calm) speed = min(speed, 150);
    const pull = ease(dt, this.curious && call.left > 0 ? 4 : this.dart > 0.2 ? 5 : 1.1);
    this.vx += ((gx - this.x) / far * speed - this.vx) * pull;
    this.vy += ((gy - this.y) / far * speed * 0.8 - this.vy) * pull;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // The glass is soft: it turns around before touching it.
    if (this.x < edge) { this.x = edge; this.vx = abs(this.vx) * 0.3; this.goalX = max(this.goalX, w * 0.5); }
    if (this.x > w - edge) { this.x = max(edge, w - edge); this.vx = -abs(this.vx) * 0.3; this.goalX = min(this.goalX, w * 0.5); }
    this.y = clamp(this.y, 80, floor);
    // Look where it's going, or at the finger once it's there.
    const ahead = this.curious && call.left > 0 && far < 60 ? call.x - this.x : this.vx;
    if (abs(ahead) > 7) this.want = ahead > 0 ? 1 : -1;
    this.face = clamp(this.face + (this.want ?? this.face) * dt * 3.4, -1, 1);
    this.beat += dt * (3.2 + hypot(this.vx, this.vy) * 0.045);
    this.puffed -= dt;
    this.puff += ((this.puffed > 0 ? 1 : 0) - this.puff) * ease(dt, this.puffed > 0 ? 11 : 2.2);
    this.roll = max(0, this.roll - dt * 1.25);
    this.blink = this.blink < -0.14 ? tank.some(2, 7) : this.blink - dt;
    const see = tank.near(this.x, this.y, 900);
    const [lx, ly] = see ? [see.x - this.x, see.y - this.y] : [this.vx * 3, this.vy * 3];
    const long = max(60, hypot(lx, ly));
    this.lookX += (lx / long - this.lookX) * ease(dt, 8);
    this.lookY += (ly / long - this.lookY) * ease(dt, 8);
  }
  startle(x, y, tank) {
    if (this.dart > 0.35) return;
    this.dart = 1;
    const { w } = tank.stage;
    const away = this.x > x ? 1 : -1;
    // Away from the finger, unless that's into the glass.
    const room = away > 0 ? w - this.x : this.x;
    this.goalX = room > this.size * 2.4 ? this.x + away * room * 0.85 : x - away * 420;
    this.goalX = clamp(this.goalX, this.size * 1.2, w - this.size * 1.2);
    this.goalY = clamp(this.y + (this.y > y ? 1 : -1) * tank.some(120, 380), 140, tank.floor - this.size);
    this.wait = 4;
  }
  draw(c, sprites) {
    const s = this.size;
    const look = FISH[this.kind];
    const name = `${this.kind}${s}`;
    const wag = sin(this.beat);
    c.save();
    c.translate(this.x, this.y);
    const side = abs(this.face) < 0.12 ? 0.12 * (this.face < 0 ? -1 : 1) : sin(this.face * PI / 2);
    c.scale(side, 1);
    c.rotate(clamp(this.vy / (abs(this.vx) + 60), -0.6, 0.6) * 0.8 - smooth(this.roll) * TAU);
    const grow = 1 + this.puff * 0.5;
    // The tail swings towards you and away, so from the side it gets shorter and longer.
    c.save();
    c.translate(look.tail * s * mix(1, 1.22, this.puff), 0);
    c.transform(0.82 + wag * 0.2, wag * 0.07, 0, 1, 0, 0);
    sprites.put(c, `${name}tail`, [-0.8 * s, -0.7 * s, s, 1.4 * s], (p) => { p.scale(s, s); look.back(p); p.setTransform(1, 0, 0, 1, 0, 0); sink(p, 0, 0, p.canvas.width, p.canvas.height); });
    c.restore();
    if (this.kind === "puffer" && this.puff > 0.05) {
      c.globalAlpha = min(1, this.puff * 2);
      c.save();
      c.scale(0.78 + this.puff * 0.67, 0.78 + this.puff * 0.67);
      sprites.put(c, `${name}prickles`, [-1.1 * s, -1.1 * s, 2.2 * s, 2.2 * s], (p) => {
        p.fillStyle = "#c79a45";
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * TAU, [x, y] = [cos(a) * 0.93, sin(a) * 0.8];
          p.beginPath();
          p.moveTo(s * (x * 0.9 - sin(a) * 0.06), s * (y * 0.9 + cos(a) * 0.06));
          p.lineTo(s * x * 1.14, s * y * 1.14);
          p.lineTo(s * (x * 0.9 + sin(a) * 0.06), s * (y * 0.9 - cos(a) * 0.06));
          p.fill();
        }
      });
      c.restore();
      c.globalAlpha = 1;
    }
    c.scale(grow, grow * (1 + this.puff * 0.06) * (1 + sin(this.beat * 0.5) * 0.012));
    sprites.put(c, `${name}body`, [-1.05 * s, -1.3 * s, 2.1 * s, 2.6 * s], (p) => { p.scale(s, s); look.body(p); p.setTransform(1, 0, 0, 1, 0, 0); sink(p, 0, p.canvas.height * 0.2, p.canvas.width, p.canvas.height * 0.6); });
    // The little fin at its side.
    c.save();
    c.translate(look.fin[0] * s, look.fin[1] * s);
    c.rotate(0.35 + sin(this.beat * 0.8) * 0.38);
    c.fillStyle = look.flap;
    c.globalAlpha = 0.85;
    c.beginPath(); c.moveTo(0.05 * s, -0.09 * s); c.quadraticCurveTo(-0.38 * s, -0.2 * s, -0.36 * s, 0.05 * s); c.quadraticCurveTo(-0.2 * s, 0.2 * s, 0.05 * s, 0.09 * s); c.fill();
    c.restore();
    c.lineCap = "round";
    const wide = this.puff > 0.4 ? 1.18 : 1;
    eye(c, look.eye[0] * s, look.eye[1] * s, look.eye[2] * s * wide, this.lookX * (this.face < 0 ? -1 : 1), this.lookY, this.blink < 0 ? 1 : 0);
    c.strokeStyle = "rgba(40,16,24,.8)";
    c.lineWidth = s * 0.035;
    const [mx, my] = look.mouth;
    c.beginPath();
    if (this.puff > 0.4 || this.dart > 0.5) c.ellipse((mx - 0.02) * s, my * s, s * 0.04, s * 0.06, 0, 0, TAU); // "oh!"
    else c.arc((mx - 0.12) * s, (my - 0.05) * s, s * 0.13, 0.12 * PI, 0.72 * PI);
    c.stroke();
    c.restore();
  }
}

export class Aquarium extends Scene {
  constructor(stage) {
    super(stage);
    this.bubbles = new Pool(90, speck);
    this.sparks = new Pool(140, speck);
    this.rings = new Pool(12, speck);
    this.call = { x: 0, y: 0, left: 0 };
    this.resize();
    this.fish = [
      new Fish(this, "angel", 92, false),
      new Fish(this, "tang", 112, false),
      new Fish(this, "clown", 64, true),
      new Fish(this, "clown", 104, true),
      new Fish(this, "puffer", 100, true),
    ];
    this.school = Array.from({ length: 11 }, (_, i) => ({ x: this.some(0, stage.w), y: this.some(300, 900), vx: 1, vy: 0, face: 1, dx: this.some(-150, 150), dy: this.some(-85, 85), beat: i, fear: 0 }));
    this.jellies = [0, 1].map((i) => ({ x: stage.w * (0.25 + i * 0.5), y: stage.h * (0.3 + i * 0.3), beat: i * 2, glow: 0, size: 78 - i * 20, kick: 0 }));
    this.crab = { x: this.some(200, stage.w - 200), goal: stage.w / 2, hop: 0, vy: 0, wait: 2, beat: 0, wave: 0 };
    // The time: one big bubble for the hour and one for the minutes.
    this.big = [-1, 1].map((side) => ({ side, text: "", next: "", x: 0, y: 0, ox: 0, oy: 0, vx: 0, vy: 0, grown: 0, squash: 0, vs: 0, spin: 0 }));
    this.place();
  }
  resize() {
    const { w, h } = this.stage;
    this.floor = h - 105;
    this.beam = null;
    this.kelp = [0.03, 0.1, 0.17, 0.84, 0.92, 0.985].map((x, i) => ({ x: x * w, tall: h * [0.34, 0.2, 0.12, 0.15, 0.27, 0.38][i], beat: i * 1.7 }));
    this.crab && (this.crab.x = clamp(this.crab.x, 90, w - 90));
  }
  tell(text) {
    this.text = text;
    const parts = text ? text.split(":") : ["", ""];
    this.big.forEach((b, i) => { b.next = parts[i]; });
  }
  /** Where the middle of the time is: it wanders over the whole tank and never waits anywhere. */
  middle() {
    const { w, h } = this.stage;
    const [low, high] = [360, this.floor - 215];
    return [w / 2 + max(0, w / 2 - 465) * sway(this.t / 347), mix(low, max(low, high), (sway(this.t / 463 + 0.2) + 1) / 2)];
  }
  place() {
    const [x, y] = this.middle();
    for (const b of this.big) {
      b.x = x + b.side * 226 + b.ox;
      b.y = y + sin(this.t * 0.7 + b.side) * 22 + b.side * 14 + b.oy;
    }
  }
  bubble(x, y, r, vx = 0, vy = 0) {
    Object.assign(this.bubbles.take(), { x, y, r, vx, vy, age: 0, life: this.some(4, 9), turn: this.some(0, TAU) });
  }
  burst(x, y, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = this.some(0, TAU), v = this.some(0.3, 1) * speed;
      this.bubble(x, y, this.some(5, 19), cos(a) * v, sin(a) * v);
    }
  }
  poke(x, y) {
    Object.assign(this.call, { x, y, left: 5 });
    Object.assign(this.rings.take(), { x, y, age: 0, life: 1.1 });
    this.burst(x, y, 9, 230);
    this.shine(x, y, 10, 160);
    const { calm } = this.stage;
    for (const f of this.fish) {
      if (hypot(f.x - x, f.y - y) > f.size * 1.25) continue;
      if (f.kind === "puffer") f.puffed = 3.2;
      else if (!calm && !f.roll) f.roll = 1;
      this.burst(f.x + f.face * f.size, f.y, 6, 120);
    }
    for (const f of this.school) f.fear = max(f.fear, clamp(1.4 - hypot(f.x - x, f.y - y) / 420, 0, 1));
    for (const j of this.jellies) if (hypot(j.x - x, j.y - y) < j.size * 1.8) { j.glow = 1; j.kick = 1; }
    for (const b of this.big) {
      const far = hypot(b.x - x, b.y - y);
      if (!b.text || far > 330) continue;
      const push = far < 205 ? 420 : 200;
      b.vx += ((b.x - x) / (far || 1)) * push;
      b.vy += ((b.y - y) / (far || 1)) * push;
      b.vs += far < 205 ? 5 : 2;
      if (far < 205) this.burst(b.x, b.y - 190, 7, 200);
    }
    const crab = this.crab;
    if (hypot(crab.x - x, this.floor - 20 - y) < 210) { crab.vy = 520; crab.wave = 3; }
  }
  drag(x, y, far) {
    Object.assign(this.call, { x, y, left: 4 });
    this.shine(x, y, min(6, 1 + floor(far / 20)), 50);
    if (this.stage.random() < 0.3) this.bubble(x, y, this.some(5, 14), 0, 0);
  }
  /** Tiny lights in the water, like the sea at night when you stir it. */
  shine(x, y, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = this.some(0, TAU), v = this.some(0.1, 1) * speed;
      Object.assign(this.sparks.take(), { x: x + cos(a) * 12, y: y + sin(a) * 12, vx: cos(a) * v, vy: sin(a) * v, r: this.some(10, 26), age: 0, life: this.some(1.2, 3), kind: this.stage.random() < 0.7 ? 0 : 1 });
    }
  }
  step(dt) {
    super.step(dt);
    const { w, h, calm } = this.stage;
    this.call.left -= dt;
    for (const f of this.fingers) if (f.id !== null) Object.assign(this.call, { x: f.x, y: f.y, left: 2.5 });
    this.fish.forEach((f, i) => f.step(dt, this, i));

    // The little ones follow a spot that wanders ahead of them, and scatter when they're startled.
    const [lx, ly] = [w * (0.5 + 0.42 * sin(this.t * 0.061) * cos(this.t * 0.017)), mix(200, this.floor - 160, 0.5 + 0.46 * sin(this.t * 0.043))];
    for (const f of this.school) {
      f.fear = max(0, f.fear - dt * 0.6);
      const finger = this.near(f.x, f.y, 230);
      if (finger) f.fear = max(f.fear, 0.8);
      const spread = 1 + f.fear * 2.6;
      const [gx, gy] = [lx + f.dx * spread, ly + f.dy * spread + sin(this.t * 0.9 + f.beat) * 10];
      const pull = 0.55 + f.fear * 3;
      f.vx += (clamp((gx - f.x) * pull, -520, 520) - f.vx) * ease(dt, 2.5);
      f.vy += (clamp((gy - f.y) * pull, -400, 400) - f.vy) * ease(dt, 2.5);
      if (finger) {
        const far = hypot(f.x - finger.x, f.y - finger.y) || 1;
        f.vx += ((f.x - finger.x) / far) * 1500 * dt;
        f.vy += ((f.y - finger.y) / far) * 1500 * dt;
      }
      f.x = clamp(f.x + f.vx * dt, 30, w - 30);
      f.y = clamp(f.y + f.vy * dt, 40, this.floor - 20);
      if (abs(f.vx) > 5) f.want = f.vx > 0 ? 1 : -1;
      f.face = clamp(f.face + (f.want ?? 1) * dt * 5, -1, 1);
      f.beat += dt * (5 + hypot(f.vx, f.vy) * 0.05);
    }

    for (const [i, j] of this.jellies.entries()) {
      j.beat += dt * (1.5 + j.kick * 4);
      j.kick = max(0, j.kick - dt * 0.5);
      j.glow = max(0, j.glow - dt * 0.22);
      const turn = this.t / (260 + i * 90) + i * 0.4;
      const gx = w * (0.5 + 0.38 * sway(turn)), gy = mix(190, h * 0.72, 0.5 + 0.5 * sway(turn * 0.63 + 0.2));
      j.x += (gx - j.x) * ease(dt, 0.4);
      j.y += (gy - j.y) * ease(dt, 0.4) - max(0, sin(j.beat)) * j.kick * 150 * dt;
      j.y = max(100, j.y);
    }

    const crab = this.crab;
    crab.wait -= dt;
    crab.wave = max(0, crab.wave - dt);
    if (crab.wait < 0) { crab.goal = this.some(110, w - 110); crab.wait = this.some(6, 22); if (this.stage.random() < 0.4) crab.wave = 2; }
    const crawl = clamp((crab.goal - crab.x) * 1.5, -85, 85) * (crab.wave > 0 ? 0 : 1);
    crab.x = clamp(crab.x + crawl * dt, 80, w - 80);
    crab.beat += abs(crawl) * dt * 0.12;
    crab.vy -= 1300 * dt;
    crab.hop += crab.vy * dt;
    if (crab.hop < 0) crab.hop = crab.vy = 0;

    const [mx, my] = this.middle();
    for (const b of this.big) {
      if (b.text !== b.next) {
        // Pop goes the old minute, and the new one is blown up in its place.
        if (b.text) this.burst(b.x, b.y, 16, 330);
        b.text = b.next;
        b.grown = 0;
        b.vs = 0;
      }
      b.grown += (1 - b.grown) * ease(dt, 2.6);
      b.vs += (-b.squash * 90 - b.vs * 4.2) * dt;
      b.squash = clamp(b.squash + b.vs * dt, -0.3, 0.3);
      b.vx += (-b.ox * 9 - b.vx * 2.4) * dt;
      b.vy += (-b.oy * 9 - b.vy * 2.4) * dt;
      b.ox = clamp(b.ox + b.vx * dt, -150, 150);
      b.oy = clamp(b.oy + b.vy * dt, -150, 150);
      // Never over the edge: a time you can't read isn't one.
      b.ox = clamp(b.ox, 215 - (mx + b.side * 226), w - 215 - (mx + b.side * 226));
      b.oy = clamp(b.oy, 215 - my, h - 260 - my);
    }
    this.place();

    if (this.stage.random() < dt * 0.55) {
      const f = this.fish[floor(this.some(0, this.fish.length))];
      this.bubble(f.x + f.face * f.size * 0.9, f.y, this.some(5, 13));
    }
    for (const b of this.bubbles.all) {
      if (b.age >= b.life) continue;
      b.age += dt;
      b.vx += (sin(this.t * 2 + b.turn) * 22 - b.vx) * ease(dt, 2.2);
      b.vy += (-(60 + b.r * 5) - b.vy) * ease(dt, 2.2);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y < -20) b.age = b.life;
    }
    for (const s of this.sparks.all) {
      if (s.age >= s.life) continue;
      s.age += dt;
      s.vx -= s.vx * ease(dt, 1.6);
      s.vy -= (s.vy - 8) * ease(dt, 1.6);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    for (const r of this.rings.all) if (r.age < r.life) r.age += dt * (calm ? 2 : 1);
  }

  draw(c, sprites) {
    const { w, h } = this.stage;
    sprites.put(c, "water", [0, 0, w, h], (p) => this.water(p, w, h));

    // Moonlight from above.
    c.fillStyle = this.beam ??= slope(c, 0, 0, 0, h * 0.75, "rgba(120,190,235,.06)", "rgba(120,190,235,0)");
    for (let i = 0; i < 3; i++) {
      const x = w * (0.2 + i * 0.3) + sin(this.t * 0.05 + i * 2) * w * 0.12;
      const wide = 60 + 26 * sin(this.t * 0.09 + i);
      for (const s of [1, 0.6]) { c.beginPath(); c.moveTo(x - wide * 0.5 * s, 0); c.lineTo(x + wide * 0.5 * s, 0); c.lineTo(x + wide * 2 * s - 170, h * 0.75); c.lineTo(x - wide * 2 * s - 170, h * 0.75); c.fill(); }
    }

    for (const j of this.jellies) this.jelly(c, sprites, j);
    this.weed(c, 1, 5);
    for (const f of this.school) {
      c.save();
      c.translate(f.x, f.y);
      c.scale(abs(f.face) < 0.15 ? 0.15 : f.face, 1);
      c.rotate(clamp(f.vy / (abs(f.vx) + 40), -0.6, 0.6) * 0.7);
      c.transform(1 + sin(f.beat) * 0.05, sin(f.beat) * 0.05, 0, 1, 0, 0);
      sprites.put(c, "tetra", [-34, -18, 68, 36], (p) => {
        p.fillStyle = "#7c2434"; p.beginPath(); p.moveTo(-16, 0); p.lineTo(-32, -13); p.quadraticCurveTo(-26, 0, -32, 13); p.closePath(); p.fill();
        p.fillStyle = slope(p, 0, -13, 0, 13, "#1d3f63", "#2f5f86", "#8d3040"); p.beginPath(); p.moveTo(31, 0); p.bezierCurveTo(20, -16, -4, -13, -21, -3); p.lineTo(-21, 3); p.bezierCurveTo(-4, 13, 20, 14, 31, 0); p.fill();
        p.strokeStyle = "#45d6e6"; p.lineWidth = 5; p.beginPath(); p.moveTo(17, -4); p.quadraticCurveTo(0, -7, -17, -1); p.stroke();
        p.fillStyle = "#dfe9ee"; dot(p, 21, -2, 4.6); p.fillStyle = "#10131f"; dot(p, 22, -2, 2.9);
      });
      c.restore();
    }
    for (const f of this.fish) f.draw(c, sprites);
    this.crawler(c, sprites);

    for (const b of this.bubbles.all) {
      if (b.age >= b.life) continue;
      c.globalAlpha = min(1, (b.life - b.age) * 2) * 0.85;
      const r = b.r * (1 + sin(this.t * 5 + b.turn) * 0.06);
      c.save(); c.translate(b.x, b.y); c.scale(r / 30, r / 30); this.orb(c, sprites, 30); c.restore();
    }
    c.globalAlpha = 1;
    if (this.text) this.time(c, sprites);
    this.weed(c, 0, 1); this.weed(c, 5, 6);
    c.globalCompositeOperation = "lighter";
    for (const s of this.sparks.all) if (s.age < s.life) sprites.glow(c, s.kind ? "150,240,190" : "70,200,240", s.x, s.y, s.r * (1 - s.age / s.life * 0.5), sin(PI * (1 - s.age / s.life) ** 0.6) * 0.9);
    c.globalCompositeOperation = "source-over";
    c.strokeStyle = "#9fdcf0";
    for (const r of this.rings.all) {
      if (r.age >= r.life) continue;
      const t = r.age / r.life;
      c.globalAlpha = (1 - t) * 0.5;
      c.lineWidth = 7 * (1 - t) + 1;
      c.beginPath(); c.arc(r.x, r.y, 24 + 190 * (1 - (1 - t) ** 3), 0, TAU); c.stroke();
    }
    c.globalAlpha = 1;
  }

  water(p, w, h) {
    p.fillStyle = slope(p, 0, 0, 0, h, "#0a2c47", "#072038", "#051529", "#040e1d");
    p.fillRect(0, 0, w, h);
    p.fillStyle = bulge(p, w * 0.42, -h * 0.05, h * 0.55, "rgba(70,150,190,.2)", "rgba(40,110,160,.08)", "rgba(20,60,110,0)");
    p.fillRect(0, 0, w, h);
    // Rocks and corals far away, then the sand.
    p.fillStyle = "#071c33";
    p.beginPath(); p.moveTo(0, h); p.lineTo(0, h - 330); p.bezierCurveTo(w * 0.12, h - 380, w * 0.2, h - 230, w * 0.34, h - 190); p.bezierCurveTo(w * 0.5, h - 150, w * 0.62, h - 170, w * 0.72, h - 260); p.bezierCurveTo(w * 0.82, h - 350, w * 0.92, h - 330, w, h - 400); p.lineTo(w, h); p.fill();
    const coral = (x, tall, color) => {
      p.strokeStyle = color;
      const branch = (x, y, a, long, thick) => {
        const [ex, ey] = [x + cos(a) * long, y + sin(a) * long];
        p.lineWidth = thick; p.beginPath(); p.moveTo(x, y); p.quadraticCurveTo(x + cos(a) * long * 0.4, y + sin(a) * long * 0.7, ex, ey); p.stroke();
        if (thick > 9) { branch(ex, ey, a - 0.5, long * 0.72, thick * 0.74); branch(ex, ey, a + 0.45, long * 0.72, thick * 0.74); }
      };
      branch(x, h - 70, -PI / 2, tall, tall * 0.24);
    };
    coral(w * 0.23, 86, "#2b1f49"); coral(w * 0.78, 108, "#3a1f43"); coral(w * 0.66, 60, "#173a4a");
    p.fillStyle = slope(p, 0, h - 130, 0, h, "#1a3140", "#0b1a29");
    p.beginPath(); p.moveTo(0, h); p.lineTo(0, h - 92); p.bezierCurveTo(w * 0.2, h - 128, w * 0.35, h - 72, w * 0.55, h - 92); p.bezierCurveTo(w * 0.75, h - 118, w * 0.85, h - 74, w, h - 100); p.lineTo(w, h); p.fill();
    p.fillStyle = "rgba(120,160,175,.14)";
    for (let i = 0; i < 60; i++) dot(p, ((i * 0.618) % 1) * w, h - 12 - ((i * 0.377) % 1) * 62, 1.5 + (i % 4));
    p.fillStyle = "#13243a";
    for (const [x, r] of [[0.42, 34], [0.47, 22], [0.9, 40]]) { p.beginPath(); p.ellipse(x * w, h - 78, r * 1.4, r, 0, 0, TAU); p.fill(); }
  }
  weed(c, from, to) {
    for (let k = from; k < to; k++) {
      const { x, tall, beat } = this.kelp[k];
      c.fillStyle = c.strokeStyle = k % 2 ? "#0f3f3c" : "#0b2f38";
      c.lineWidth = 9;
      c.beginPath();
      const parts = 9;
      const at = (i) => x + sin(this.t * 0.55 + beat + i * 0.45) * (i / parts) * 44;
      c.moveTo(x, this.stage.h);
      for (let i = 1; i <= parts; i++) c.lineTo(at(i), this.stage.h - 40 - (tall * i) / parts);
      c.stroke();
      c.beginPath();
      for (let i = 1; i <= parts; i++) {
        const [px, py, side] = [at(i), this.stage.h - 40 - (tall * i) / parts, i % 2 ? 1 : -1];
        const long = 74 * (1.15 - i / parts * 0.6), up = 34 + sin(this.t * 0.8 + beat + i) * 9;
        c.moveTo(px, py + 8);
        c.quadraticCurveTo(px + side * long * 0.5, py + 14 - up * 0.2, px + side * long, py - up);
        c.quadraticCurveTo(px + side * long * 0.35, py - up * 0.95, px, py - 8);
      }
      c.fill();
    }
  }
  jelly(c, sprites, j) {
    const s = j.size, squeeze = sin(j.beat);
    c.save();
    c.translate(j.x, j.y);
    c.rotate(sin(j.beat * 0.23) * 0.16);
    sprites.glow(c, "190,120,235", 0, 0, s * (2.1 + j.glow), 0.2 + j.glow * 0.55);
    c.strokeStyle = "#a673cf";
    c.lineCap = "round";
    c.globalAlpha = 0.5 + j.glow * 0.4;
    c.lineWidth = s * 0.055;
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * s * 0.28 * (1 - squeeze * 0.12);
      c.moveTo(x, s * 0.1);
      for (let k = 1; k <= 4; k++) c.quadraticCurveTo(x + sin(j.beat * 0.8 + i + k * 1.4) * s * 0.2, s * (0.1 + k * 0.36 - 0.18), x + sin(j.beat * 0.8 + i + k) * s * 0.12, s * (0.1 + k * 0.36));
    }
    c.stroke();
    c.scale(1 - squeeze * 0.09, 1 + squeeze * 0.09);
    c.globalAlpha = 0.85;
    sprites.put(c, `jelly${s}`, [-s * 1.1, -s * 1.1, s * 2.2, s * 1.6], (p) => {
      p.beginPath(); p.moveTo(-s, s * 0.15); p.bezierCurveTo(-s, -s * 1.25, s, -s * 1.25, s, s * 0.15);
      for (let i = 0; i < 6; i++) p.quadraticCurveTo(s - (i + 0.5) * s / 3, s * 0.42, s - (i + 1) * s / 3, s * 0.15);
      p.fillStyle = bulge(p, 0, -s * 0.2, s * 1.1, "rgba(214,160,245,.75)", "rgba(168,105,220,.72)", "rgba(120,70,190,.85)");
      p.fill();
      p.fillStyle = "rgba(240,215,255,.35)"; p.beginPath(); p.ellipse(-s * 0.42, -s * 0.44, s * 0.24, s * 0.12, -0.7, 0, TAU); p.fill();
      p.fillStyle = "rgba(240,140,190,.45)"; dot(p, -s * 0.52, s * 0.02, s * 0.11); dot(p, s * 0.52, s * 0.02, s * 0.11);
    });
    c.globalAlpha = 1;
    const lid = j.glow > 0.05 ? 0 : 1;
    eye(c, -s * 0.27, -s * 0.13, s * 0.14, 0, 0.3, lid); eye(c, s * 0.27, -s * 0.13, s * 0.14, 0, 0.3, lid);
    c.strokeStyle = "#10131f"; c.lineWidth = s * 0.045; c.beginPath(); c.arc(0, -s * 0.03, s * 0.12, 0.15 * PI, 0.85 * PI); c.stroke();
    c.restore();
  }
  crawler(c, sprites) {
    const b = this.crab;
    c.save();
    c.translate(b.x, this.floor + 18 - b.hop);
    c.scale(1.25, 1.25);
    c.lineCap = "round";
    c.strokeStyle = "#7d2f2c";
    c.lineWidth = 7;
    c.beginPath();
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      const lift = max(0, sin(b.beat * 2 + i * 2 + side)) * 6 + (b.hop > 0 ? 8 : 0);
      c.moveTo(side * 30, 2 + i * 5);
      c.quadraticCurveTo(side * (56 + i * 2), -8 + i * 8, side * (60 - i * 9), 26 - lift);
    }
    c.stroke();
    for (const side of [-1, 1]) {
      const up = b.wave > 0 || b.hop > 0 ? 0.9 + sin(this.t * 12 + side) * 0.3 : 0.12 + sin(this.t * 1.3 + side) * 0.08;
      c.save(); c.translate(side * 38, -8); c.scale(side, 1); c.rotate(-up);
      c.beginPath(); c.moveTo(0, 0); c.lineTo(24, -6); c.stroke();
      c.fillStyle = "#b8483c"; c.beginPath(); c.arc(38, -10, 17, 0.25, TAU - 0.75); c.lineTo(36, -9); c.fill();
      c.restore();
    }
    sprites.put(c, "crab", [-50, -36, 100, 66], (p) => {
      p.fillStyle = slope(p, 0, -32, 0, 28, "#d06048", "#a83f38", "#6d2830"); p.beginPath(); p.ellipse(0, -2, 46, 28, 0, 0, TAU); p.fill();
      p.fillStyle = "rgba(255,190,160,.28)"; dot(p, -20, -14, 5); dot(p, -7, -20, 3.5); dot(p, 24, -13, 4);
      p.strokeStyle = "#3a1420"; p.lineWidth = 3; p.beginPath(); p.arc(0, 0, 11, 0.12 * PI, 0.88 * PI); p.stroke();
    });
    c.strokeStyle = "#a83f38"; c.lineWidth = 6;
    c.beginPath(); c.moveTo(-14, -24); c.lineTo(-16, -40); c.moveTo(14, -24); c.lineTo(16, -40); c.stroke();
    const see = this.near(b.x, this.floor, 1500);
    const [lx, ly] = see ? [clamp((see.x - b.x) / 200, -1, 1), clamp((see.y - this.floor) / 200, -1, 1)] : [clamp((b.goal - b.x) / 100, -1, 1), 0];
    eye(c, -16, -44, 11, lx, ly); eye(c, 16, -44, 11, lx, ly);
    c.restore();
  }
  orb(c, sprites, r) {
    sprites.put(c, `orb${r}`, [-r, -r, r * 2, r * 2], (p) => {
      const g = p.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 0.98);
      g.addColorStop(0, "rgba(90,170,215,.06)"); g.addColorStop(0.72, "rgba(100,190,230,.12)"); g.addColorStop(0.93, "rgba(140,220,245,.42)"); g.addColorStop(1, "rgba(150,225,250,.12)");
      p.fillStyle = g; dot(p, 0, 0, r * 0.98);
      p.strokeStyle = "rgba(210,245,255,.6)"; p.lineWidth = r * 0.055;
      p.beginPath(); p.arc(0, 0, r * 0.8, PI * 1.08, PI * 1.42); p.stroke();
      p.strokeStyle = "rgba(240,170,225,.32)"; p.lineWidth = r * 0.045;
      p.beginPath(); p.arc(0, 0, r * 0.86, PI * 0.08, PI * 0.45); p.stroke();
      p.fillStyle = "rgba(225,248,255,.6)"; dot(p, -r * 0.2, -r * 0.78, r * 0.035);
    });
  }
  time(c, sprites) {
    const [a, b] = this.big;
    for (const one of this.big) {
      if (!one.text) continue;
      const wobble = sin(this.t * 1.9 + one.side) * 0.012 + one.squash;
      c.save();
      c.translate(one.x, one.y);
      c.scale(one.grown * (1 + wobble), one.grown * (1 - wobble));
      sprites.glow(c, "20,70,110", 0, 0, 250, 0.5);
      this.orb(c, sprites, 212);
      c.rotate(sin(this.t * 0.6 + one.side * 2) * 0.05 + one.squash * 0.6);
      const wide = 146;
      for (let i = 0; i < one.text.length; i++) {
        const char = one.text[i], x = (i - (one.text.length - 1) / 2) * wide;
        c.save(); c.translate(x, 0);
        sprites.put(c, `digit${char}`, [-85, -125, 170, 250], (p) => {
          p.beginPath(); p.save(); p.scale(184, 184); GLYPHS[char](p); p.restore();
          p.strokeStyle = "rgba(6,30,56,.55)"; p.lineWidth = 48; p.stroke();
          p.strokeStyle = slope(p, 0, -110, 0, 110, "#dcf6ff", "#a5dcef"); p.lineWidth = 34; p.stroke();
        });
        c.restore();
      }
      c.restore();
    }
    // The two dots in between are bubbles as well.
    const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    for (const side of [-1, 1]) {
      const r = 21 + sin(this.t * 1.6 + side) * 2;
      c.save(); c.translate(x + sin(this.t * 0.8 + side) * 4, y + side * 46); c.scale(r / 30, r / 30);
      sprites.glow(c, "170,225,240", 0, 0, 34, 0.7);
      this.orb(c, sprites, 30); c.restore();
    }
  }
}

// ------------------------------------------------------------------------------------------------------ Sleepy sky

/** Animals made of stars: the outline goes through the points, around 0 and about 1 in every direction. */
const ANIMALS = {
  bear: {
    points: [[-0.76, 0.12], [-0.72, -0.25], [-0.92, -0.52], [-0.8, -0.86], [-0.48, -0.86], [-0.3, -0.64], [0, -0.7], [0.3, -0.64], [0.48, -0.86], [0.8, -0.86], [0.92, -0.52], [0.72, -0.25], [0.76, 0.12], [0.5, 0.56], [0, 0.72], [-0.5, 0.56]],
    colors: ["#b07a4a", "#7a4c34"], eyes: [0.3, -0.08], nose: 0.2,
    more(p) { p.fillStyle = "#cf9f6f"; for (const s of [-1, 1]) dot(p, s * 0.66, -0.64, 0.13); p.beginPath(); p.ellipse(0, 0.32, 0.34, 0.26, 0, 0, TAU); p.fill(); },
  },
  rabbit: {
    points: [[-0.64, 0.25], [-0.56, -0.1], [-0.36, -0.32], [-0.52, -0.75], [-0.42, -1.12], [-0.2, -1.05], [-0.08, -0.42], [0.08, -0.42], [0.2, -1.05], [0.42, -1.12], [0.52, -0.75], [0.36, -0.32], [0.56, -0.1], [0.64, 0.25], [0.42, 0.62], [0, 0.76], [-0.42, 0.62]],
    colors: ["#a99bd0", "#6f619c"], eyes: [0.26, 0.05], nose: 0.27,
    more(p) { p.fillStyle = "#d59bbd"; for (const s of [-1, 1]) { p.beginPath(); p.ellipse(s * 0.31, -0.75, 0.075, 0.24, s * 0.12, 0, TAU); p.fill(); } p.fillStyle = "#c9bfe6"; p.beginPath(); p.ellipse(0, 0.38, 0.27, 0.19, 0, 0, TAU); p.fill(); },
  },
  fox: {
    points: [[-0.84, -0.02], [-0.8, -0.5], [-0.76, -0.94], [-0.4, -0.56], [0, -0.48], [0.4, -0.56], [0.76, -0.94], [0.8, -0.5], [0.84, -0.02], [0.45, 0.4], [0, 0.78], [-0.45, 0.4]],
    colors: ["#d0763a", "#8a4229"], eyes: [0.33, -0.08], nose: 0.6,
    more(p) { p.fillStyle = "#e6cdb6"; p.beginPath(); p.moveTo(-0.84, 0.02); p.quadraticCurveTo(-0.3, 0.02, 0, 0.42); p.quadraticCurveTo(0.3, 0.02, 0.84, 0.02); p.quadraticCurveTo(0.4, 0.5, 0, 0.78); p.quadraticCurveTo(-0.4, 0.5, -0.84, 0.02); p.fill(); p.fillStyle = "#6a3226"; for (const s of [-1, 1]) { p.beginPath(); p.moveTo(s * 0.7, -0.76); p.lineTo(s * 0.68, -0.46); p.lineTo(s * 0.5, -0.54); p.fill(); } },
  },
  owl: {
    points: [[-0.6, -0.98], [-0.25, -0.76], [0.25, -0.76], [0.6, -0.98], [0.64, -0.4], [0.74, 0.2], [0.5, 0.74], [0, 0.92], [-0.5, 0.74], [-0.74, 0.2], [-0.64, -0.4]],
    colors: ["#4f8f95", "#2d5570"], eyes: [0.27, -0.34], nose: null, big: 0.23,
    more(p) { p.fillStyle = "#8fc0bd"; p.beginPath(); p.ellipse(0, 0.36, 0.4, 0.42, 0, 0, TAU); p.fill(); p.strokeStyle = "#2d5570"; p.lineWidth = 0.04; for (let y = 0; y < 3; y++) for (let x = -1; x <= 1; x++) { p.beginPath(); p.arc(x * 0.2 + (y % 2) * 0.1 - 0.05, 0.14 + y * 0.19, 0.08, 0.1 * PI, 0.9 * PI); p.stroke(); } p.fillStyle = "#a8d2cc"; for (const s of [-1, 1]) dot(p, s * 0.27, -0.34, 0.3); p.fillStyle = "#e0a03c"; p.beginPath(); p.moveTo(-0.1, -0.2); p.lineTo(0.1, -0.2); p.lineTo(0, 0.02); p.fill(); },
  },
  whale: {
    points: [[-1, 0.1], [-0.86, -0.3], [-0.42, -0.5], [0.12, -0.42], [0.55, -0.12], [0.78, -0.3], [0.66, -0.66], [0.94, -0.56], [1.16, -0.74], [1.12, -0.32], [0.94, 0.06], [0.6, 0.4], [0.08, 0.56], [-0.5, 0.52], [-0.9, 0.4]],
    colors: ["#4a86c8", "#2a4f93"], side: [-0.62, 0.02], mouth: [-0.78, 0.17],
    more(p) { p.fillStyle = "#a9c8e6"; p.beginPath(); p.moveTo(-0.97, 0.24); p.bezierCurveTo(-0.5, 0.42, 0, 0.3, 0.4, 0.2); p.bezierCurveTo(0.3, 0.5, 0, 0.56, -0.2, 0.55); p.bezierCurveTo(-0.6, 0.54, -0.9, 0.44, -0.97, 0.24); p.fill(); p.fillStyle = "#386cae"; p.beginPath(); p.ellipse(-0.05, 0.26, 0.24, 0.11, 0.6, 0, TAU); p.fill(); },
  },
  duck: {
    points: [[-1, -0.36], [-0.72, -0.5], [-0.62, -0.8], [-0.3, -0.95], [-0.04, -0.7], [-0.1, -0.34], [0.3, -0.18], [0.7, -0.24], [1, -0.5], [0.96, 0.1], [0.6, 0.5], [0, 0.6], [-0.5, 0.46], [-0.64, 0.06], [-0.62, -0.26]],
    colors: ["#d3aa3c", "#94702a"], side: [-0.36, -0.62], mouth: null,
    more(p) { p.fillStyle = "#d8763a"; p.beginPath(); p.moveTo(-1, -0.36); p.quadraticCurveTo(-0.8, -0.54, -0.68, -0.5); p.quadraticCurveTo(-0.6, -0.34, -0.66, -0.26); p.quadraticCurveTo(-0.85, -0.26, -1, -0.36); p.fill(); p.fillStyle = "#b98f33"; p.beginPath(); p.ellipse(0.2, 0.12, 0.42, 0.23, 0.12, 0, TAU); p.fill(); },
  },
};

/** The same number of stars for every digit, so one can turn into the next. A place that's used twice is one star. */
const STARS = {
  0: [[0, -0.5], [-0.2, -0.38], [-0.27, -0.1], [-0.27, 0.2], [-0.16, 0.44], [0, 0.5], [0.16, 0.44], [0.27, 0.2], [0.27, -0.1], [0.2, -0.38], [0, -0.5]],
  1: [[-0.18, -0.32], [-0.18, -0.32], [-0.06, -0.41], [0.05, -0.5], [0.05, -0.5], [0.05, -0.17], [0.05, -0.17], [0.05, 0.17], [0.05, 0.17], [0.05, 0.5], [0.05, 0.5]],
  2: [[-0.26, -0.28], [-0.2, -0.43], [0, -0.5], [0.2, -0.43], [0.27, -0.24], [0.18, -0.02], [-0.04, 0.23], [-0.27, 0.5], [-0.27, 0.5], [0, 0.5], [0.28, 0.5]],
  3: [[-0.25, -0.38], [-0.04, -0.5], [0.18, -0.43], [0.24, -0.24], [0.14, -0.08], [-0.06, -0.02], [0.17, 0.05], [0.28, 0.24], [0.19, 0.43], [-0.04, 0.5], [-0.27, 0.38]],
  4: [[0.12, 0.5], [0.12, 0.2], [0.12, -0.15], [0.12, -0.5], [0.12, -0.5], [-0.02, -0.27], [-0.16, -0.03], [-0.3, 0.2], [-0.3, 0.2], [0.12, 0.2], [0.3, 0.2]],
  5: [[0.24, -0.5], [0, -0.5], [-0.2, -0.5], [-0.2, -0.5], [-0.23, -0.07], [0, -0.13], [0.2, -0.04], [0.28, 0.17], [0.19, 0.4], [-0.04, 0.5], [-0.27, 0.38]],
  6: [[0.17, -0.48], [-0.05, -0.36], [-0.21, -0.12], [-0.27, 0.18], [-0.19, 0.41], [0, 0.5], [0.19, 0.41], [0.27, 0.2], [0.17, 0], [-0.05, -0.05], [-0.27, 0.18]],
  7: [[-0.27, -0.5], [-0.27, -0.5], [0, -0.5], [0.27, -0.5], [0.27, -0.5], [0.15, -0.27], [0.15, -0.27], [0.03, 0], [0.03, 0], [-0.05, 0.25], [-0.08, 0.5]],
  8: [[0, -0.02], [-0.2, -0.17], [-0.19, -0.4], [0, -0.5], [0.19, -0.4], [0.2, -0.17], [0, -0.02], [-0.27, 0.22], [0, 0.5], [0.27, 0.22], [0, -0.02]],
  9: [[-0.17, 0.48], [0.05, 0.36], [0.21, 0.12], [0.27, -0.18], [0.19, -0.41], [0, -0.5], [-0.19, -0.41], [-0.27, -0.2], [-0.17, 0], [0.05, 0.05], [0.27, -0.18]],
};

export class Sky extends Scene {
  constructor(stage) {
    super(stage);
    this.stars = Array.from({ length: 150 }, (_, i) => ({ x: stage.random(), y: stage.random(), deep: 0.35 + stage.random() * 0.65, big: i % 9 === 0, beat: this.some(0, TAU), kind: i % 3 }));
    this.comets = new Pool(14, () => ({ ...speck(), dust: 0 }));
    this.dust = new Pool(230, speck);
    this.flies = Array.from({ length: 9 }, () => ({ x: this.some(0, stage.w), y: 0, beat: this.some(0, TAU), up: this.some(20, 150) }));
    this.soon = 6;
    const kinds = Object.keys(ANIMALS).sort(() => stage.random() - 0.5);
    this.later = kinds.slice(3);
    const spots = stage.random() < 0.5 ? [[0.24, 0.2], [0.76, 0.42], [0.3, 0.74], [0.78, 0.72]] : [[0.76, 0.2], [0.24, 0.45], [0.7, 0.74], [0.25, 0.72]];
    this.bodies = [...kinds.slice(0, 3), "moon"].map((kind, i) => ({
      kind, x: spots[i][0] * stage.w, y: spots[i][1] * stage.h, vx: 0, vy: 0, r: kind === "moon" ? 108 : 132,
      way: this.some(0, TAU), awake: 0, lit: 0, hop: 0, vh: 0, wiggle: 0, seen: 0, stay: this.some(150, 420), beat: this.some(0, TAU), hide: 0,
    }));
    this.shown = [];  // one per character: where its stars are now
    this.resize();
  }
  resize() {
    const { w, h } = this.stage;
    this.ground = h - min(210, h * 0.17);
    for (const b of this.bodies) { b.x = clamp(b.x, b.r, w - b.r); b.y = clamp(b.y, b.r, this.ground - b.r); }
  }
  tell(text) {
    this.text = text;
    const places = layOut(text, 184, 96);
    this.shown.length = text.length;
    for (let i = 0; i < text.length; i++) {
      const old = this.shown[i];
      const goal = text[i] === ":" ? [[0, -0.2], [0, 0.2]] : STARS[text[i]];
      if (old && old.char === text[i]) { old.goalX = places[i]; continue; }
      // The stars of the old number go and stand somewhere else.
      this.shown[i] = {
        char: text[i], goal, goalX: places[i], x: old?.x ?? places[i], late: 0,
        at: goal.map((p, k) => (old && old.at.length === goal.length ? old.at[k] : [p[0] + this.some(-0.5, 0.5), p[1] + this.some(-0.8, 0.8)])),
        double: goal.map((p, k) => goal.findIndex((q) => q[0] === p[0] && q[1] === p[1]) < k),
      };
    }
  }
  middle() {
    const { w } = this.stage;
    const [low, high] = [330, this.ground - 190];
    return [w / 2 + max(0, w / 2 - 452) * sway(this.t / 397), mix(low, max(low, high), (sway(this.t / 541 + 0.1) + 1) / 2)];
  }
  comet(x, y, angle, speed) {
    Object.assign(this.comets.take(), { x, y, vx: cos(angle) * speed, vy: sin(angle) * speed, age: 0, life: this.some(1, 1.5) * (this.stage.calm ? 1.6 : 1), dust: 0 });
  }
  sprinkle(x, y, count, speed, life = 1.6) {
    for (let i = 0; i < count; i++) {
      const a = this.some(0, TAU), v = this.some(0.15, 1) * speed;
      Object.assign(this.dust.take(), { x, y, vx: cos(a) * v, vy: sin(a) * v, r: this.some(8, 24), age: 0, life: this.some(0.5, 1) * life, kind: floor(this.some(0, 3)), turn: this.some(0, TAU) });
    }
  }
  poke(x, y) {
    const across = x < this.stage.w / 2 ? 1 : -1;
    for (let i = 0; i < (this.stage.calm ? 1 : 3); i++) this.comet(x, y, across > 0 ? this.some(-0.9, 0.9) : PI + this.some(-0.9, 0.9), this.some(620, 980));
    this.sprinkle(x, y, 16, 260);
    for (const b of this.bodies) {
      if (hypot(b.x - x, b.y - b.hop - y) > b.r * 1.15) continue;
      b.awake = 9;
      b.vh = this.stage.calm ? 60 : 380;
      b.wiggle = 1;
      this.sprinkle(b.x, b.y, 18, 420, 2);
    }
  }
  drag(x, y, far) {
    // Stars stay behind for a while where a finger has been, so you can draw with them.
    for (let i = 0; i < min(4, 1 + floor(far / 26)); i++) {
      Object.assign(this.dust.take(), { x: x + this.some(-13, 13), y: y + this.some(-13, 13), vx: this.some(-5, 5), vy: this.some(-2, 9), r: this.some(12, 30), age: 0, life: this.some(3, 6), kind: floor(this.some(0, 3)), turn: this.some(0, TAU) });
    }
  }
  step(dt) {
    super.step(dt);
    const { w, calm } = this.stage;
    for (const s of this.stars) { s.x -= (dt * 2.6 * s.deep) / w; if (s.x < -0.02) s.x += 1.04; }

    this.soon -= dt;
    if (this.soon < 0) { this.soon = this.some(9, 26); this.comet(this.some(0.1, 0.9) * w, this.some(60, 500), this.some(0.2, 0.7) + (this.stage.random() < 0.5 ? 0 : PI / 2), this.some(500, 800)); }
    for (const m of this.comets.all) {
      if (m.age >= m.life) continue;
      m.age += dt;
      m.vy += 90 * dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.dust += dt;
      if (m.dust > 0.045) { m.dust = 0; this.sprinkle(m.x, m.y, 1, 26, 1.8); }
    }
    for (const d of this.dust.all) {
      if (d.age >= d.life) continue;
      d.age += dt;
      d.vx -= d.vx * ease(dt, 1.5);
      d.vy -= (d.vy - 5) * ease(dt, 1.5);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
    for (const f of this.flies) {
      f.beat += dt;
      f.x += (cos(f.beat * 0.31) * 16 + cos(f.beat * 1.7) * 9) * dt;
      f.x = clamp(f.x, 10, w - 10);
      f.y = this.ground + 90 - f.up - sin(f.beat * 0.7) * 24;
    }

    const [mx, my] = this.middle();
    for (const b of this.bodies) {
      // They wander, and make way for the time and for each other.
      b.way += this.some(-1, 1) * dt * 0.8;
      let [gx, gy] = [cos(b.way) * 9, sin(b.way) * 7];
      if (this.text) {
        const [ox, oy] = [b.r + 425 - abs(b.x - mx), b.r + 175 - abs(b.y - my)];
        if (ox > 0 && oy > 0) {
          if (ox < oy) gx += (b.x > mx ? 1 : -1) * (12 + ox * 0.5);
          else gy += (b.y > my ? 1 : -1) * (12 + oy * 0.5);
        }
        // Too close to read the numbers: step back until there's room again.
        const over = max(0, min(ox - 30, oy - 55)) / 110;
        b.hide += (clamp(over, 0, 0.88) - b.hide) * ease(dt, 1.2);
      } else b.hide = 0;
      for (const o of this.bodies) {
        if (o === b) continue;
        const [dx, dy] = [b.x - o.x, b.y - o.y];
        const far = hypot(dx, dy) || 1, close = b.r + o.r + 20 - far;
        if (close > 0) { gx += (dx / far) * close * 0.9; gy += (dy / far) * close * 0.9; }
      }
      const edge = b.r * 1.05;
      const [low, high] = [b.r + 60, this.ground - b.r];
      if (b.x < edge) { gx += (edge - b.x) + 6; b.way = this.some(-1, 1); }
      if (b.x > w - edge) { gx -= (b.x - w + edge) + 6; b.way = PI + this.some(-1, 1); }
      if (b.y < low) gy += (low - b.y) + 6;
      if (b.y > high) gy -= (b.y - high) + 6;
      b.vx += (clamp(gx, -60, 60) - b.vx) * ease(dt, 0.8);
      b.vy += (clamp(gy, -60, 60) - b.vy) * ease(dt, 0.8);
      b.x = clamp(b.x + b.vx * dt, b.r * 0.8, w - b.r * 0.8);
      b.y = clamp(b.y + b.vy * dt, b.r, this.ground - b.r * 0.6);
      b.awake = max(0, b.awake - dt);
      b.lit += ((b.awake > 0 ? 1 : 0) - b.lit) * ease(dt, b.awake > 0 ? 9 : 0.9);
      b.vh -= 900 * dt * (calm ? 0.2 : 1);
      b.hop += b.vh * dt;
      if (b.hop < 0) { b.hop = 0; b.vh = 0; }
      b.wiggle = max(0, b.wiggle - dt * 0.6);
      b.beat += dt;
      if (b.kind === "moon") { b.seen = min(1, b.seen + dt * 0.4); continue; }
      // After a few minutes, another animal comes to sleep here.
      b.stay -= dt;
      if (b.stay > 0) b.seen = min(1, b.seen + dt * 0.3);
      else if (b.awake <= 0) b.seen -= dt * 0.25;
      if (b.seen <= 0) {
        this.later.push(b.kind);
        b.kind = this.later.shift();
        b.stay = this.some(180, 420);
        b.seen = 0;
      }
    }
    for (const one of this.shown) {
      one.x += (one.goalX - one.x) * ease(dt, 1.6);
      one.late += dt;
      for (let k = 0; k < one.at.length; k++) {
        const pull = ease(dt, clamp((one.late - k * 0.09) * 3, 0, 2.6));
        one.at[k] === one.goal[k] && (one.at[k] = [...one.goal[k]]);
        one.at[k][0] += (one.goal[k][0] - one.at[k][0]) * pull;
        one.at[k][1] += (one.goal[k][1] - one.at[k][1]) * pull;
      }
    }
  }

  draw(c, sprites) {
    const { w, h } = this.stage;
    sprites.put(c, "night", [0, 0, w, h], (p) => this.night(p, w, h));
    for (const s of this.stars) {
      const light = 0.5 + 0.4 * sin(this.t * (0.5 + s.deep) + s.beat);
      const [x, y] = [s.x * w, s.y * this.ground * 0.98];
      if (s.big) { sprites.glow(c, TINTS[s.kind], x, y, 15, light); continue; }
      c.globalAlpha = light * s.deep;
      c.fillStyle = "#b9c8ee";
      const r = 1.6 + s.deep * 2;
      c.fillRect(x - r / 2, y - r / 2, r, r);
    }
    c.globalAlpha = 1;
    for (const b of this.bodies) this.body(c, sprites, b);
    if (this.text) this.time(c, sprites);
    sprites.put(c, "hills", [0, this.ground - 80, w, h - this.ground + 80], (p) => this.hills(p, w, h));

    c.globalCompositeOperation = "lighter";
    for (const f of this.flies) sprites.glow(c, "215,225,110", f.x, f.y, 17, max(0, sin(f.beat * 1.1)) * 0.8);
    for (const m of this.comets.all) {
      if (m.age >= m.life) continue;
      const light = sin(PI * min(1, (m.age / m.life) * 0.86 + 0.14));
      const long = 90 + 250 * min(1, m.age * 3);
      c.save();
      c.translate(m.x, m.y);
      c.rotate(atan2(m.vy, m.vx));
      c.globalAlpha = light;
      c.scale(long / 100, 1);
      sprites.put(c, "tail", [-100, -12, 100, 24], (p) => {
        p.fillStyle = slope(p, -100, 0, 0, 0, "rgba(120,160,255,0)", "rgba(150,190,255,.25)", "rgba(230,240,255,.9)");
        p.beginPath(); p.moveTo(-100, 0); p.quadraticCurveTo(-30, -5, -2, -8); p.quadraticCurveTo(4, 0, -2, 8); p.quadraticCurveTo(-30, 5, -100, 0); p.fill();
      });
      c.restore();
      sprites.glow(c, "235,240,255", m.x, m.y, 34, light);
    }
    for (const d of this.dust.all) {
      if (d.age >= d.life) continue;
      const left = 1 - d.age / d.life;
      sprites.glow(c, TINTS[d.kind], d.x, d.y, d.r * (0.6 + 0.4 * left), min(1, left * 2.2) * (0.7 + 0.3 * sin(this.t * 7 + d.turn)));
    }
    c.globalCompositeOperation = "source-over";
    c.globalAlpha = 1;
  }
  night(p, w, h) {
    p.fillStyle = slope(p, 0, 0, 0, h, "#070a22", "#0c1034", "#171642", "#2a1d4c");
    p.fillRect(0, 0, w, h);
    // The Milky Way: many soft clouds along a line.
    for (let i = 0; i < 26; i++) {
      const t = i / 25, wave = sin(i * 12.9) * 0.5;
      const [x, y, r] = [w * (1.05 - t * 1.1) + wave * 130, h * (0.05 + t * 0.62) + sin(i * 7.7) * 90, 150 + 90 * abs(sin(i * 3.3))];
      p.fillStyle = bulge(p, x, y, r, i % 3 ? "rgba(90,100,190,.10)" : "rgba(150,90,180,.10)", "rgba(80,80,170,0)");
      p.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  hills(p, w, h) {
    const g = this.ground;
    p.fillStyle = "#15133a";
    p.beginPath(); p.moveTo(0, h); p.lineTo(0, g + 40); p.bezierCurveTo(w * 0.2, g - 60, w * 0.38, g + 10, w * 0.55, g + 40); p.bezierCurveTo(w * 0.72, g + 60, w * 0.85, g - 40, w, g - 10); p.lineTo(w, h); p.fill();
    p.fillStyle = "#0b0c26";
    p.beginPath(); p.moveTo(0, h); p.lineTo(0, g + 96); p.bezierCurveTo(w * 0.25, g + 110, w * 0.4, g + 40, w * 0.62, g + 66); p.bezierCurveTo(w * 0.8, g + 88, w * 0.9, g + 76, w, g + 50); p.lineTo(w, h); p.fill();
    for (const [x, y, s] of [[0.07, 104, 1], [0.13, 106, 0.7], [0.68, 80, 0.8], [0.88, 76, 1.1], [0.94, 70, 0.75]]) {
      for (let i = 0; i < 3; i++) { p.beginPath(); p.moveTo(x * w - (42 - i * 9) * s, g + y - i * 34 * s); p.lineTo(x * w, g + y - (62 + i * 34) * s); p.lineTo(x * w + (42 - i * 9) * s, g + y - i * 34 * s); p.fill(); }
    }
  }
  body(c, sprites, b) {
    const s = b.r;
    c.save();
    c.translate(b.x, b.y - b.hop);
    c.rotate(sin(b.beat * 0.4) * 0.07 + sin(b.wiggle * 26) * b.wiggle * 0.16);
    const seen = smooth(clamp(b.seen, 0, 1)) * (1 - b.hide);
    const breath = 1 + sin(b.beat * 1.3) * 0.014;
    c.scale(breath, breath);
    c.lineCap = "round";
    if (b.kind === "moon") this.moon(c, sprites, b, s, seen);
    else {
      const look = ANIMALS[b.kind];
      const box = [-1.3 * s, -1.3 * s, 2.6 * s, 2.4 * s];
      // Asleep it's only stars and lines. A touch paints the animal in.
      c.globalAlpha = seen * (0.13 + 0.79 * b.lit);
      sprites.put(c, `${b.kind}`, box, (p) => {
        p.scale(s, s);
        p.beginPath(); through(p, look.points);
        p.fillStyle = slope(p, 0, -1, 0, 0.9, ...look.colors); p.fill();
        look.more(p);
        p.fillStyle = "rgba(230,120,130,.35)";
        if (look.eyes) for (const side of [-1, 1]) dot(p, side * (look.eyes[0] + 0.2), look.eyes[1] + 0.2, 0.1);
      });
      c.globalAlpha = seen * 0.95;
      sprites.put(c, `${b.kind}stars`, box, (p) => {
        p.beginPath(); look.points.forEach(([x, y], i) => (i ? p.lineTo(x * s, y * s) : p.moveTo(x * s, y * s))); p.closePath();
        p.strokeStyle = "rgba(140,165,235,.7)"; p.lineWidth = 4; p.stroke();
        look.points.forEach(([x, y], i) => sprites.glow(p, TINTS[i % 3], x * s, y * s, i % 3 ? 16 : 25));
      });
      const lid = b.lit > 0.35 ? (sin(b.beat * 1.1) > 0.985 ? 1 : 0) : 1;
      const see = this.near(b.x, b.y, 900);
      const [lx, ly] = see ? [clamp((see.x - b.x) / 150, -1, 1), clamp((see.y - b.y) / 150, -1, 1)] : [0, 0.2];
      const ink = b.lit > 0.35 ? "#140f26" : "#a9b8e6";
      const size = (look.big ?? 0.15) * s;
      c.globalAlpha = seen;
      if (look.eyes) for (const side of [-1, 1]) eye(c, side * look.eyes[0] * s, look.eyes[1] * s, size, lx, ly, lid, "#e4e8f2", ink);
      else eye(c, look.side[0] * s, look.side[1] * s, size, lx, ly, lid, "#e4e8f2", ink);
      c.strokeStyle = c.fillStyle = ink;
      c.lineWidth = s * 0.04;
      if (look.nose) {
        c.beginPath(); c.ellipse(0, look.nose * s, s * 0.09, s * 0.065, 0, 0, TAU); c.fill();
        c.beginPath();
        c.arc(-s * 0.075, (look.nose + 0.08) * s, s * 0.075, 0.05 * PI, 0.95 * PI);
        c.moveTo(s * 0.15, (look.nose + 0.09) * s);
        c.arc(s * 0.075, (look.nose + 0.08) * s, s * 0.075, 0.05 * PI, 0.95 * PI);
        c.stroke();
      }
      if (look.mouth) { c.beginPath(); c.arc(look.mouth[0] * s, look.mouth[1] * s, s * 0.13, 0.1 * PI, 0.75 * PI); c.stroke(); }
    }
    c.restore();
    c.globalAlpha = 1;
  }
  moon(c, sprites, b, s, seen) {
    c.globalAlpha = seen * (0.86 + 0.14 * b.lit);
    sprites.glow(c, "150,150,190", 0, 0, s * 1.9, 0.3);
    sprites.put(c, "moon", [-1.5 * s, -1.6 * s, 3 * s, 2.8 * s], (p) => {
      p.scale(s, s);
      p.fillStyle = slope(p, -0.8, -0.8, 0.8, 0.8, "#cfc7a2", "#b5a988", "#7f7774"); dot(p, 0, 0, 0.94);
      p.fillStyle = "rgba(110,98,98,.26)";
      for (const [x, y, r] of [[-0.55, 0.42, 0.14], [0.62, 0.22, 0.1], [0.3, 0.68, 0.12], [-0.72, -0.05, 0.08]]) dot(p, x, y, r);
      p.fillStyle = "rgba(205,110,100,.32)"; dot(p, -0.5, 0.2, 0.14); dot(p, 0.5, 0.2, 0.14);
      // A nightcap, of course.
      p.fillStyle = slope(p, -0.8, -1, 0.9, -0.4, "#39508f", "#5470b4", "#2d3f78");
      p.beginPath(); p.moveTo(-0.86, -0.42); p.bezierCurveTo(-0.6, -1.25, 0.2, -1.6, 0.95, -1.1); p.bezierCurveTo(1.2, -0.95, 1.26, -0.6, 1.2, -0.4); p.bezierCurveTo(1.1, -0.72, 0.86, -0.82, 0.84, -0.42); p.quadraticCurveTo(0, -0.82, -0.86, -0.42); p.fill();
      p.save(); p.clip(); p.strokeStyle = "rgba(170,190,235,.4)"; p.lineWidth = 0.09; for (const x of [-0.45, 0, 0.45, 0.95]) { p.beginPath(); p.moveTo(x, -0.4); p.quadraticCurveTo(x + 0.02, -1, x + 0.4, -1.5); p.stroke(); } p.restore();
      p.strokeStyle = "#bfc6d8"; p.lineWidth = 0.2; p.beginPath(); p.moveTo(-0.84, -0.42); p.quadraticCurveTo(0, -0.84, 0.84, -0.42); p.stroke();
      p.fillStyle = "#bfc6d8"; dot(p, 1.2, -0.32, 0.17);
    });
    c.globalAlpha = seen;
    const up = b.lit > 0.35;
    eye(c, -s * 0.3, -s * 0.04, s * 0.15, 0, 0.1, up ? 0 : 1, "#efeadb", "#3a3040"); eye(c, s * 0.3, -s * 0.04, s * 0.15, 0, 0.1, up ? 0 : 1, "#efeadb", "#3a3040");
    c.beginPath();
    if (up) { c.fillStyle = "#6d3340"; c.arc(0, s * 0.24, s * 0.2, 0, PI); c.closePath(); c.fill(); }
    else { c.strokeStyle = "#3a3040"; c.lineWidth = s * 0.045; c.ellipse(0, s * 0.32, s * 0.06, s * (0.06 + 0.025 * sin(b.beat * 1.3)), 0, 0, TAU); c.stroke(); }
  }
  time(c, sprites) {
    const [x, y] = this.middle();
    const tall = 300;
    c.save();
    c.translate(x, y);
    c.rotate(sin(this.t * 0.11) * 0.035);
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    for (const one of this.shown) {
      if (one.char === ":") continue;
      one.at.forEach((p, k) => (k ? c.lineTo(one.x + p[0] * tall, p[1] * tall) : c.moveTo(one.x + p[0] * tall, p[1] * tall)));
    }
    c.strokeStyle = "rgba(8,10,36,.5)"; c.lineWidth = 40; c.stroke();
    c.strokeStyle = "rgba(110,150,255,.22)"; c.lineWidth = 26; c.stroke();
    c.strokeStyle = "#a9c1f5"; c.lineWidth = 9; c.stroke();
    for (const [i, one] of this.shown.entries()) {
      for (let k = 0; k < one.at.length; k++) {
        if (one.double[k] && one.late > 3) continue;
        const twinkle = 0.75 + 0.25 * sin(this.t * 1.7 + i * 2.1 + k * 1.3);
        sprites.glow(c, k % 2 ? "220,232,255" : "255,236,200", one.x + one.at[k][0] * tall, one.at[k][1] * tall, one.char === ":" ? 60 : 37, twinkle);
        if (one.char === ":") sprites.glow(c, "235,240,255", one.x + one.at[k][0] * tall, one.at[k][1] * tall, 30, 1);
      }
    }
    c.restore();
  }
}
const TINTS = ["200,215,255", "255,225,180", "190,235,245"];

// ------------------------------------------------------------------------------------------------------ Numbers on the bed

/** Where the face goes on each number, and the friends who jump when the clock is off. */
const FACES = {
  0: { eyes: [0, -0.46], mouth: [0, 0.48] }, 1: { gap: 22, eyes: [0.03, -0.36], mouth: [0.05, -0.1] }, 2: { eyes: [0.02, -0.46], mouth: [0.02, 0.48] },
  3: { eyes: [0.03, -0.46], mouth: [0.08, 0.47] }, 4: { gap: 23, eyes: [0.1, -0.3], mouth: [0.1, 0.18] }, 5: { eyes: [0.02, -0.5], mouth: [0.1, 0.45] },
  6: { eyes: [-0.06, -0.3], mouth: [0, 0.48] }, 7: { eyes: [0.02, -0.5], mouth: [0.02, 0.06] }, 8: { eyes: [0, -0.4], mouth: [0, 0.45] },
  9: { eyes: [0, -0.46], mouth: [0.17, 0.2] },
  a: { eyes: [0, 0.02], mouth: [0, 0.27] }, b: { eyes: [0, -0.02], mouth: [0, 0.24] }, c: { eyes: [0, 0.05], mouth: [0, 0.3] }, d: { eyes: [0, 0.02], mouth: [0, 0.27] },
};
const FRIENDS = {
  a: (c) => { for (let i = 0; i < 10; i++) { const [a, r] = [(i / 10) * TAU - PI / 2, i % 2 ? 0.21 : 0.46]; c[i ? "lineTo" : "moveTo"](cos(a) * r, 0.06 + sin(a) * r); } c.closePath(); },
  b: (c) => { c.moveTo(0, 0.44); c.bezierCurveTo(-0.55, 0.05, -0.3, -0.42, 0, -0.16); c.bezierCurveTo(0.3, -0.42, 0.55, 0.05, 0, 0.44); c.closePath(); },
  c: (c) => { c.moveTo(0, -0.44); c.bezierCurveTo(0.1, -0.15, 0.32, 0, 0.32, 0.2); c.bezierCurveTo(0.32, 0.55, -0.32, 0.55, -0.32, 0.2); c.bezierCurveTo(-0.32, 0, -0.1, -0.15, 0, -0.44); c.closePath(); },
  d: (c) => { c.moveTo(-0.28, -0.2); c.quadraticCurveTo(0, -0.34, 0.28, -0.2); c.quadraticCurveTo(0.36, 0.1, 0.28, 0.42); c.quadraticCurveTo(0, 0.52, -0.28, 0.42); c.quadraticCurveTo(-0.36, 0.1, -0.28, -0.2); c.closePath(); },
};
const SKINS = [["#d9705c", "#a8433f"], ["#d6a043", "#a06c24"], ["#4fae8c", "#2a7667"], ["#6f8fdc", "#4358a8"], ["#b379cc", "#774797"]];
const TALL = 226;      // of a number, without its thick line
const THICK = 78;
const BED = 940;

export class Bed extends Scene {
  constructor(stage) {
    super(stage);
    this.balls = new Pool(16, () => ({ ...speck(), spin: 0 }));
    this.fluff = new Pool(90, speck);
    this.zs = new Pool(12, speck);
    this.rings = new Pool(12, speck);
    this.dust = Array.from({ length: 46 }, () => ({ x: stage.random(), y: stage.random(), deep: this.some(0.3, 1), beat: this.some(0, TAU) }));
    this.energy = 1;    // 1 when somebody's playing, and slowly down to 0: then they fall asleep
    this.springs = Array.from({ length: 11 }, () => ({ y: 0, v: 0 }));
    this.jumpers = [];
    this.tilt = 0; this.tiltV = 0;
    this.x = stage.w / 2; this.y = stage.h / 2;
    this.sheep = [0, 1, 2].map((i) => ({ x: stage.w * (0.1 + i * 0.4), lane: i, y: 0, up: 0, vy: 0, beat: i * 2.1, spin: 0, glad: 0 }));
    this.place();
  }
  resize() { this.place(); }
  jumper(char, i, at) {
    return {
      char, next: char, skin: i, at, goal: at, y: this.some(0, 60), vy: 0, wait: this.some(0, 0.8), squash: 0, vs: 0, spin: 0, spun: 0,
      lean: 0, blink: this.some(1, 6), happy: 0, sleepy: 0, far: 0, z: this.some(1, 4), small: char === ":", beat: this.some(0, TAU), lookX: 0, lookY: 0, dream: this.some(15, 60),
    };
  }
  tell(text) {
    this.text = text;
    const chars = text || "abcd";
    const places = layOut(chars, 198, 84);
    const old = this.jumpers;
    // From the right, so 9:59 becomes 10:00 with a new number in front.
    this.jumpers = [...chars].map((char, i) => {
      const was = old[old.length - chars.length + i];
      // Every place has its own colour, whatever number stands there.
      const skin = char === ":" ? 4 : 3 - (chars.length - 1 - i) + (chars.includes(":") && i < chars.indexOf(":") ? 1 : 0);
      if (!was || was.small !== (char === ":")) return this.jumper(char, skin, places[i]);
      was.skin = skin;
      was.goal = places[i];
      if (was.next !== char) { was.next = char; this.leap(was, 560, 1); was.happy = 3; }
      return was;
    });
  }
  leap(j, speed, turns = 0) {
    const { calm } = this.stage;
    j.vy = max(j.vy, calm ? speed * 0.35 : speed);
    j.y = max(j.y, 1);
    if (turns && !calm && j.spin <= 0) { j.spin = 1; j.spun = turns * (this.stage.random() < 0.5 ? -1 : 1); }
    j.vs += 4;
    j.sleepy = 0;
  }
  place() {
    const { w, h } = this.stage;
    const [low, high] = [470, h - 200];
    this.x = w / 2 + max(0, w / 2 - BED / 2 - 12) * sway(this.t / 383);
    this.y = mix(low, max(low, high), (sway(this.t / 521 + 0.12) + 1) / 2) + sin(this.t * 0.5) * 8;
  }
  /** How high the mattress is at a distance from the middle of the bed. */
  top(x) {
    const at = clamp((x / BED + 0.5) * (this.springs.length - 1), 0, this.springs.length - 1.001);
    const i = floor(at);
    return mix(this.springs[i].y, this.springs[i + 1].y, smooth(at - i));
  }
  press(x, v) {
    this.springs.forEach((s, i) => {
      const far = abs((i / (this.springs.length - 1) - 0.5) * BED - x);
      if (far < 170) s.v += v * (1 - far / 170);
    });
    this.tiltV += (x / BED) * v * 0.0007;
  }
  poke(x, y) {
    const { calm } = this.stage;
    this.energy = 1;
    Object.assign(this.rings.take(), { x, y, age: 0, life: 0.7, kind: floor(this.some(0, 5)) });
    this.feathers(x, y, 5, 190);
    let hit = false;
    for (const j of this.jumpers) {
      const [jx, jy] = this.spot(j);
      const far = hypot(jx - x, jy - y);
      j.happy = max(j.happy, 2);
      if (far > (j.small ? 95 : 170)) { if (far < 420) this.leap(j, 330); continue; }
      hit = true;
      this.leap(j, 760, 1);
      j.happy = 4;
      this.feathers(jx, jy + 60, 12, 420);
    }
    for (const s of this.sheep) {
      if (hypot(s.x - x, s.y - s.up - y) > 125) continue;
      hit = true;
      s.vy = calm ? 120 : 620; s.spin = calm ? 0 : 1; s.glad = 4;
      this.feathers(s.x, s.y - s.up, 9, 300);
    }
    if (hit) return;
    // Anywhere else, a ball falls out of your finger.
    Object.assign(this.balls.take(), { x, y, vx: clamp((this.x - x) * 0.6, -260, 260) + this.some(-140, 140), vy: calm ? -60 : this.some(-460, -260), r: this.some(40, 66), age: 0, life: this.some(10, 14), kind: floor(this.some(0, 5)), turn: this.some(0, TAU), spin: this.some(-3, 3) });
    if (abs(x - this.x) < BED / 2 && y > this.y - 20 && y < this.y + 190) this.press(x - this.x, 700);
  }
  drag(x, y) {
    this.energy = 1;
    this.feathers(x, y, 1, 70);
    for (const j of this.jumpers) {
      const [jx, jy] = this.spot(j);
      if (hypot(jx - x, jy - y) < 150 && j.y < 12) { this.leap(j, 520); j.happy = 3; }
    }
  }
  spot(j) { return [this.x + j.at, this.y + this.top(j.at) - j.y - (j.small ? 90 : (TALL + THICK) / 2)]; }
  feathers(x, y, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = this.some(PI, TAU), v = this.some(0.3, 1) * speed;
      Object.assign(this.fluff.take(), { x, y, vx: cos(a) * v, vy: sin(a) * v, r: this.some(9, 19), age: 0, life: this.some(2.5, 5), turn: this.some(0, TAU), kind: floor(this.some(0, 3)) });
    }
  }
  step(dt) {
    super.step(dt);
    const { w, h, calm } = this.stage;
    for (const f of this.fingers) if (f.id !== null) this.energy = 1;
    this.energy = max(0, this.energy - dt / 110);
    this.place();
    for (const s of this.springs) { s.v += (-s.y * 260 - s.v * 9) * dt; s.y = clamp(s.y + s.v * dt, -40, 60); }
    this.tiltV += (-this.tilt * 40 - this.tiltV * 3) * dt;
    this.tilt = clamp(this.tilt + this.tiltV * dt, -0.05, 0.05);

    for (const [i, j] of this.jumpers.entries()) {
      j.at += (j.goal - j.at) * ease(dt, 3);
      j.beat += dt;
      j.happy = max(0, j.happy - dt);
      j.dream -= dt;
      const tired = clamp((0.32 - this.energy) * 6 - i * 0.18, 0, 1) * (j.happy > 0 ? 0 : 1);
      j.sleepy += (tired - j.sleepy) * ease(dt, j.happy > 0 ? 12 : 1);
      if (j.y > 0 || j.vy > 0) {
        j.vy -= (calm ? 420 : 1250) * dt;
        j.y += j.vy * dt;
        if (j.char !== j.next && (j.vy < 90 || calm)) {
          j.char = j.next;
          const [x, y] = this.spot(j);
          this.feathers(x, y, 14, 380);
        }
        if (j.y <= 0) {
          this.press(j.at, min(560, -j.vy * (j.small ? 0.35 : 0.75)));
          j.vs -= clamp(-j.vy / 90, 1.5, 7);
          j.y = j.vy = 0;
          j.wait = this.energy > 0.5 ? this.some(0.05, 0.35) : this.some(0.4, 2.6);
          j.far = this.some(-1, 1);
        }
      } else {
        j.char = j.next;
        j.wait -= dt;
        if (j.wait < 0 && j.sleepy < 0.3) this.leap(j, mix(170, 430, this.energy) * this.some(0.75, 1.15) * (j.small ? 0.8 : 1), this.energy > 0.7 && this.stage.random() < 0.035 ? 1 : 0);
        else if (j.dream < 0) { j.dream = this.some(25, 80); if (j.sleepy > 0.6) { j.vy = 150; j.y = 1; } } // a dream about jumping
      }
      j.y = min(j.y, 520);
      j.spin = max(0, j.spin - dt * 1.25);
      if (j.y === 0 && j.spin > 0) j.spin = max(0, j.spin - dt * 4);
      j.lean += ((j.y > 0 ? j.far * 0.12 : j.sleepy * (i % 2 ? 0.1 : -0.1)) - j.lean) * ease(dt, 5);
      j.vs += (-j.squash * 170 - j.vs * 9) * dt;
      j.squash = clamp(j.squash + j.vs * dt, -0.32, 0.26);
      j.blink = j.blink < -0.13 ? this.some(1.5, 6) : j.blink - dt;
      const [x, y] = this.spot(j);
      const see = this.near(x, y, 2000) ?? this.nearBall(x, y);
      const [lx, ly] = see ? [see.x - x, see.y - y] : [sin(j.beat * 0.4 + i) * 60, -j.vy * 0.1];
      const long = max(70, hypot(lx, ly));
      j.lookX += (lx / long - j.lookX) * ease(dt, 9);
      j.lookY += (ly / long - j.lookY) * ease(dt, 9);
      j.z -= dt;
      if (j.sleepy > 0.8 && !j.small && j.z < 0) {
        j.z = this.some(3, 7);
        Object.assign(this.zs.take(), { x: x + 40, y: y - 130, age: 0, life: 4, r: this.some(20, 34), turn: this.some(0, TAU) });
      }
    }

    for (const b of this.balls.all) {
      if (b.age >= b.life) continue;
      b.age += dt;
      b.vy += (calm ? 200 : 1100) * dt;
      const before = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += b.spin * dt;
      if (b.x < b.r) { b.x = b.r; b.vx = abs(b.vx) * 0.85; b.spin = -b.spin; }
      if (b.x > w - b.r) { b.x = w - b.r; b.vx = -abs(b.vx) * 0.85; b.spin = -b.spin; }
      if (b.y > h - b.r) { b.y = h - b.r; b.vy = -abs(b.vy) * 0.8; b.spin = b.vx / b.r; if (abs(b.vy) < 160) b.vy = -this.some(500, 900); }
      const over = b.x - this.x;
      if (abs(over) < BED / 2 && b.vy > 0) {
        const top = this.y + this.top(over) - b.r;
        if (before <= top + 30 && b.y > top) { this.press(over, min(420, b.vy * 0.5)); b.y = top; b.vy = -max(380, b.vy * 0.86); b.vx += this.some(-90, 90); b.spin = b.vx / b.r; }
      }
      for (const j of this.jumpers) {
        const [x, y] = this.spot(j);
        const near = (j.small ? 45 : 98) + b.r;
        const [dx, dy] = [b.x - x, b.y - y];
        const far = hypot(dx, dy) || 1;
        const into = (b.vx * dx + b.vy * dy) / far;
        if (far > near || into >= 0) continue;
        b.vx -= 1.8 * into * (dx / far);
        b.vy -= 1.8 * into * (dy / far);
        j.vs += 3;
        j.happy = max(j.happy, 1.5);
        if (j.y < 5) this.leap(j, 260);
      }
      b.vx = clamp(b.vx, -900, 900);
      b.vy = clamp(b.vy, -1300, 1300);
    }
    for (const f of this.fluff.all) {
      if (f.age >= f.life) continue;
      f.age += dt;
      f.vx += (sin(f.age * 2.4 + f.turn) * 46 - f.vx) * ease(dt, 2.2);
      f.vy += (62 - f.vy) * ease(dt, 2.2);
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
    // Sheep to count, for whoever can't sleep. They keep to where the bed isn't.
    for (const s of this.sheep) {
      s.beat += dt;
      s.x += (16 + s.lane * 5) * dt * (s.lane === 1 ? -1 : 1);
      if (s.x > w + 130) s.x = -120;
      if (s.x < -130) s.x = w + 120;
      const above = this.y - 420, below = h - this.y - 280;
      const spot = s.lane === 1 ? (above > 160 ? above * 0.45 : -160) : below > 170 ? h - below * (s.lane ? 0.3 : 0.68) : s.lane ? h + 160 : h - 70;
      s.y = s.y ? s.y + clamp((spot - s.y) * 0.5, -60, 60) * dt : spot;
      s.vy -= 1000 * dt * (calm ? 0.2 : 1);
      s.up += s.vy * dt;
      if (s.up < 0) { s.up = 0; s.vy = s.vy < -150 ? -s.vy * 0.45 : 0; }
      s.spin = max(0, s.spin - dt * 0.9);
      s.glad = max(0, s.glad - dt);
    }
    for (const z of this.zs.all) if (z.age < z.life) { z.age += dt; z.y -= 38 * dt; z.x += (14 + sin(z.age * 2 + z.turn) * 18) * dt; }
    for (const r of this.rings.all) if (r.age < r.life) r.age += dt;
    for (const d of this.dust) { d.y -= (dt * 7 * d.deep) / h; d.x += (dt * 3 * d.deep) / w; if (d.y < -0.02) d.y += 1.04; if (d.x > 1.02) d.x -= 1.04; }
  }
  nearBall(x, y) {
    let best = null, reach = 700;
    for (const b of this.balls.all) {
      if (b.age >= b.life) continue;
      const far = hypot(b.x - x, b.y - y);
      if (far < reach) { reach = far; best = b; }
    }
    return best;
  }

  draw(c, sprites) {
    const { w, h } = this.stage;
    sprites.put(c, "room", [0, 0, w, h], (p) => {
      p.fillStyle = slope(p, 0, 0, 0, h, "#0d0a24", "#17102f", "#1b1233", "#0f0b24"); p.fillRect(0, 0, w, h);
    });
    // Soft light goes along with the bed, and tiny stars float up past it: that's how you see it fly.
    sprites.glow(c, "74,48,120", this.x, this.y - 60, 760, 0.55);
    c.fillStyle = "#a79fd6";
    for (const d of this.dust) {
      c.globalAlpha = (0.25 + 0.25 * sin(this.t + d.beat)) * d.deep;
      const r = 3 + d.deep * 4;
      c.beginPath(); c.arc(d.x * w, d.y * h, r / 2, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;
    for (const s of this.sheep) this.lamb(c, sprites, s);
    this.bed(c, sprites);
    for (const j of this.jumpers) this.number(c, sprites, j);
    for (const b of this.balls.all) {
      if (b.age >= b.life) continue;
      const grow = min(1, b.age * 9 + 0.3) * min(1, (b.life - b.age) * 2.5);
      c.save();
      c.translate(b.x, b.y); c.rotate(b.turn); c.scale((b.r / 60) * grow, (b.r / 60) * grow);
      sprites.put(c, `ball${b.kind}`, [-62, -62, 124, 124], (p) => {
        const [light, dark] = SKINS[b.kind];
        p.fillStyle = "#c9c2d6"; dot(p, 0, 0, 60);
        p.save(); p.beginPath(); p.arc(0, 0, 60, 0, TAU); p.clip();
        for (let i = 0; i < 6; i += 2) { p.fillStyle = i ? light : dark; p.beginPath(); p.moveTo(0, -6); p.arc(0, 0, 70, (i / 6) * TAU, ((i + 1) / 6) * TAU); p.fill(); }
        p.fillStyle = bulge(p, -18, -20, 84, "rgba(255,255,255,.16)", "rgba(20,10,50,.08)", "rgba(20,10,50,.62)"); p.fillRect(-60, -60, 120, 120);
        p.restore();
        p.fillStyle = "#c9c2d6"; dot(p, 0, -4, 10);
      });
      c.restore();
    }
    for (const f of this.fluff.all) {
      if (f.age >= f.life) continue;
      c.save();
      c.globalAlpha = min(1, f.life - f.age) * 0.8;
      c.translate(f.x, f.y); c.rotate(sin(f.age * 2.4 + f.turn) * 0.9 + f.turn); c.scale(f.r / 16, f.r / 16);
      sprites.put(c, "feather", [-20, -9, 40, 18], (p) => {
        p.fillStyle = "#b8b2d2"; p.beginPath(); p.moveTo(-18, 0); p.bezierCurveTo(-8, -11, 12, -9, 18, -1); p.bezierCurveTo(12, 8, -8, 9, -18, 0); p.fill();
        p.strokeStyle = "#7f789f"; p.lineWidth = 1.4; p.beginPath(); p.moveTo(-19, 1); p.quadraticCurveTo(0, -3, 13, -1); p.stroke();
      });
      c.restore();
    }
    c.lineCap = c.lineJoin = "round";
    for (const z of this.zs.all) {
      if (z.age >= z.life) continue;
      const t = z.age / z.life, s = z.r * (0.6 + t * 0.6);
      c.globalAlpha = sin(PI * t) * 0.75;
      c.strokeStyle = "#a79fd6"; c.lineWidth = 7;
      c.beginPath(); c.moveTo(z.x - s / 2, z.y - s / 2); c.lineTo(z.x + s / 2, z.y - s / 2); c.lineTo(z.x - s / 2, z.y + s / 2); c.lineTo(z.x + s / 2, z.y + s / 2); c.stroke();
    }
    for (const r of this.rings.all) {
      if (r.age >= r.life) continue;
      const t = r.age / r.life;
      c.globalAlpha = 1 - t;
      c.strokeStyle = SKINS[r.kind][0]; c.lineWidth = 12 * (1 - t) + 1;
      c.beginPath(); for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, d = 34 + 110 * (1 - (1 - t) ** 2); c.moveTo(r.x + cos(a) * d * 0.72, r.y + sin(a) * d * 0.72); c.lineTo(r.x + cos(a) * d, r.y + sin(a) * d); } c.stroke();
    }
    c.globalAlpha = 1;
  }
  lamb(c, sprites, s) {
    const way = s.lane === 1 ? -1 : 1;
    c.save();
    c.translate(s.x, s.y - s.up + sin(s.beat * 0.9) * 12);
    c.scale(way * (0.8 + s.lane * 0.12), 0.8 + s.lane * 0.12);
    c.rotate(sin(s.beat * 0.7) * 0.07 - smooth(s.spin) * TAU);
    c.lineCap = "round"; c.strokeStyle = "#3d3556"; c.lineWidth = 11;
    c.beginPath();
    for (const [i, x] of [-34, -14, 16, 34].entries()) { c.moveTo(x, 30); c.lineTo(x + sin(s.beat * (s.glad ? 11 : 2.2) + i * 1.6) * 11, 64); }
    c.stroke();
    sprites.put(c, "sheep", [-92, -72, 200, 130], (p) => {
      p.fillStyle = slope(p, 0, -62, 0, 50, "#8f88ae", "#625b85");
      for (const [x, y, r] of [[-46, 4, 34], [-26, -24, 32], [8, -30, 34], [38, -14, 32], [42, 14, 28], [8, 20, 34], [-26, 22, 32], [-74, -4, 13]]) dot(p, x, y, r);
      p.fillStyle = "#3d3556"; p.beginPath(); p.ellipse(68, -14, 27, 23, 0.25, 0, TAU); p.fill();
      p.beginPath(); p.ellipse(44, -26, 17, 8, -0.5, 0, TAU); p.fill();
      p.fillStyle = "#8f88ae"; dot(p, 60, -38, 14); dot(p, 74, -36, 10);
    });
    const lid = s.glad > 0 ? 0 : 1;
    eye(c, 68, -17, 9, 0.4, 0, lid, "#dfe9ee", lid ? "#b8b2d2" : "#10131f"); eye(c, 86, -15, 8, 0.4, 0, lid, "#dfe9ee", lid ? "#b8b2d2" : "#10131f");
    c.restore();
  }
  bed(c, sprites) {
    c.save();
    c.translate(this.x, this.y);
    c.rotate(this.tilt);
    const half = BED / 2;
    sprites.put(c, "cloud", [-half - 10, 80, BED + 20, 190], (p) => {
      p.fillStyle = slope(p, 0, 90, 0, 260, "#3b3563", "#221c44");
      for (const [x, y, r] of [[-392, 150, 52], [-300, 176, 70], [-190, 160, 58], [-95, 190, 76], [30, 168, 62], [130, 186, 80], [250, 162, 60], [335, 178, 66], [410, 146, 46]]) dot(p, x, y, r);
    });
    sprites.put(c, "frame", [-half - 4, -190, BED + 8, 360], (p) => {
      p.fillStyle = slope(p, 0, -180, 0, 160, "#6b4a52", "#46303f");
      p.strokeStyle = p.fillStyle;
      p.lineWidth = 34;
      p.beginPath(); p.moveTo(-half + 17, -133); p.lineTo(-half + 17, 133); p.moveTo(half - 17, -29); p.lineTo(half - 17, 133); p.moveTo(-half + 17, 101); p.lineTo(half - 17, 101); p.stroke();
      p.fillStyle = "#8a6358"; dot(p, -half + 17, -160, 23); dot(p, half - 17, -56, 21);
    });
    // The mattress and the blanket give way where somebody lands.
    const [from, to, parts] = [-half + 30, half - 30, 12];
    const edge = (x) => this.top(x) + 2;
    c.beginPath();
    c.moveTo(from, 96);
    c.lineTo(from, edge(from) + 14);
    for (let i = 0; i <= parts * 2; i++) { const x = mix(from, to, i / (parts * 2)); c.lineTo(x, edge(x)); }
    c.lineTo(to, 96);
    c.closePath();
    c.lineJoin = "round";
    c.lineWidth = 14;
    c.fillStyle = c.strokeStyle = "#8d86ad";
    c.stroke(); c.fill();
    const reach = to + 7 - from - 160;
    for (let i = 0; i < parts; i++) {
      const [x0, x1] = [from + 160 + (reach * i) / parts, from + 160 + (reach * (i + 1)) / parts];
      const [a, b] = [edge(x0) - 9, edge(x1) - 9];
      for (let row = 0; row < 2; row++) {
        c.fillStyle = QUILT[(i + row * 2) % QUILT.length];
        const [t0, t1] = row ? [0.5, 1] : [0, 0.5];
        const low = 132 + sin(i * 1.9) * 3;
        c.beginPath();
        c.moveTo(x0, mix(a, low, t0)); c.lineTo(x1 + 0.6, mix(b, low, t0)); c.lineTo(x1 + 0.6, mix(b, low, t1));
        if (row) c.quadraticCurveTo((x0 + x1) / 2, low + 22, x0, mix(a, low, t1)); else c.lineTo(x0, mix(a, low, t1));
        c.fill();
      }
    }
    // A pillow at the head of the bed.
    c.translate(-half + 112, edge(-half + 112) - 6);
    sprites.put(c, "pillow", [-90, -50, 180, 80], (p) => {
      p.fillStyle = slope(p, 0, -40, 0, 24, "#a59dc6", "#6f6896"); p.beginPath(); p.moveTo(-74, 18); p.quadraticCurveTo(-88, -40, -64, -34); p.quadraticCurveTo(0, -48, 64, -34); p.quadraticCurveTo(88, -40, 74, 18); p.quadraticCurveTo(0, 30, -74, 18); p.fill();
    });
    c.restore();
  }
  number(c, sprites, j) {
    const [x, y] = this.spot(j);
    const foot = (j.small ? 90 : (TALL + THICK) / 2);
    const [light, dark] = SKINS[j.skin % SKINS.length];
    const breath = j.sleepy * sin(j.beat * 1.5) * 0.02;
    const [wide, tall] = [1 - (j.squash + breath) * 0.7, 1 + j.squash + breath];
    c.save();
    // Standing, it grows from its feet. In the air it turns around its middle.
    c.translate(x, y + foot);
    c.scale(wide, tall);
    c.translate(0, -foot);
    c.rotate(j.lean + smooth(1 - j.spin) * TAU * (j.spin > 0 ? j.spun : 0));
    c.lineCap = "round";
    if (j.small) {
      // The two dots: one stands on the other's head.
      const gap = 26 + clamp(j.vy * 0.03, -4, 16);
      for (const up of [0, 1]) {
        c.save(); c.translate(0, up ? 18 - gap - 42 : 50);
        sprites.put(c, "dot", [-40, -40, 80, 80], (p) => { p.fillStyle = bulge(p, -10, -12, 52, light, light, dark); dot(p, 0, 0, 37); });
        eye(c, -12, -6, 11, j.lookX, j.lookY, j.sleepy > 0.5 || j.blink < 0 ? 1 : 0); eye(c, 12, -6, 11, j.lookX, j.lookY, j.sleepy > 0.5 || j.blink < 0 ? 1 : 0);
        c.restore();
      }
      c.restore();
      return;
    }
    const wave = j.y > 4 ? 1 : 0;
    const friend = !(j.char in GLYPHS);
    const side = friend ? 96 : 88;
    c.strokeStyle = dark;
    c.lineWidth = 13;
    c.beginPath();
    // Arms up when it's flying.
    for (const s of [-1, 1]) { c.moveTo(s * side * 0.8, 24); c.quadraticCurveTo(s * (side + 14), wave ? 6 : 40, s * (side + 16), wave ? -34 + sin(j.beat * 16) * 12 : 58 - j.happy * 8); }
    c.stroke();
    sprites.put(c, `number${j.char}${j.skin}`, [-150, -175, 300, 350], (p) => {
      p.beginPath(); p.save(); p.scale(friend ? 250 : TALL, friend ? 250 : TALL); (GLYPHS[j.char] ?? FRIENDS[j.char])(p); p.restore();
      const thick = friend ? 46 : THICK;
      p.strokeStyle = p.fillStyle = slope(p, 0, -140, 0, 150, light, light, dark);
      p.lineWidth = thick;
      if (friend) p.fill();
      p.stroke();
      // A shine along the upper left of the line makes it look like jelly.
      p.globalCompositeOperation = "source-atop";
      p.translate(-thick * 0.17, -thick * 0.2);
      p.strokeStyle = "rgba(255,240,225,.2)"; p.lineWidth = thick * 0.26; p.stroke();
    });
    // Feet, in front.
    c.fillStyle = dark;
    for (const s of [-1, 1]) { c.beginPath(); c.ellipse(s * 34 + (wave ? s * 10 : 0), foot - 6 + wave * 12, 25, 13, wave * s * 0.4, 0, TAU); c.fill(); }
    const face = FACES[j.char];
    const size = friend ? 250 : TALL;
    const [ex, ey] = [face.eyes[0] * size, face.eyes[1] * size];
    const lid = j.sleepy > 0.55 || j.blink < 0 ? 1 : j.sleepy;
    for (const s of [-1, 1]) eye(c, ex + s * (face.gap ?? 28), ey - 4, face.gap ? 24 : 27, j.lookX, j.lookY, lid);
    const [mx, my] = [face.mouth[0] * size, face.mouth[1] * size];
    c.fillStyle = c.strokeStyle = "#2a1026";
    c.lineWidth = 6;
    c.beginPath();
    if (j.sleepy > 0.55) { c.ellipse(mx, my, 6, 6 + 3 * sin(j.beat * 1.5), 0, 0, TAU); c.fill(); }
    else if (j.happy > 0 || j.y > 90) {
      c.arc(mx, my - 8, 20, 0, PI); c.closePath(); c.fill();
      c.fillStyle = "#d9707a"; c.beginPath(); c.ellipse(mx, my + 5, 9, 5, 0, 0, TAU); c.fill();
    } else { c.arc(mx, my - 10, 17, 0.12 * PI, 0.88 * PI); c.stroke(); }
    c.restore();
  }
}
const QUILT = ["#4a3a72", "#2f5a68", "#6b3d5c", "#5c5535", "#38467c"];

// ------------------------------------------------------------------------------------------------------ On the screen

export const SCENES = { aquarium: Aquarium, sky: Sky, bed: Bed };

/** So a new scene comes first each time it starts, but not when the screen is only turned around. */
const last = { at: Math.floor(Math.random() * 3), left: 0 };

/**
 * How many pixels to draw. The rest of the screen's own pixels are made up by stretching, which nobody sees from across a
 * room and which saves a slow tablet a good part of the work.
 */
export function pixels(width, height, ratio, most) {
  const scale = min(ratio, sqrt(most / max(1, width * height)));
  return [max(1, round(width * scale)), max(1, round(height * scale))];
}

export function mount(el, frame) {
  const { settings } = frame;
  const small = frame.example === true;
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  el.innerHTML = `<style>.dark { height: 100%; background: #000; } canvas { display: block; width: 100%; height: 100%; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }</style><div class="dark"><canvas role="img"></canvas></div>`;
  const canvas = el.querySelector("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const still = view.matchMedia("(prefers-reduced-motion: reduce)");

  const now = performance.now();
  const again = !small && now - last.left < 3000;
  if (!small && !again) last.at = (last.at + 1) % NAMES.length;
  const turns = new Turns(settings.scene, small ? 0 : last.at, small ? 20 : EVERY);

  const stage = { w: SHORT, h: SHORT, calm: still.matches, random: Math.random };
  let most = small ? 120_000 : 1_250_000;
  let sprites = null, scene = null;
  let asked = 0, drawn = 0, minute = -1, seen = true, over = false;
  let fade = small ? 1 : 0; // 0 is black, 1 is in full view
  let leaving = false;
  let opacity = "";
  let frames = 0, since = 0, slow = 0;

  const tell = () => {
    const at = new Date();
    minute = floor(at.getTime() / 60_000);
    const text = settings.clock === false ? "" : timeText(at, settings.hours);
    if (text !== scene.text || !scene.told) { scene.told = true; scene.tell(text); }
    canvas.setAttribute("aria-label", text || "Screensaver");
  };
  const open = () => {
    scene = new SCENES[turns.name](stage);
    sprites?.clear(); // each scene has its own pictures
    if (!small) last.at = turns.at;
    tell();
    for (let i = 0; i < 90; i++) scene.step(1 / 30); // so it has already begun when it comes into view
  };
  const fit = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const [w, h] = pixels(width, height, small ? 1 : view.devicePixelRatio || 1, most);
    if (sprites && canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    const scale = min(w, h) / SHORT;
    stage.w = w / scale;
    stage.h = h / scale;
    sprites?.clear();
    sprites = new Sprites(scale);
    if (scene) scene.resize(); else open();
    if (!asked && !over) paint();
  };
  const paint = () => {
    ctx.setTransform(sprites.scale, 0, 0, sprites.scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    scene.draw(ctx, sprites);
    // Fading, and being darker at night, is one number for the whole canvas.
    const next = (smooth(fade) * (small ? 1 : brightness(new Date()))).toFixed(3);
    if (next !== opacity) canvas.style.opacity = opacity = next;
  };

  const tick = (time) => {
    asked = view.requestAnimationFrame(tick);
    const gap = 1000 / (small || stage.calm ? 15 : 30);
    if (time - drawn < gap - 5 || !scene) return;
    const dt = clamp((time - drawn) / 1000, 0, 0.1); // after a hiccup it carries on, without a jump
    drawn = time;
    if (floor(Date.now() / 60_000) !== minute) tell();
    if (turns.step(dt)) leaving = true;
    fade = clamp(fade + (leaving ? -dt : dt) / (small ? 0.4 : 1.2), 0, 1);
    if (leaving && fade === 0) { leaving = false; open(); }
    // Small steps, so springs and bouncing stay calm however slow the screen is.
    const parts = Math.ceil(dt / 0.034);
    for (let i = 0; i < parts; i++) scene.step((dt / parts) * (stage.calm ? 0.4 : 1));
    paint();
    // A tablet that can't keep up gets fewer pixels, twice at most.
    if (small || stage.calm) return;
    frames++;
    if (time - since < 4000) return;
    const rate = (frames * 1000) / (time - since);
    slow = rate < 21 && time - since < 6000 ? slow + 1 : 0;
    frames = 0;
    since = time;
    if (slow >= 3 && most > 500_000) { slow = 0; most *= 0.6; fit(); }
  };
  const stop = () => { if (asked) view.cancelAnimationFrame(asked); asked = 0; };
  const go = () => {
    stop();
    if (over || doc.hidden || !seen) return;
    drawn = since = performance.now();
    frames = slow = 0;
    asked = view.requestAnimationFrame(tick);
  };

  // Fingers. The browser sends the same id until one is lifted.
  const at = (e) => {
    const box = canvas.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * stage.w, ((e.clientY - box.top) / box.height) * stage.h];
  };
  const down = (e) => { turns.touched(); scene?.touch(e.pointerId, ...at(e)); };
  const move = (e) => { if (e.buttons || e.pointerType === "touch") { turns.touched(); scene?.move(e.pointerId, ...at(e)); } };
  const lift = (e) => scene?.lift(e.pointerId);
  const menu = (e) => e.preventDefault(); // holding a finger down isn't asking for a menu
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("contextmenu", menu);
  // When the graphics chip starts again, as it may on a tablet that's on for weeks, every picture is gone: paint new ones.
  canvas.addEventListener("contextrestored", () => sprites?.clear());
  for (const name of ["pointerup", "pointercancel"]) view.addEventListener(name, lift);

  const calm = () => { stage.calm = still.matches; };
  still.addEventListener("change", calm);
  doc.addEventListener("visibilitychange", go);
  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);
  // In Settings, one that's scrolled away has nothing to do.
  const sight = new IntersectionObserver((all) => { const now = all[all.length - 1].isIntersecting; if (now !== seen) { seen = now; go(); } });
  sight.observe(canvas);
  fit();
  go();

  return () => {
    over = true;
    stop();
    sizes.disconnect();
    sight.disconnect();
    still.removeEventListener("change", calm);
    doc.removeEventListener("visibilitychange", go);
    for (const name of ["pointerup", "pointercancel"]) view.removeEventListener(name, lift);
    sprites?.clear();
    canvas.width = canvas.height = 0;
    scene = null;
    if (!small) last.left = performance.now();
  };
}
