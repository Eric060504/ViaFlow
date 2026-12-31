// Pixel-space comparison for credited 512x512 screenshots. No topology assumptions.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const reference = JSON.parse(
  readFileSync(
    new URL("../docs/live91/reference.json", import.meta.url),
    "utf8",
  ),
);
function segments(roads) {
  return roads.flatMap((points) =>
    points
      .slice(1)
      .map(([x, y], i) => {
        const [a, b] = points[i],
          dx = x - a,
          dy = y - b,
          length = Math.hypot(dx, dy);
        return { a, b, dx, dy, length };
      })
      .filter((s) => s.length > 0),
  );
}
function coverage(source, target, radius) {
  let length = 0,
    hit = 0;
  for (const s of source) {
    const n = Math.ceil(s.length / 2);
    length += s.length;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n,
        x = s.a + s.dx * t,
        y = s.b + s.dy * t;
      if (
        target.some((q) => {
          if (
            Math.abs(s.dx * q.dx + s.dy * q.dy) <
            Math.cos((25 * Math.PI) / 180) * s.length * q.length
          )
            return false;
          const f = Math.min(
            1,
            Math.max(
              0,
              ((x - q.a) * q.dx + (y - q.b) * q.dy) / (q.length * q.length),
            ),
          );
          return Math.hypot(q.a + q.dx * f - x, q.b + q.dy * f - y) <= radius;
        })
      )
        hit += s.length / n;
    }
  }
  return {
    hit,
    length,
    percent: length ? +((100 * hit) / length).toFixed(1) : null,
  };
}
export function score(name, drafts, radius = 12) {
  const { roads, nodes } = reference[name];
  const lines = drafts
    .filter((d) => d.kind === "road")
    .map((d) => d.points.map((q) => [q.x, q.y]));
  const marks = drafts
    .filter((d) => d.kind === "junction")
    .map((d) => d.points[0]);
  const a = segments(lines),
    b = segments(roads);
  // Reference nodes are farther than two matching radii apart.
  const distances = nodes
    .map(([x, y]) =>
      Math.min(...marks.map((m) => Math.hypot(m.x - x, m.y - y))),
    )
    .filter((d) => d <= 16);
  return {
    predicted: lines.length,
    reference: roads.length,
    precision: coverage(a, b, radius),
    recall: coverage(b, a, radius),
    junctions: marks.length,
    referenceJunctions: nodes.length,
    matched: distances.length,
    errors: distances.map((x) => +x.toFixed(2)),
    pending: drafts.filter((d) => d.confidence == null || d.confidence < 0.8)
      .length,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  for (const file of process.argv.slice(2)) {
    const { name, drafts, error } = JSON.parse(readFileSync(file, "utf8"));
    if (!drafts) {
      console.log(name, error);
      continue;
    }
    console.log(name, JSON.stringify(score(name, drafts)));
  }
}
