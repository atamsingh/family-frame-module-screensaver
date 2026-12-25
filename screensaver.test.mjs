// Runs the scenes without a screen. Run it with: node --test
import assert from "node:assert/strict";
import { test } from "node:test";
import { brightness, EVERY, layOut, NAMES, pixels, SCENES, Sprites, sway, timeText, Turns } from "./views.js";

const TALL = { w: 1000, h: 1778 }, WIDE = { w: 1778, h: 1000 }, PHONE = { w: 1000, h: 2165 }, SQUARE = { w: 1000, h: 1000 };

/** The same "random" numbers every time, so a test that fails keeps failing. */
function dice(seed = 7) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const open = (name, size = TALL, more = {}) => new SCENES[name]({ ...size, calm: false, random: dice(), ...more });
const run = (scene, seconds, dt = 1 / 30) => { for (let i = 0; i < seconds / dt; i++) scene.step(dt); };

/** Everything in a scene that has a place, with its room to the edges. */
function places(scene) {
  if (scene.fish) return [...scene.fish, ...scene.school, ...scene.jellies, ...scene.big.map((b) => ({ x: b.x, y: b.y, r: 200 })), { x: scene.crab.x, y: 500 }];
  if (scene.bodies) return scene.bodies.map((b) => ({ x: b.x, y: b.y, r: b.r * 0.75 }));
  return scene.jumpers.map((j) => { const [x, y] = scene.spot(j); return { x, y, r: j.y > 0 ? 0 : 60 }; });
}
/** How many numbers, texts and lists a scene holds in all, to see whether it grows. */
function weight(value, seen = new Set()) {
  if (typeof value === "string") return value.length;
  if (!value || typeof value !== "object" || seen.has(value)) return 1;
  seen.add(value);
  return Object.values(value).reduce((sum, v) => sum + weight(v, seen), 1);
}
const sane = (scene) => JSON.stringify(scene, (_, v) => { if (typeof v === "number") assert.ok(Number.isFinite(v), "a number went wrong"); return v; });

test("writes the time like the Clock module", () => {
  const at = (h, m) => new Date(2027, 0, 12, h, m);
  assert.equal(timeText(at(15, 4), "12"), "3:04");
  assert.equal(timeText(at(0, 0), "12"), "12:00");
  assert.equal(timeText(at(12, 30), "12"), "12:30");
  assert.equal(timeText(at(15, 4), "24"), "15:04");
  assert.equal(timeText(at(0, 5), "24"), "00:05");
  // "auto" is the habit of the screen's own language.
  assert.equal(timeText(at(15, 4), "auto", "en-US"), "3:04");
  assert.equal(timeText(at(15, 4), "auto", "en-GB"), "15:04");
  // Always digits we can draw, also where the screen writes others.
  assert.match(timeText(at(15, 4), "auto", "ar-EG"), /^\d{1,2}:\d\d$/);
  assert.match(timeText(at(15, 4), "24", "hi-IN-u-nu-deva"), /^15:04$/);
});

test("is darker at night, and gets there slowly", () => {
  const at = (h, m = 0) => brightness(new Date(2027, 0, 12, h, m));
  assert.equal(at(12), 1);
  assert.ok(Math.abs(at(23) - 0.7) < 1e-9 && Math.abs(at(3) - 0.7) < 1e-9);
  for (let m = 1; m < 1440; m++) assert.ok(Math.abs(at(0, m) - at(0, m - 1)) < 0.006, `a jump at minute ${m}`);
});

test("puts the characters of a time around the middle", () => {
  assert.deepEqual(layOut("10:42", 10, 4), [-17, -7, 0, 7, 17]);
  assert.deepEqual(layOut("9:41", 10, 4), [-12, -5, 2, 12]);
});

test("shows every scene in turn, and not under a finger", () => {
  const turns = new Turns("all", 2);
  const seen = [turns.name];
  for (let t = 0; t < EVERY * 3; t++) if (turns.step(1)) seen.push(turns.name);
  assert.deepEqual(seen, ["bed", "aquarium", "sky", "bed"]);

  for (let t = 0; t < EVERY + 100; t++) { turns.touched(); assert.equal(turns.step(1), false); }
  let waited = 0;
  while (!turns.step(1)) waited++;
  assert.ok(waited >= 28 && waited <= 31, `changed ${waited} seconds after the last touch`);
});

test("stays with a scene that was chosen", () => {
  for (const name of NAMES) {
    const turns = new Turns(name, 1);
    for (let t = 0; t < EVERY * 2; t += 10) assert.equal(turns.step(10), false);
    assert.equal(turns.name, name);
  }
  assert.equal(new Turns("something old").all, true);
});

test("is equally long everywhere on its way", () => {
  const counts = Array(10).fill(0);
  for (let i = 0; i < 100_000; i++) counts[Math.min(9, Math.floor((sway(i / 100_000) + 1) * 5))]++;
  assert.ok(Math.max(...counts) < 100_000 * 0.17, `waits somewhere: ${counts}`);
});

test("draws no more pixels than a slow tablet can take", () => {
  const [w, h] = pixels(1080, 1920, 1, 1_250_000);
  assert.ok(w * h <= 1_252_000 && Math.abs(w / h - 1080 / 1920) < 0.002);
  assert.deepEqual(pixels(375, 300, 1, 1_250_000), [375, 300]);
});

for (const name of NAMES) {
  for (const [shape, size] of Object.entries({ TALL, WIDE, PHONE, SQUARE })) {
    test(`${name}: everything stays on a ${shape.toLowerCase()} screen, also with fingers everywhere`, () => {
      const scene = open(name, size);
      const random = dice(3);
      scene.tell("10:42");
      for (let i = 0; i < 20_000; i++) {
        if (i > 8_000 && i % 17 === 0) scene.touch(i % 10, random() * size.w, random() * size.h);
        if (i > 8_000 && i % 5 === 0) scene.move(i % 10, random() * size.w, random() * size.h);
        if (i % 40 === 0) scene.lift(i % 10);
        if (i % 1800 === 0) scene.tell(timeText(new Date(2027, 0, 12, 9, i / 100), "12"));
        scene.step(1 / 30);
        for (const { x, y, r = 0 } of places(scene)) {
          assert.ok(x >= r && x <= size.w - r, `x ${x} at step ${i}`);
          assert.ok(y >= r - 400 * (name === "bed") && y <= size.h, `y ${y} at step ${i}`);
        }
      }
      sane(scene);
    });
  }

  test(`${name}: the time comes everywhere, and waits nowhere`, () => {
    const scene = open(name);
    scene.tell("10:42");
    const where = () => (name === "bed" ? [scene.x, scene.y] : scene.middle());
    const rows = new Map();
    let steps = 0;
    for (let t = 0; t < 4 * 3600; t += 1) {
      scene.t += 1;
      if (name === "bed") scene.place();
      const row = Math.floor(where()[1] / 100);
      rows.set(row, (rows.get(row) ?? 0) + 1);
      steps++;
    }
    assert.ok(rows.size >= 8, `only ${rows.size} rows`);
    for (const [row, count] of rows) assert.ok(count / steps < 0.25, `${count / steps} of the time in row ${row}`);
  });

  test(`${name}: nothing grows in 12 hours`, () => {
    const scene = open(name);
    const random = dice(5);
    const minute = (m) => timeText(new Date(2027, 0, 12, 18, m), "24");
    let first = 0, most = 0;
    for (let m = 0; m < 12 * 60; m++) {
      scene.tell(minute(m));
      // Somebody plays for a minute now and then, sometimes without ever lifting the finger properly.
      const playing = m % 45 === 5;
      for (let i = 0; i < 60 * 15; i++) {
        if (playing && i % 9 === 0) scene.touch(i % 13, random() * 1000, random() * 1778);
        if (playing && i % 30 === 0) scene.lift(i % 13);
        scene.step(1 / 15);
      }
      if (m === 60) first = weight(scene);
      if (m > 60) most = Math.max(most, weight(scene));
    }
    assert.ok(most < first * 1.1, `grew from ${first} to ${most}`);
    sane(scene);
  });

  test(`${name}: is told about ten fingers, and an eleventh does no harm`, () => {
    const scene = open(name);
    scene.tell("9:41");
    for (let id = 0; id < 11; id++) scene.touch(id, 80 * id + 50, 900);
    assert.equal(scene.fingers.filter((f) => f.id !== null).length, 10);
    run(scene, 1);
    for (let id = 0; id < 11; id++) scene.lift(id);
    assert.ok(scene.fingers.every((f) => f.id === null));
  });

  test(`${name}: turning the screen keeps everything on it`, () => {
    const scene = open(name, TALL);
    scene.tell("23:58");
    run(scene, 30);
    for (const size of [WIDE, TALL, PHONE, SQUARE]) {
      Object.assign(scene.stage, size);
      scene.resize();
      run(scene, 2);
      for (const { x, y } of places(scene)) assert.ok(x >= 0 && x <= size.w && y > -100 && y <= size.h, `${x}, ${y} on ${size.w}x${size.h}`);
    }
  });

  test(`${name}: draws in every state, and leaves the brush as it was`, () => {
    // A stand-in for a canvas that knows the names of everything we use, and counts what's put away.
    let depth = 0;
    const real = new Set("save restore translate scale rotate transform setTransform beginPath closePath moveTo lineTo quadraticCurveTo bezierCurveTo arc ellipse fill stroke clip fillRect drawImage createLinearGradient createRadialGradient".split(" "));
    const brush = (canvas) => new Proxy({ canvas }, {
      get: (kept, key) => {
        if (key in kept) return kept[key];
        assert.ok(real.has(key) || key === "globalAlpha", `a canvas has no ${String(key)}`);
        if (key === "globalAlpha") return 1;
        return (...args) => {
          for (const a of args) if (typeof a === "number") assert.ok(Number.isFinite(a), `${key}(${args})`);
          if (key === "save") depth++;
          if (key === "restore") depth--;
          return { addColorStop() {} };
        };
      },
    });
    globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; c.getContext = () => brush(c); return c; } };
    const sprites = new Sprites(1);
    const c = brush({});
    for (const text of ["10:42", "23:59", "00:00", "3:17", "8:56", ""]) {
      const scene = open(name);
      scene.tell(text);
      for (let i = 0; i < 400; i++) {
        if (i % 25 === 0) scene.touch(i % 3, (i * 37) % 1000, (i * 91) % 1778);
        if (i % 60 === 0) scene.lift(i % 3);
        scene.step(1 / 20);
        if (i % 4 === 0) scene.draw(c, sprites);
      }
      scene.energy = 0;
      run(scene, 60);
      scene.draw(c, sprites);
    }
    assert.equal(depth, 0);
    assert.ok(sprites.kept.size < 70, `${sprites.kept.size} pictures kept`);
    sprites.clear();
    assert.equal(sprites.kept.size, 0);
    delete globalThis.document;
  });
}

test("aquarium: fish turn around, some come to a finger and some swim off", () => {
  const scene = open("aquarium");
  scene.tell("9:41");
  const turned = new Set();
  const before = scene.fish.map((f) => f.face);
  for (let i = 0; i < 30 * 120; i++) {
    scene.step(1 / 30);
    scene.fish.forEach((f, k) => { if (Math.sign(f.face) !== Math.sign(before[k])) turned.add(k); });
  }
  assert.equal(turned.size, scene.fish.length);

  const far = (f) => Math.hypot(f.x - 500, f.y - 900);
  scene.touch(1, 500, 900);
  run(scene, 5);
  for (const f of scene.fish) assert.ok(f.curious ? far(f) < 230 : far(f) > 260, `${f.kind} is ${Math.round(far(f))} away`);
});

test("aquarium: a new minute is blown up again", () => {
  const scene = open("aquarium");
  scene.tell("9:41");
  run(scene, 5);
  scene.tell("9:42");
  run(scene, 0.1);
  assert.deepEqual(scene.big.map((b) => b.text), ["9", "42"]);
  assert.ok(scene.big[0].grown > 0.99 && scene.big[1].grown < 0.4);
  run(scene, 2);
  assert.ok(scene.big[1].grown > 0.98);
});

test("sky: an animal wakes up when it's touched, and falls asleep again", () => {
  const scene = open("sky");
  run(scene, 5);
  const animal = scene.bodies.find((b) => b.kind !== "moon");
  scene.touch(1, animal.x, animal.y);
  scene.lift(1);
  run(scene, 1);
  assert.ok(animal.lit > 0.9);
  run(scene, 20);
  assert.ok(animal.lit < 0.05);
});

test("sky: the stars of one time go and stand as the next", () => {
  const scene = open("sky");
  scene.tell("9:59");
  run(scene, 5);
  scene.tell("10:00");
  run(scene, 6);
  assert.equal(scene.shown.map((s) => s.char).join(""), "10:00");
  for (const one of scene.shown) one.at.forEach((p, k) => assert.ok(Math.hypot(p[0] - one.goal[k][0], p[1] - one.goal[k][1]) < 0.01));
});

test("bed: numbers change in the air, fall asleep when it's quiet, and wake up for a finger", () => {
  const scene = open("bed");
  scene.tell("9:59");
  run(scene, 3);
  scene.tell("10:00");
  run(scene, 3);
  assert.equal(scene.jumpers.map((j) => j.char).join(""), "10:00");
  run(scene, 180);
  assert.ok(scene.jumpers.every((j) => j.sleepy > 0.8), "somebody's still up");
  const [x, y] = scene.spot(scene.jumpers[0]);
  scene.touch(1, x, y);
  run(scene, 0.3);
  assert.ok(scene.jumpers[0].sleepy < 0.1 && scene.jumpers[0].y > 80);
});

test("less movement: everything is slower and nobody turns over", () => {
  for (const name of NAMES) {
    const scene = open(name, TALL, { calm: true });
    scene.tell("9:41");
    const random = dice(9);
    let turned = 0;
    for (let i = 0; i < 3000; i++) {
      if (i % 20 === 0) scene.touch(1, random() * 1000, random() * 1778);
      scene.step(0.4 / 15);
      turned += (scene.fish ?? []).filter((f) => f.roll).length + (scene.jumpers ?? []).filter((j) => j.spin).length;
    }
    assert.equal(turned, 0);
  }
});
