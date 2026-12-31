import type { Pt } from "./model.ts";
import type { Area, Draft } from "./vision.ts";

// Standard map style only. Measure colour on the original crop, before any
// project opacity, overlay or selection styling has been applied.
const fills = [
  [252, 214, 164],
  [247, 250, 191],
  [249, 178, 156],
  [233, 144, 160],
];
function roadFill(r: number, g: number, b: number) {
  return fills.some(
    ([a, c, d]) => (a - r) ** 2 + (c - g) ** 2 + (d - b) ** 2 <= 9 ** 2,
  );
}

// Closing connects both halves of a divided street across narrow labels.
function morph(
  src: Uint8Array,
  w: number,
  h: number,
  r: number,
  dilate: boolean,
) {
  for (const axis of [1, w]) {
    const dst = new Uint8Array(src.length);
    const size = axis === 1 ? w : h;
    for (let i = 0; i < src.length; i++) {
      const pos = axis === 1 ? i % w : Math.floor(i / w);
      let k = Math.max(-r, -pos);
      const end = Math.min(r, size - pos - 1);
      for (; k <= end; k++) if (src[i + k * axis] === Number(dilate)) break;
      dst[i] = Number(k <= end === dilate);
    }
    src = dst;
  }
  return src;
}

// Zhang–Suen thinning. The padded border is always empty.
function thin(mask: Uint8Array, offsets: number[]) {
  for (let pass = 0; pass < 48; pass++) {
    let changed = false;
    for (const phase of [0, 1]) {
      const drop: number[] = [];
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const u = mask[i + offsets[0]],
          r = mask[i + 1],
          d = mask[i + offsets[4]],
          l = mask[i - 1];
        if (phase ? u * l * (r + d) : r * d * (u + l)) continue;
        let edges = 0,
          n = 0,
          last = mask[i + offsets[7]];
        for (const offset of offsets) {
          const v = mask[i + offset];
          n += v;
          if (v && !last) edges++;
          last = v;
        }
        if (n >= 2 && n <= 6 && edges === 1) drop.push(i);
      }
      if (drop.length) changed = true;
      for (const i of drop) mask[i] = 0;
    }
    if (!changed) break;
  }
}
function simplify(line: Pt[], eps: number) {
  const keep = new Set([0, line.length - 1]);
  const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const { x, y } = line[a],
      dx = line[b].x - x,
      dy = line[b].y - y;
    let far = eps,
      index = -1;
    for (let k = a + 1; k < b; k++) {
      const q = line[k],
        px = q.x - x,
        py = q.y - y;
      const t = Math.min(
        1,
        Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)),
      );
      const e = Math.hypot(px - t * dx, py - t * dy);
      if (e > far) {
        far = e;
        index = k;
      }
    }
    if (index !== -1) {
      keep.add(index);
      stack.push([a, index], [index, b]);
    }
  }
  return line.filter((_, i) => keep.has(i));
}

type Chain = { line: Pt[]; length: number };
const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

// Pair opposite arms only through connected colour pixels. The stroke may
// cross a bridge, so this operation never creates junctions or shared IDs.
function joinArms(lines: Chain[], block: number, w: number, mask: Uint8Array) {
  const endpoints = (line: Pt[]) =>
    [line, [...line].reverse()].map((points) => {
      const a = points[0],
        b =
          points.find((p) => distance(a, p) >= block * 14) ??
          points[points.length - 1];
      const len = distance(a, b) || 1;
      return { a, points, x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    });
  const clear = (a: Pt, b: Pt, n: number) => {
    for (let j = 1; j < n; j++) {
      const x = Math.floor((a.x + ((b.x - a.x) * j) / n) / block) + 1;
      const y = Math.floor((a.y + ((b.y - a.y) * j) / n) / block) + 1;
      if (!mask[x + y * w]) return false;
    }
    return true;
  };
  for (let iter = 0; iter < 80; iter++) {
    const ends = lines.map((l) => endpoints(l.line));
    let best = 0.86,
      pair: { i: number; j: number; merged: Pt[] } | undefined;
    for (let i = 0; i < lines.length; i++)
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[i].line.length + lines[j].line.length > 32) continue;
        for (const a of ends[i])
          for (const b of ends[j]) {
            const gap = distance(a.a, b.a);
            if (gap > block * 6) continue;
            const weight = -(a.x * b.x + a.y * b.y) - gap / (block * 80);
            if (weight <= best || !clear(a.a, b.a, Math.ceil(gap / block)))
              continue;
            const merged = [
              ...[...a.points].reverse(),
              ...b.points.slice(gap === 0 ? 1 : 0),
            ];
            if (distance(merged[0], merged[merged.length - 1]) < block * 6)
              continue;
            pair = { i, j, merged };
            best = weight;
          }
      }
    if (!pair) break;
    const { i, j, merged } = pair;
    lines[i] = {
      line: simplify(merged, block * 2),
      length: lines[i].length + lines[j].length,
    };
    lines.splice(j, 1);
  }
}
export function traceMap(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  area: Area,
): Draft[] {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 1600 ||
    height > 1600 ||
    pixels.length !== width * height * 4
  )
    throw Error("底图尺寸无效");
  // Work on a roughly 256-cell grid so gap and pruning distances scale
  // with the crop. Cap downsampling to retain narrow roads on large images.
  const block = Math.max(
    1,
    Math.min(4, Math.round(Math.max(width, height) / 256)),
  );
  const w = Math.ceil(width / block) + 2,
    h = Math.ceil(height / block) + 2;
  const bins = new Uint8Array(w * h);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const j = (y * width + x) * 4;
      if (
        pixels[j + 3] > 185 &&
        roadFill(pixels[j], pixels[j + 1], pixels[j + 2])
      )
        bins[(1 + Math.floor(y / block)) * w + 1 + Math.floor(x / block)]++;
    }
  const r = 4;
  const seed = bins.map((v) => Number(v >= Math.ceil(block * block * 0.4)));
  const mask = morph(morph(seed, w, h, r, true), w, h, r, false);
  if (mask.reduce((sum, v) => sum + v, 0) > mask.length * 0.6)
    throw Error("色块过密，无法分离道路。请扩大范围或使用模型识别。");
  for (let i = 0; i < w * h; i++)
    if (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1)
      mask[i] = 0;
  const offsets = [-w, 1 - w, 1, 1 + w, w, w - 1, -1, -w - 1];
  const filled = mask.slice();
  thin(mask, offsets);
  const neighbors = (i: number) =>
    offsets
      .filter(
        (o, j) =>
          mask[i + o] &&
          (!(j % 2) ||
            (!mask[i + offsets[j - 1]] && !mask[i + offsets[(j + 1) % 8]])),
      )
      .map((o) => i + o);
  const used = new Set<number>();
  const pt = (i: number) => ({
    x: Math.min(width, ((i % w) - 0.5) * block),
    y: Math.min(height, (Math.floor(i / w) - 0.5) * block),
  });
  const lines: Chain[] = [];
  for (const cycle of [false, true])
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const adj = neighbors(i);
      if (!cycle && adj.length === 2) continue;
      for (const dest of adj) {
        if (used.has(i * mask.length + dest)) continue;
        let prev = i,
          next = dest,
          length = 0;
        const points = [pt(i)];
        while (!used.has(prev * mask.length + next)) {
          used.add(prev * mask.length + next);
          used.add(next * mask.length + prev);
          const a = points[points.length - 1],
            b = pt(next);
          points.push(b);
          length += Math.hypot(a.x - b.x, a.y - b.y);
          const options = neighbors(next);
          if (options.length !== 2 || next === i) break;
          const follow = options[0] === prev ? options[1] : options[0];
          prev = next;
          next = follow;
        }
        if (length < block * 7) continue;
        const line = simplify(points, block * 2);
        if (
          line.length > 32 ||
          line.length < 2 ||
          line.some(
            (p, k) => k && p.x === line[k - 1].x && p.y === line[k - 1].y,
          )
        )
          continue;
        lines.push({ line, length });
      }
    }
  if (lines.length > 100) throw Error("路段过多，请缩小框选范围");
  joinArms(lines, block, w, filled);
  const kept = lines.filter((l) => l.length >= block * 13);
  if (kept.length > 40) throw Error("超过 40 条道路，请缩小框选范围");
  return kept
    .sort((a, b) => b.length - a.length)
    .map(({ line }, i) => ({
      kind: "road",
      name: "描线道路 " + (i + 1),
      confidence: null,
      reviewed: false,
      points: line.map((p) => ({
        x: area.x + (area.w * p.x) / width,
        y: area.y + (area.h * p.y) / height,
      })),
    }));
}
