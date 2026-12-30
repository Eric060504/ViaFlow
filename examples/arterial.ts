import { blank, item, type Item, type Pt } from "../packages/core/model.ts";
import { template } from "../packages/core/signals.ts";

// Synthetic, two metres per drawing unit. The distances are user inputs,
// separate from the canvas and from SUMO's actual lane lengths.
export function arterial() {
  const p = blank("清河路 · 四路口示例");
  const points = [135, 350, 590, 810, 1045, 1160].map((x) => ({ x, y: 380 }));
  const road = (a: Pt, b: Pt, name: string): Item => ({
    ...item("road", name, [a, b]),
    lanes: 2,
    direction: "bidirectional",
  });
  const main = points
    .slice(1)
    .map((b, i) => road(points[i], b, "清河路 " + (i + 1)));
  p.items.push(...main);
  for (const [i, name] of ["松林路", "湖滨路", "花园路", "东站路"].entries()) {
    const point = points[i + 1],
      j = item("junction", name, [point]);
    const north = road({ x: point.x, y: 160 }, point, name + "北"),
      south = road({ x: point.x, y: 600 }, point, name + "南");
    const plan = template(j.id);
    plan.arms.forEach(
      (a, k) => (a.roadId = [north, main[i + 1], south, main[i]][k].id),
    );
    const shift = [0, 2, 4, 0][i];
    plan.phases[2].green -= shift;
    plan.phases[3].green += shift;
    p.items.push(north, south, j);
    p.plans.push(plan);
  }
  return p;
}
