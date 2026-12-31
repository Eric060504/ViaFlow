import { arterial } from "../examples/arterial.ts";
import { coordinate } from "../packages/core/coordination.ts";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { blank, item } from "../packages/core/model.ts";
import { template } from "../packages/core/signals.ts";
import { generate, defaults, roadDefaults } from "../packages/core/sumo.ts";
import { zipText } from "../packages/project/sumo.ts";
import { pack } from "../packages/project/files.ts";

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
  const output = Object.fromEntries(
    readdirSync(folder).map((n) => [n, readFileSync(folder + "/" + n)]),
  );
  writeFileSync(dir + "/" + name + "-result.zip", zipSync(output));
  if (record.replay) {
    const { frames, interval, sha256 } = record.replay;
    const hashes = hash(output);
    for (const [n, v] of Object.entries(sha256)) assert.equal(hashes[n], v);
    const steps = Array.from(
      output["fcd.xml"].toString().matchAll(/<timestep time="([^"]+)"/g),
    );
    assert.equal(steps.length, frames);
    steps.forEach((m, i) => assert(Math.abs(+m[1] - i * interval) < 1e-6));
  }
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
const build = (clear = 180) =>
  generate(p, 1, roadDefaults(p), "10 E1 E3r\n10 E4 E2r", {
    ...defaults,
    clear,
  });
const input = build();
const result = execute("signal", zipText(input.files));
let mapped = p;
for (const arm of arms.slice(1))
  mapped = join(mapped, arms[0].id, arm.id, "join");
for (const arm of arms)
  mapped = configure(mapped, arm.id, -1, {
    direction: "bidirectional",
    forward: 2,
    reverse: 2,
  });
const mappedJob = generate(
  mapped,
  1,
  roadDefaults(mapped),
  "10 E1 E3r\n10 E4 E2r",
  { ...defaults, clear: 180 },
);
assert.deepEqual(mappedJob.signals, input.signals);
assert.deepEqual(mappedJob.conns, input.conns);
const mappedRun = execute("graph-signal", zipText(mappedJob.files));
assert.deepEqual(mappedRun.record.counts, result.record.counts);
writeFileSync(dir + "/graph-signal.viaflow", pack(mapped));
writeFileSync(dir + "/signal.viaflow", pack(p));
const repeat = execute("repeat", zipText(input.files));
const samples = (r, n) =>
  readFileSync(r.folder + "/" + n, "utf8")
    .split("-->")
    .at(-1);
for (const name of ["fcd.xml", "tls.xml"])
  assert.equal(samples(result, name), samples(repeat, name));
const signalAt = (r, i) =>
  Array.from(
    samples(r, "tls.xml").matchAll(
      /<tlsState time="([^"]+)" [^>]*state="([^"]+)"/g,
    ),
  )[i].slice(1);
assert.deepEqual(signalAt(result, 27), ["27.00", "GGrrrrGGrrrr"]);
assert.deepEqual(signalAt(result, 28), ["28.00", "yyrrrryyrrrr"]);
assert.deepEqual(signalAt(result, 31), ["31.00", "rrrrrrrrrrrr"]);
plan.phases[0].green = 38;
const variant = execute("variant", zipText(build().files));
assert.deepEqual(signalAt(variant, 28), ["28.00", "GGrrrrGGrrrr"]);
assert.equal(
  variant.record.runtimeSHA256["routes0.xml"],
  result.record.runtimeSHA256["routes0.xml"],
);
assert.equal(
  samples(result, "road.net.xml").replace('duration="28"', 'duration="38"'),
  samples(variant, "road.net.xml"),
);
plan.phases[0].green = 400;
const teleport = execute("teleport", zipText(build(500).files));
assert(teleport.record.counts.teleports > 0);
plan.phases[0].green = 28;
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
execute("tail", job({}, { span: 55, clear: 10, step: 0.5 }));
execute("warm", job({}, { warm: 10, span: 45, clear: 5, step: 0.2 }));
const plain = execute("plain", job({}, { replay: false }));
assert.equal(plain.record.replay, undefined);
assert.deepEqual(plain.record.counts, record.counts);
assert.deepEqual(hash(files()), before);
const street = arterial();
const optimal = coordinate(
  street,
  street.plans.map((x) => x.junctionId),
  "东西",
  [480, 440, 470].map((meters) => ({ meters, out: 36, back: 36 })),
);
assert.deepEqual(optimal.result.offsets, [0, 51, 2, 50]);
const runStreet = (name, project, seed) => {
  if (seed === 42) writeFileSync(dir + "/" + name + ".viaflow", pack(project));
  const roads = roadDefaults(project).map((r) => ({ ...r, speed: 36 }));
  const task = generate(
    project,
    2,
    roads,
    "12 E1 E2 E3 E4 E5\n12 E5r E4r E3r E2r E1r",
    { ...defaults, seed, span: 300, clear: 600 },
  );
  const run = execute(name, zipText(task.files));
  const counts = run.record.counts;
  assert.equal(counts.arrived, 50);
  assert.equal(counts.teleports + counts.waiting + counts.unfinished, 0);
  const states = Array.from(
    samples(run, "tls.xml").matchAll(
      /<tlsState time="([^"]+)" id="([^"]+)" [^>]*state="([^"]+)"/g,
    ),
  );
  assert.equal(states.length, 3600);
  for (const [, time, id, actual] of states) {
    const k = +id.slice(1) - 1;
    const plan = project.plans[k];
    let t = (+time + 100 - (plan.offset ?? 0)) % 100;
    const phase = plan.phases.find((f) => {
      if (t < f.green + f.yellow + f.red) return true;
      t -= f.green + f.yellow + f.red;
    });
    const color =
      t < phase.green ? "G" : t < phase.green + phase.yellow ? "y" : "r";
    const expected = run.record.linkIndex[id]
      .map((l) =>
        phase.moves.includes(task.signals[id].links[l]) ? color : "r",
      )
      .join("");
    assert.equal(
      actual,
      expected,
      id +
        " t=" +
        time +
        " offset=" +
        (plan.offset ?? 0) +
        " got " +
        actual +
        " expected " +
        expected,
    );
  }
  const trips = Array.from(
    samples(run, "trips.xml").matchAll(
      /<tripinfo [^>]*duration="([^"]+)"[^>]*waitingTime="([^"]+)"[^>]*timeLoss="([^"]+)"/g,
    ),
  );
  assert.equal(trips.length, 50);
  const mean = [1, 2, 3].map((i) =>
    Number(
      (trips.reduce((s, m) => s + Number(m[i]), 0) / trips.length).toFixed(5),
    ),
  );
  const ids = Array.from(
    samples(run, "trips.xml").matchAll(/<tripinfo id="([^"]+)"/g),
    (m) => m[1],
  ).sort();
  assert.equal(new Set(ids).size, 50);
  console.log(name, "mean duration, waiting, timeLoss (s)", mean);
  return { ...run, mean, ids };
};
// Optimize once, then evaluate independent paired runs without reselection.
const pairs = [42, 101, 202, 303].map((seed) => {
  const suffix = seed === 42 ? "" : "-" + seed;
  const a = runStreet("arterial" + suffix, street, seed),
    b = runStreet("coordinated" + suffix, optimal.next, seed);
  assert.deepEqual(a.ids, b.ids);
  assert.deepEqual(a.record.versions, b.record.versions);
  assert.equal(a.record.settings.seed, seed);
  assert.equal(b.record.settings.seed, seed);
  assert.equal(
    a.record.runtimeSHA256["routes0.xml"],
    b.record.runtimeSHA256["routes0.xml"],
  );
  const strip = (r) =>
    samples(r, "road.net.xml").replace(/offset="[^"]+"/g, "");
  assert.equal(strip(a), strip(b));
  return { seed, before: a.mean, after: b.mean };
});
writeFileSync(
  dir + "/coordination.json",
  JSON.stringify(
    {
      metrics: ["duration_s", "waitingTime_s", "timeLoss_s"],
      input: optimal.input,
      result: optimal.result,
      pairs,
    },
    null,
    2,
  ),
);
console.log("SUMO benchmark passed");
// Explicit topology: compare actual external SUMO connections against intended turns.
import { join, configure, restrict } from "../packages/core/links.ts";
import { graph } from "../packages/core/topology.ts";
const west = item("road", "主路", [
  { x: 50, y: 300 },
  { x: 650, y: 300 },
]);
const north = item("road", "支路", [
  { x: 350, y: 50 },
  { x: 350, y: 550 },
]);
let map = join({ ...blank(), items: [west, north] }, west.id, north.id, "join");
for (const i of map.items)
  map = configure(map, i.id, -1, {
    direction: "bidirectional",
    forward: 2,
    reverse: 1,
  });
const [incoming, , branch] = graph(map);
const limited = restrict(map, {
  node: incoming.to,
  in: incoming.id,
  out: branch.id,
});
const bridge = join(map, west.id, north.id, "over");
for (const [key, q, count] of [
  ["level", map, 5],
  ["ban", limited, 5],
  ["bridge", bridge, 6],
]) {
  const build = (path) =>
    generate(q, 1, roadDefaults(q), path, {
      ...defaults,
      warm: 0,
      span: 60,
      clear: 180,
    });
  const result = build("10 E1 E2");
  assert.equal(result.nodes, count);
  assert.deepEqual(
    result.edges.map((e) => e.lanes),
    [2, 1, 2, 1, 2, 1, 2, 1],
  );
  if (key !== "level") assert.throws(() => build("10 E1 E3r"), /没有可用连接/);
  const { folder } = execute("graph-" + key, zipText(result.files));
  const xml = readFileSync(folder + "/road.net.xml", "utf8");
  assert.equal([...xml.matchAll(/<edge id="E/g)].length, 8);
  assert.equal([...xml.matchAll(/<junction id="N/g)].length, count);
  assert.equal(xml.includes('<connection from="E1" to="E3r"'), key === "level");
  writeFileSync(dir + "/graph-" + key + ".viaflow", pack(q));
}
