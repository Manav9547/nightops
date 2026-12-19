// A pixel landscape in logical pixels, painted once per viewport size.
type Pen = CanvasRenderingContext2D;
const floor = Math.floor;
function randomSource() {
  let seed = 977;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function painter(c: Pen) {
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(floor(x), floor(y), floor(w), floor(h));
  };
  const line = (x: number, y: number, a: number, b: number, color: string) => {
    const steps = Math.max(Math.abs(a - x), Math.abs(b - y));
    for (let i = 0; i <= steps; i++)
      box(x + ((a - x) * i) / steps, y + ((b - y) * i) / steps, 1, 1, color);
  };
  const glow = (x: number, y: number, r: number, color: string) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  return { box, line, glow };
}
function sky(c: Pen) {
  const { box, glow, line } = painter(c),
    rnd = randomSource();
  const g = c.createLinearGradient(0, 0, 0, 150);
  ["#071027", "#10244b", "#1a5372", "#41a8ac", "#ffba86"].forEach((s, i) => {
    g.addColorStop(i / 4, s);
  });
  c.fillStyle = g;
  c.fillRect(0, 0, 840, 175);
  glow(589, 111, 168, "#83ffe184");
  // Vertical folds of light follow the same continuous aurora arc.
  for (let x = 0; x < 840; x++) {
    const arc = 47 + 17 * Math.sin(x / 55) + 12 * Math.cos(x / 33) + 5 * Math.sin(x / 15);
    const a = 0.35 + 0.22 * Math.sin(x / 26) + 0.16 * rnd();
    const grad = c.createLinearGradient(x, arc - 66, x, arc + 16);
    grad.addColorStop(0, "transparent");
    grad.addColorStop(0.68, "#09dbca55");
    grad.addColorStop(0.82, "#4bffc598");
    grad.addColorStop(1, "transparent");
    c.globalAlpha = a;
    c.fillStyle = grad;
    c.fillRect(x, 0, 1, 125);
  }
  c.globalAlpha = 1;
  for (let i = 0; i < 550; i++) {
    const x = rnd() * 840,
      y = rnd() * 100;
    box(x, y, 1, 1, "rgba(211,255,250," + rnd() * 0.85 + ")");
    if (i % 37 === 0) {
      box(x - 1, y, 3, 1, "#a1fcff");
      box(x, y - 1, 1, 3, "#a1fcff");
      glow(x, y, 6, "#72fff972");
    }
  }
  for (const [x, y] of [
    [430, 41],
    [790, 30],
    [612, 21],
  ]) {
    line(x, y, x + 17, y - 8, "#cafbff6e");
    box(x, y, 2, 1, "#faffff");
  }
  glow(575, 49, 68, "#7effe991");
  for (let y = -18; y <= 18; y++)
    for (let x = -18; x <= 18; x++) {
      if (x * x + y * y <= 315 && (x - 7) ** 2 + (y + 6) ** 2 > 250)
        box(575 + x, 46 + y, 1, 1, "#fffbd6");
    }
  for (let i = 0; i < 65; i++)
    box(310 + rnd() * 520, 70 + rnd() * 38, 3 + 36 * rnd(), 1 + rnd() * 2, "#a5ffeb26");
}
function mountains(c: Pen) {
  const { box } = painter(c),
    rnd = randomSource();
  for (const [layer, color] of ["#287288", "#1a5371", "#123956", "#092238"].entries()) {
    let jag = 0;
    for (let x = 0; x < 840; x++) {
      jag = jag * 0.89 + (rnd() - 0.5) * 3.3;
      const ridge =
        Math.abs(Math.sin(x / 48 + layer * 2)) * 22 + Math.abs(Math.sin(x / 21 - layer)) * 11;
      const y = 72 + layer * 14 + ridge + jag + Math.sin(x / 80 + layer) * 10;
      box(x, y, 1, 176 - y, color);
      if (layer < 2)
        box(x, y, 1, Math.max(1, (19 - ridge) * rnd() * 0.8), layer ? "#3f8094" : "#71b6bf");
      if (layer >= 2 && rnd() > 0.44) pine(c, x, y + 3, rnd() * 8 + 2, color);
    }
  }
}
function pine(c: Pen, x: number, y: number, h: number, color: string) {
  const { box } = painter(c);
  box(x, y - h, 1, h, color);
  for (let j = 2; j < h * 0.91; j++) {
    const r = floor((j * 0.16 + 1) * (1 - (j % 5) * 0.1));
    box(x - r, y - h + j, r * 2 + 1, 1, color);
  }
}
function lookout(c: Pen) {
  const { box, line, glow } = painter(c);
  const ink = "#061320",
    steel = "#163042",
    edge = "#486477",
    light = "#ffd18a";
  for (const x of [682, 712]) {
    box(x, 85, 4, 51, ink);
    box(x, 85, 1, 51, edge);
  }
  for (const y of [88, 108]) {
    line(684, y, 712, y + 20, ink);
    line(712, y, 684, y + 20, ink);
  }
  box(674, 84, 51, 4, ink);
  box(679, 64, 41, 20, steel);
  box(704, 64, 16, 20, ink);
  for (let i = 0; i < 6; i++) {
    const x = 682 + i * 6;
    box(x, 68, 5, 10, i < 4 ? "#ff934a" : "#b95c3b");
    box(x, 68, 5, 6, i < 4 ? light : "#ef9d55");
    box(x, 68, 5, 1, "#fff0bb");
  }
  for (let i = 0; i < 12; i++) box(672 + i * 5, 79, 1, 5, ink);
  box(672, 79, 56, 1, ink);
  box(672, 84, 56, 2, ink);
  for (let i = 0; i < 12; i++) box(674 + i * 2, 64 - i, 52 - 4 * i, 1, ink);
  line(674, 64, 697, 52, "#648593");
  box(671, 64, 57, 2, ink);
  box(710, 31, 1, 25, ink);
  box(708, 41, 5, 1, ink);
  box(715, 48, 1, 11, ink);
  line(710, 40, 702, 56, steel);
  line(710, 40, 719, 60, steel);
  box(709, 30, 3, 2, "#ff6a65");
  glow(710, 31, 9, "#ff483ebb");
  for (let i = 0; i < 11; i++) box(675 - i * 2, 87 + i * 2, 4, 1, ink);
  line(652, 102, 674, 80, ink);
  line(673, 85, 634, 110, ink);
  glow(694, 73, 30, "#ffab3a55");
}
export function drawHorizon(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const { box } = painter(c),
    rnd = randomSource();
  sky(c);
  mountains(c);
  lookout(c);
  for (let x = 0; x < 840; x++) {
    const y = 121 + Math.sin(x / 40) * 8 + Math.sin(x / 13) * 3 + rnd() * 2;
    box(x, y, 1, 175 - y, "#06121f");
    if (rnd() < 0.3 && (x < 649 || x > 726)) pine(c, x, y + 6, 7 + rnd() * 24, "#06121f");
  }
  for (let x = 0; x < 840; x += 2) {
    const y = 145 + 9 * Math.sin(x / 53);
    box(x, y, 2, 175 - y, "#060d17");
    if (rnd() < 0.35) pine(c, x, y + 8, 9 + rnd() * (x > 750 ? 87 : 34), "#060d17");
  }
  for (const [x, h] of [
    [801, 118],
    [816, 96],
    [773, 88],
    [476, 60],
    [455, 74],
    [309, 115],
    [352, 83],
    [623, 56],
  ])
    pine(c, x, 159, h, "#050d16");
}
