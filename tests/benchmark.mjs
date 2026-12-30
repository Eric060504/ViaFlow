import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { blank, item } from "../packages/core/model.ts";
import { template } from "../packages/core/signals.ts";
import { generate, defaults, roadDefaults } from "../packages/core/sumo.ts";
import { zipText } from "../packages/project/sumo.ts";

const dir = "dist/benchmark";
mkdirSync(dir, { recursive: true });
const files = () =>
  Object.fromEntries(
    readdirSync("examples/sumo", { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const path = f.parentPath.replaceAll("\\", "/") + "/" + f.name;
        return [path.split("examples/sumo/")[1], readFileSync(path)];
      }),
  );
const hash = (f) =>
  Object.fromEntries(
    Object.entries(f).map(([n, b]) => [
      n,
      createHash("sha256").update(b).digest("hex"),
    ]),
  );
const before = hash(files());
const python = spawnSync(
  "python",
  ["-c", "import sys; print(sys.executable)"],
  { encoding: "utf8" },
).stdout.trim();
function execute(name, job, fail, env = process.env) {
  const file = dir + "/" + name + ".zip";
  writeFileSync(file, job);
  const r = spawnSync(python, ["-X", "utf8", "viaflow_sumo.py", file], {
    env,
    encoding: "utf8",
    timeout: 30000,
  });
  if (r.error) throw r.error;
  if (fail) {
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, fail);
    return;
  }
  assert.equal(r.status, 0, r.stderr);
  const folder = r.stdout.trim().split(/\r?\n/)[0];
  const record = JSON.parse(readFileSync(folder + "/record.json", "utf8"));
  assert(record.success && record.commands.every((c) => !c.exit));
  assert(record.counts.arrived > 0);
  for (const path of record.outputs)
    assert(readFileSync(folder + "/" + path).length);
  console.log(name, record.versions, record.counts, folder);
  return { folder, record };
}
const job = (changes = {}, options = {}) =>
  zipSync({
    "source.zip": zipSync({ ...files(), ...changes }),
    "run.json": strToU8(
      JSON.stringify({
        ...defaults,
        mode: "import",
        entry: "corridor.sumocfg",
        ...options,
      }),
    ),
  });
const { record } = execute("import", job());
assert.deepEqual(record.sourceSHA256, before);
assert.deepEqual(record.counts, {
  inserted: 24,
  arrived: 24,
  unfinished: 0,
  waiting: 0,
  teleports: 0,
  evaluatedArrivals: 17,
});
const center = { x: 600, y: 380 },
  j = item("junction", "中心", [center]);
const arms = [
  [600, 130],
  [850, 380],
  [600, 630],
  [350, 380],
].map(([x, y], k) => ({
  ...item("road", "arm" + k, [{ x, y }, center]),
  direction: "bidirectional",
  lanes: 2,
}));
const plan = template(j.id);
plan.arms.forEach((a, k) => (a.roadId = arms[k].id));
const p = { ...blank(), items: [...arms, j], plans: [plan] };
const build = () =>
  generate(p, 1, roadDefaults(p), "10 E1 E3r\n10 E4 E2r", {
    ...defaults,
    clear: 180,
  });
const input = build();
const result = execute("signal", zipText(input.files));
assert.equal(result.record.counts.arrived, 24);
const order = Object.values(result.record.linkIndex)[0];
assert.equal(order.length, 12);
const lights = Array.from(
  readFileSync(result.folder + "/road.net.xml", "utf8").matchAll(
    /<phase duration="([^"]+)" state="([^"]+)"/g,
  ),
);
assert.equal(lights.length, 12);
const links = Object.values(input.signals)[0].links;
for (const [k, phase] of plan.phases.entries()) {
  for (const [i, period] of ["green", "yellow", "red"].entries()) {
    const [, seconds, colors] = lights[3 * k + i];
    assert.equal(+seconds, phase[period]);
    assert.equal(
      colors,
      order
        .map((l) => (phase.moves.includes(links[l]) ? "Gyr"[i] : "r"))
        .join(""),
    );
  }
}
plan.arms[0].roadId = null;
assert.throws(build, /关联/);
const entry = "corridor.sumocfg",
  trips = "data/trips.rou.xml";
const replace = (name, from, to) => ({
  [name]: strToU8(files()[name].toString().replace(from, to)),
});
execute("missing", job(replace(entry, "data/road", "data/absent")), /缺少/);
execute("unsafe", job(replace(entry, "data/road", "../road")), /越界/);
execute("empty", job({ [trips]: strToU8("<routes/>") }), /无有效发车/);
execute(
  "broken",
  job(replace(trips, 'route="through"', 'route="missing"')),
  /失败/,
);
execute(
  "external",
  job(replace("data/zone.add.xml", "<busStop", '<busStop file="other"')),
  /不支持外部引用/,
);
execute(
  "badlight",
  job(
    replace(
      "data/zone.add.xml",
      "<busStop",
      '<tlLogic id="mid" type="static"><phase duration="1" state="!"/></tlLogic><busStop',
    ),
  ),
  /信号灯/,
);
const withoutSumo = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => k.toLowerCase() !== "path"),
);
withoutSumo.PATH = "";
execute("no-sumo", job(), /未找到 sumo/, withoutSumo);
execute(
  "no-netconvert",
  zipText(input.files),
  /未找到 netconvert/,
  withoutSumo,
);
const invalid = structuredClone(input.files);
const mismatched = JSON.parse(invalid["run.json"]);
const linksToTest = Object.values(mismatched.signals)[0].links;
delete linksToTest[Object.keys(linksToTest)[0]];
invalid["run.json"] = JSON.stringify(mismatched);
execute("mismatch", zipText(invalid), /受控连接/);
const protectedJob = execute(
  "protected",
  job(
    replace(
      entry,
      "</configuration>",
      '<output><tripinfo-output value="routes0.xml"/></output></configuration>',
    ),
  ),
);
assert(
  readFileSync(protectedJob.folder + "/routes0.xml", "utf8").includes("<vType"),
);
const short = execute("short", job({}, { span: 55, clear: 0, step: 0.5 }));
assert(short.record.counts.unfinished > 0);
assert.deepEqual(hash(files()), before);
console.log("SUMO benchmark passed");
