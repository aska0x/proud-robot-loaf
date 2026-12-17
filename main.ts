// One Image: A Friendly Robot Trying to Bake Bread
// A tiny flour-dusted kitchen robot proudly presents a hilariously
// lopsided sourdough loaf. Everything is drawn from scratch with a
// small vector rasterizer (supersampled 3x, then box-downscaled for
// smooth edges) and a hand-written PNG encoder. No dependencies,
// no network, no randomness: two runs are byte-identical.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const SIZE = 1024;
const SS = 3;
const W = SIZE * SS;
const H = SIZE * SS;

type RGB = [number, number, number];
type Fill = (x: number, y: number) => [number, number, number, number];
type Pt = [number, number];

const buf = new Uint8ClampedArray(W * H * 3);

function hex(s: string): RGB {
  return [
    parseInt(s.slice(1, 3), 16),
    parseInt(s.slice(3, 5), 16),
    parseInt(s.slice(5, 7), 16),
  ];
}
function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}
function solid(c: RGB, alpha = 1): Fill {
  return () => [c[0], c[1], c[2], alpha];
}
function vgrad(top: RGB, bottom: RGB, y0: number, y1: number, alpha = 1): Fill {
  return (_x, y) => {
    const c = mix(top, bottom, (y - y0) / (y1 - y0));
    return [c[0], c[1], c[2], alpha];
  };
}
function radial(
  cx: number, cy: number, r: number, inner: RGB, outer: RGB, alpha = 1,
): Fill {
  return (x, y) => {
    const d = Math.hypot(x - cx, y - cy) / r;
    const c = mix(inner, outer, d);
    return [c[0], c[1], c[2], alpha];
  };
}

function paintPixel(px: number, py: number, fill: Fill): void {
  if (px < 0 || py < 0 || px >= W || py >= H) return;
  const [r, g, b, a] = fill((px + 0.5) / SS, (py + 0.5) / SS);
  if (a <= 0) return;
  const i = (py * W + px) * 3;
  if (a >= 1) {
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b;
  } else {
    buf[i] = buf[i] * (1 - a) + r * a;
    buf[i + 1] = buf[i + 1] * (1 - a) + g * a;
    buf[i + 2] = buf[i + 2] * (1 - a) + b * a;
  }
}
function span(py: number, x0: number, x1: number, fill: Fill): void {
  const a = Math.max(0, Math.round(x0 * SS));
  const b = Math.min(W - 1, Math.round(x1 * SS));
  for (let px = a; px <= b; px++) paintPixel(px, py, fill);
}

// Scanline polygon fill (even-odd), points in 1024-space.
function poly(pts: Pt[], fill: Fill): void {
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const yStart = Math.max(0, Math.floor(minY * SS));
  const yEnd = Math.min(H - 1, Math.ceil(maxY * SS));
  const n = pts.length;
  for (let py = yStart; py <= yEnd; py++) {
    const y = (py + 0.5) / SS;
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % n];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) span(py, xs[i], xs[i + 1], fill);
  }
}
function rect(x: number, y: number, w: number, h: number, fill: Fill): void {
  poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill);
}
function ellipsePts(
  cx: number, cy: number, rx: number, ry: number, rotDeg = 0, seg = 72,
): Pt[] {
  const rot = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const pts: Pt[] = [];
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
    pts.push([cx + ex * cos - ey * sin, cy + ex * sin + ey * cos]);
  }
  return pts;
}
function ellipse(
  cx: number, cy: number, rx: number, ry: number, fill: Fill, rotDeg = 0,
): void {
  poly(ellipsePts(cx, cy, rx, ry, rotDeg), fill);
}
function circle(cx: number, cy: number, r: number, fill: Fill): void {
  ellipse(cx, cy, r, r, fill);
}
function rrectPts(
  cx: number, cy: number, w: number, h: number, r: number, rotDeg = 0,
): Pt[] {
  const rot = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const hw = w / 2 - r, hh = h / 2 - r;
  const corners: Array<[number, number, number]> = [
    [hw, -hh, -90], [hw, hh, 0], [-hw, hh, 90], [-hw, -hh, 180],
  ];
  const pts: Pt[] = [];
  for (const [ccx, ccy, start] of corners) {
    for (let i = 0; i <= 10; i++) {
      const t = ((start + (i / 10) * 90) * Math.PI) / 180;
      const ex = ccx + Math.cos(t) * r, ey = ccy + Math.sin(t) * r;
      pts.push([cx + ex * cos - ey * sin, cy + ex * sin + ey * cos]);
    }
  }
  return pts;
}
function rrect(
  cx: number, cy: number, w: number, h: number, r: number,
  fill: Fill, rotDeg = 0,
): void {
  poly(rrectPts(cx, cy, w, h, r, rotDeg), fill);
}
// Thick polyline with round joints and caps.
function stroke(pts: Pt[], width: number, fill: Fill): void {
  const half = width / 2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * half, ny = (dx / len) * half;
    poly(
      [[x1 + nx, y1 + ny], [x2 + nx, y2 + ny],
       [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]],
      fill,
    );
  }
  for (const [x, y] of pts) circle(x, y, half, fill);
}
function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, seg = 28): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] +
        3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] +
        3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}
// Closed smooth blob through control points (Catmull-Rom to Bezier).
function blob(pts: Pt[], fill: Fill): Pt[] {
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
    const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    const seg = cubic(p1, c1, c2, p2, 20);
    for (let j = 0; j < seg.length - 1; j++) out.push(seg[j]);
  }
  poly(out, fill);
  return out;
}
function blobOutline(pts: Pt[], width: number, fill: Fill): void {
  stroke([...pts, pts[0]], width, fill);
}
function arch(cx: number, top: number, w: number, bottom: number, fill: Fill): void {
  const pts: Pt[] = [[cx - w / 2, bottom], [cx - w / 2, top + w / 2]];
  for (let i = 0; i <= 40; i++) {
    const t = Math.PI - (i / 40) * Math.PI;
    pts.push([cx + Math.cos(t) * (w / 2), top + w / 2 - Math.sin(t) * (w / 2)]);
  }
  pts.push([cx + w / 2, bottom]);
  poly(pts, fill);
}
function star(cx: number, cy: number, r: number, fill: Fill): void {
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.22;
    pts.push([cx + Math.cos(t) * rad, cy + Math.sin(t) * rad]);
  }
  poly(pts, fill);
}
function heart(cx: number, cy: number, s: number, fill: Fill): void {
  const pts: Pt[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) -
      2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([cx + (x * s) / 16, cy - (y * s) / 16]);
  }
  poly(pts, fill);
}

// Palette
const cream = hex("#fff6e3");
const ink = hex("#4a3423");
const teal = hex("#2e8f86");
const tealDark = hex("#1d5f5c");
const tealDeep = hex("#173f3a");
const mint = hex("#d9f0e6");
const copper = hex("#d97b4a");
const gold = hex("#f2b25c");
const crustDark = hex("#8a4a1d");
const pink = hex("#f6a08e");
const wood = hex("#b97a45");
const woodDark = hex("#8a5630");

// ---------- background: warm kitchen wall + arched window halo ----------
rect(0, 0, SIZE, SIZE, vgrad(hex("#ffe3ba"), hex("#ffc98f"), 0, SIZE));
// faint wall dots outside the arch
for (let gy = 60; gy < 840; gy += 72) {
  for (let gx = 40; gx < SIZE; gx += 72) {
    const off = (gy / 72) % 2 === 0 ? 0 : 36;
    circle(gx + off, gy, 5, solid(hex("#eaa96e"), 0.28));
  }
}
arch(512, 58, 780, 872, solid(hex("#e58e52")));
arch(512, 78, 736, 872, vgrad(hex("#fff3d3"), hex("#ffe0ae"), 78, 872));
// window light + mullions
circle(512, 430, 330, radial(512, 430, 330, hex("#fffaf0"), hex("#ffe0ae"), 0.55));
stroke([[512, 96], [512, 300]], 10, solid(hex("#eebd8d"), 0.5));

// pendant lamps framing the scene
for (const lx of [104, 920]) {
  stroke([[lx, 0], [lx, 96]], 7, solid(ink, 0.75));
  circle(lx, 150, 66, radial(lx, 150, 66, hex("#fff2c4"), hex("#ffc98f"), 0.5));
  poly(
    [[lx - 52, 150], [lx - 26, 92], [lx + 26, 92], [lx + 52, 150]],
    vgrad(teal, tealDark, 92, 150),
  );
  circle(lx, 154, 17, solid(hex("#ffe9a8")));
}

// ---------- counter ----------
poly([[0, 862], [SIZE, 862], [SIZE, 934], [0, 934]],
  vgrad(hex("#d99a5b"), hex("#c07f42"), 862, 934));
rect(0, 934, SIZE, 90, vgrad(wood, woodDark, 934, SIZE));
for (const px of [170, 350, 530, 710, 890]) {
  stroke([[px, 940], [px - 14, SIZE]], 5, solid(woodDark, 0.45));
}
stroke([[0, 934], [SIZE, 934]], 6, solid(woodDark, 0.7));
// soft contact shadow under the robot
ellipse(400, 902, 250, 32, solid(hex("#7a4520"), 0.3));
ellipse(700, 910, 210, 24, solid(hex("#7a4520"), 0.16));

// ---------- robot legs: one planted, one stepping out with pride ----------
stroke([[318, 724], [308, 872]], 46, solid(tealDark));
stroke([[404, 728], [472, 832]], 46, solid(tealDark));
circle(404, 728, 27, solid(copper));
ellipse(300, 892, 66, 25, vgrad(copper, hex("#b85a30"), 868, 916), -4);
ellipse(508, 848, 62, 24, vgrad(copper, hex("#b85a30"), 824, 872), 22);
ellipse(280, 882, 26, 10, solid(cream, 0.35), -8);
ellipse(492, 838, 22, 9, solid(cream, 0.35), 18);

// ---------- body, chest out, leaning back from the loaf's weight ----------
rrect(366, 608, 306, 326, 102, solid(tealDeep, 0.18), -4); // soft edge
rrect(360, 600, 306, 326, 102, vgrad(hex("#3aa79b"), tealDark, 440, 764), -4);
// neck rings
rrect(356, 468, 96, 34, 16, solid(copper), -4);
stroke([[316, 468], [396, 462]], 6, solid(hex("#b85a30"), 0.8));
// apron, fully visible this time
blob(
  [[282, 514], [442, 502], [466, 646], [452, 752], [276, 758], [262, 632]],
  vgrad(hex("#fffaf0"), hex("#f3e2c4"), 502, 758),
);
stroke([[296, 510], [288, 456]], 20, solid(cream));
stroke([[428, 504], [440, 452]], 20, solid(cream));
// chest emblem + pocket
heart(362, 570, 32, solid(copper));
heart(353, 559, 12, solid(cream, 0.5));
rrect(362, 682, 118, 74, 18, solid(hex("#f7e8cb")), -2);
stroke([[306, 656], [418, 650]], 7, solid(hex("#d9bd8f"), 0.9));
// apron flour smears + a flour handprint
ellipse(316, 636, 40, 18, solid(hex("#ffffff"), 0.38), -18);
ellipse(420, 716, 34, 15, solid(hex("#ffffff"), 0.36), 14);
ellipse(428, 612, 17, 21, solid(hex("#ffffff"), 0.5), 16);
for (const [fx, fy] of [[410, 584], [428, 578], [446, 584]] as Pt[]) {
  ellipse(fx, fy, 7, 11, solid(hex("#ffffff"), 0.5), 10);
}

// ---------- arms: one akimbo with pride, one presenting the board ----------
stroke([[238, 548], [152, 642], [252, 700]], 54, solid(teal));
circle(152, 642, 33, solid(copper));
circle(152, 642, 14, solid(hex("#f4c48a")));
circle(258, 702, 37, vgrad(mint, hex("#b7ddcd"), 665, 739));
ellipse(258, 686, 25, 12, solid(hex("#ffffff"), 0.85), -12);
stroke([[486, 536], [548, 668], [646, 592]], 54, solid(teal));
circle(548, 668, 33, solid(copper));
circle(548, 668, 14, solid(hex("#f4c48a")));
stroke([[584, 622], [612, 646]], 8, solid(tealDark, 0.5)); // arm segment ring
ellipse(602, 628, 26, 13, solid(hex("#ffffff"), 0.6), -38); // flour on forearm

// ---------- head, chin up, gazing proudly at the loaf ----------
circle(188, 352, 38, vgrad(teal, tealDark, 314, 390));
circle(506, 336, 38, vgrad(teal, tealDark, 298, 374));
circle(188, 352, 17, solid(copper));
circle(506, 336, 17, solid(copper));
circle(188, 352, 7, solid(hex("#f4c48a")));
circle(506, 336, 7, solid(hex("#f4c48a")));
rrect(354, 356, 316, 258, 96, solid(tealDeep, 0.2), -5);
rrect(348, 348, 316, 258, 96, vgrad(hex("#eef8f1"), mint, 220, 478), -5);
// rivets on the head frame
for (const [rx, ry] of [[216, 268], [484, 244], [224, 438], [486, 420]] as Pt[]) {
  circle(rx, ry, 7, solid(copper, 0.85));
}
// face screen
rrect(348, 356, 254, 194, 80, vgrad(hex("#25665c"), tealDeep, 260, 454), -5);
ellipse(300, 310, 88, 32, solid(hex("#ffffff"), 0.14), -14); // screen sheen
// raised earnest brows
stroke(cubic([252, 296], [280, 275], [312, 273], [336, 289]), 11, solid(cream));
stroke(cubic([372, 285], [400, 265], [432, 265], [456, 283]), 11, solid(cream));
// big shining eyes glancing up-right at the loaf
ellipse(296, 345, 35, 47, solid(cream));
ellipse(414, 338, 35, 47, solid(cream));
circle(308, 330, 17, solid(tealDeep));
circle(426, 323, 17, solid(tealDeep));
circle(314, 322, 7, solid(hex("#ffffff")));
circle(432, 315, 7, solid(hex("#ffffff")));
circle(300, 346, 4, solid(hex("#ffffff"), 0.9));
circle(418, 339, 4, solid(hex("#ffffff"), 0.9));
// rosy cheeks
ellipse(254, 403, 30, 17, solid(pink, 0.85), -8);
ellipse(458, 394, 30, 17, solid(pink, 0.85), 8);
// proud open grin: dark mouth, cream teeth, pink tongue
blob(
  [[310, 402], [402, 396], [394, 442], [356, 458], [320, 440]],
  solid(hex("#0f2c28")),
);
blob([[318, 404], [394, 398], [390, 416], [324, 420]], solid(cream));
blob([[336, 438], [380, 434], [370, 454], [348, 454]], solid(pink));
// flour dusting on the head frame
ellipse(232, 442, 26, 14, solid(hex("#ffffff"), 0.8), -20);
ellipse(478, 442, 20, 12, solid(hex("#ffffff"), 0.8), 18);
circle(262, 262, 10, solid(hex("#ffffff"), 0.85));
circle(452, 262, 8, solid(hex("#ffffff"), 0.8));

// ---------- chef hat, tilted, dusted with flour ----------
circle(262, 188, 62, vgrad(hex("#ffffff"), hex("#f0dfc2"), 126, 250));
circle(354, 146, 80, vgrad(hex("#ffffff"), hex("#f0dfc2"), 66, 226));
circle(444, 182, 60, vgrad(hex("#ffffff"), hex("#f0dfc2"), 122, 242));
ellipse(326, 112, 33, 17, solid(hex("#ffffff"), 0.9), -18);
rrect(352, 236, 262, 64, 29, vgrad(hex("#fffaf0"), hex("#ecd9b8"), 204, 268), -6);
stroke([[226, 254], [478, 230]], 7, solid(hex("#d9bd8f"), 0.8));
ellipse(286, 230, 33, 12, solid(hex("#ffffff"), 0.95), -8);
circle(410, 222, 12, solid(hex("#ffffff"), 0.95));
circle(364, 244, 8, solid(hex("#ffffff"), 0.9));

// ---------- wooden board, tipping toward the heavy side ----------
rrect(674, 584, 562, 50, 25, solid(woodDark), 7);
rrect(672, 570, 562, 50, 25, vgrad(hex("#e0aa6b"), wood, 545, 595), 7);
stroke([[420, 548], [924, 610]], 5, solid(woodDark, 0.35));

// ---------- THE LOAF: huge, golden, hilariously lopsided ----------
// The left side rears up in a proud peak; the right side gives up,
// slumping down and drooping over the end of the board.
const loafPts: Pt[] = [
  [448, 542], [424, 442], [462, 352], [558, 288], [668, 310],
  [778, 368], [872, 456], [894, 556], [846, 642], [724, 606],
  [562, 568], [484, 558],
];
const loafShape = blob(
  loafPts,
  (x, y) => {
    const d = Math.hypot(x - 570, y - 380) / 400;
    const c = mix(mix(hex("#f7c873"), gold, Math.min(1, d * 1.15)),
      crustDark, Math.max(0, (y - 480) / 150) * 0.7);
    return [c[0], c[1], c[2], 1];
  },
);
blobOutline(loafShape, 7, solid(hex("#6e3c16"), 0.45));
// drooping fold where the slump folds over itself
stroke(cubic([776, 452], [838, 492], [856, 548], [816, 596]), 12,
  solid(crustDark, 0.5));
stroke(cubic([764, 438], [828, 478], [848, 536], [808, 584]), 8,
  solid(hex("#f7c873"), 0.8));
// sourdough scoring slashes opening on the tall side
for (const [sx, sy, sr] of [[508, 402, 46], [598, 372, 52], [688, 402, 42]] as const) {
  ellipse(sx + 4, sy + 7, sr, 10, solid(crustDark, 0.55), -28);
  ellipse(sx, sy, sr, 10, vgrad(hex("#fbeecb"), hex("#eecf96"), sy - 10, sy + 10), -28);
  ellipse(sx - 6, sy - 2, sr * 0.5, 4, solid(hex("#ffffff"), 0.55), -28);
}
// crisp ear along the top peak
stroke(cubic([492, 346], [578, 296], [672, 308], [748, 356]), 13,
  solid(hex("#c97e35"), 0.9));
stroke(cubic([500, 338], [582, 290], [670, 302], [740, 348]), 6,
  solid(hex("#ffe1ae"), 0.9));
// flour dusting + faint baked spots
ellipse(590, 340, 84, 24, solid(hex("#ffffff"), 0.24), -4);
ellipse(770, 452, 58, 20, solid(hex("#ffffff"), 0.3), 18);
ellipse(486, 486, 46, 18, solid(hex("#ffffff"), 0.28), -20);
for (const [bx, by, br] of [
  [478, 522, 10], [640, 500, 12], [736, 532, 9], [556, 452, 8],
] as const) {
  circle(bx, by, br, solid(crustDark, 0.2));
}
ellipse(548, 410, 54, 26, solid(hex("#ffffff"), 0.26), -24); // sheen

// presenting hand in a red oven mitt under the board
ellipse(614, 586, 20, 30, vgrad(hex("#e2604d"), hex("#c24334"), 556, 616), 32);
circle(656, 606, 40, vgrad(hex("#e8705c"), hex("#c24334"), 566, 646));
stroke(cubic([626, 584], [652, 570], [684, 580], [694, 606]), 6,
  solid(hex("#ffd9c9"), 0.8));
ellipse(650, 592, 24, 11, solid(hex("#ffffff"), 0.75), -10); // flour on mitt

// ---------- steam, sparkles, flour puffs: the proud presentation ----------
// soft steam puffs rising off the crust
for (const [sx, sy, sr] of [
  [516, 258, 17], [504, 224, 13], [520, 196, 10],
  [816, 374, 16], [804, 342, 12], [818, 316, 9],
] as const) {
  circle(sx, sy, sr, solid(hex("#ffffff"), 0.42));
}
heart(884, 292, 27, solid(pink, 0.95));
heart(877, 285, 9, solid(cream, 0.7));
// wobble arcs by the drooping tip
stroke(cubic([918, 500], [942, 540], [942, 584], [920, 622]), 7,
  solid(gold, 0.75));
stroke(cubic([946, 486], [976, 536], [976, 596], [950, 640]), 7,
  solid(gold, 0.5));
star(946, 380, 36, solid(gold));
star(124, 296, 24, solid(gold));
star(928, 660, 24, solid(hex("#f7c873")));
star(120, 470, 24, solid(hex("#f7c873")));
star(760, 220, 20, solid(gold, 0.9));
// flour puffs drifting off the board
for (const [fx, fy, fr] of [
  [392, 612, 22], [428, 628, 15], [918, 646, 22], [884, 662, 15],
  [600, 700, 14], [760, 716, 13],
] as const) {
  circle(fx, fy, fr, solid(hex("#ffffff"), 0.5));
}
for (const [fx, fy] of [
  [452, 300], [806, 282], [954, 520], [108, 360], [700, 262],
] as Pt[]) {
  circle(fx, fy, 6, solid(hex("#ffffff"), 0.85));
}

// ---------- flour sack (front left) ----------
blob(
  [[78, 962], [82, 852], [128, 824], [206, 828], [232, 880], [228, 962]],
  vgrad(hex("#f7e8cb"), hex("#e3c491"), 824, 962),
);
rrect(156, 836, 138, 40, 18, vgrad(hex("#fffaf0"), hex("#ecd9b8"), 816, 856), -3);
ellipse(156, 820, 52, 18, solid(hex("#ffffff")));
ellipse(140, 812, 28, 12, solid(hex("#ffffff")));
// wheat emblem on the sack
stroke([[156, 946], [156, 878]], 7, solid(hex("#c98a3a")));
for (let i = 0; i < 4; i++) {
  const wy = 884 + i * 15;
  ellipse(138, wy, 17, 8, solid(gold), -38);
  ellipse(174, wy, 17, 8, solid(gold), 38);
}

// ---------- rolling pin (front right) ----------
stroke([[724, 958], [986, 912]], 19, solid(woodDark));
circle(724, 958, 13, solid(woodDark));
circle(986, 912, 13, solid(woodDark));
rrect(858, 934, 196, 48, 24, vgrad(hex("#eec088"), hex("#d99a5b"), 910, 958), -11);
ellipse(824, 922, 52, 12, solid(hex("#ffffff"), 0.6), -11);
ellipse(700, 912, 44, 12, solid(hex("#ffffff"), 0.45), -6); // spilled flour

// hanging utensils on the back wall, muted so the loaf keeps the focus
stroke([[806, 716], [806, 792]], 9, solid(tealDark, 0.45));
ellipse(806, 822, 26, 32, solid(teal, 0.45));
ellipse(806, 818, 16, 21, solid(hex("#ffe0ae"), 0.55));
stroke([[884, 716], [884, 772]], 9, solid(tealDark, 0.45));
for (const wx of [862, 884, 906]) {
  stroke(cubic([884, 772], [wx, 806], [wx, 836], [884, 856]), 6,
    solid(teal, 0.45));
}
// (a checked towel was tried here and removed: it read as a waffle)

// gentle vignette to finish
for (let py = 0; py < H; py += 2) {
  for (let px = 0; px < W; px += 2) {
    const x = px / SS, y = py / SS;
    const d = Math.hypot(x - 512, y - 500) / 760;
    if (d > 0.72) {
      const a = Math.min(0.16, (d - 0.72) * 0.4);
      paintPixel(px, py, solid(hex("#7a4520"), a));
      paintPixel(px + 1, py, solid(hex("#7a4520"), a));
      paintPixel(px, py + 1, solid(hex("#7a4520"), a));
      paintPixel(px + 1, py + 1, solid(hex("#7a4520"), a));
    }
  }
}

// ---------- downscale + PNG encode ----------
function downscale(): Uint8Array {
  const out = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * W + x * SS + dx) * 3;
          r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
        }
      }
      const o = (y * SIZE + x) * 3, n = SS * SS;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function encodePng(rgb: Uint8Array): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, SIZE);
  view.setUint32(4, SIZE);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const raw = new Uint8Array(SIZE * (1 + SIZE * 3));
  for (let y = 0; y < SIZE; y++) {
    raw[y * (1 + SIZE * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * SIZE * 3, (y + 1) * SIZE * 3),
      y * (1 + SIZE * 3) + 1);
  }
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const png = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { png.set(p, off); off += p.length; }
  return png;
}

const png = encodePng(downscale());
try {
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
} catch {
  mkdirSync("out", { recursive: true });
  writeFileSync("out/entry.png", png);
}
console.log(`entry.png ${SIZE}x${SIZE} ${png.length} bytes`);
