import { strFromU8, unzipSync } from "fflate";
import type { Pt } from "../core/model.ts";
import { checkSettings, type Settings } from "../core/sumo.ts";
import { frameIndex, type Frame, type Conditions } from "../core/replay.ts";
import { archiveFiles, attr, maxSize, readXml } from "./sumo.ts";

type Report = {
  settings: Settings & {
    mode: string;
    edges?: { id: string; itemId: string }[];
  };
  versions: { sumo: string };
  counts: Record<string, number>;
  success: boolean;
  inputSHA256: Record<string, string>;
  runtimeSHA256: Record<string, string>;
  replay?: {
    version: number;
    interval: number;
    frames: number;
    sha256: Record<string, string>;
  };
};
export type Result = { bytes: Uint8Array; report: Report };
export type Lane = { id: string; edge: string; internal: boolean; shape: Pt[] };
type Link = { tl: string; index: number; lane: Lane; to: string; dir: string };
export type Replay = Conditions & {
  roads: Map<string, Lane[]>;
  lanes: Map<string, Lane>;
  items: Map<string, string>;
  links: Link[];
  frames: Frame[];
  counts: Report["counts"];
};
export function resultOf(bytes: Uint8Array): Result {
  if (bytes.length > maxSize) throw Error("结果 ZIP 超过 24 MiB");
  let found = false;
  const data = unzipSync(bytes, {
    filter: (f) => {
      if (f.name !== "record.json") return false;
      if (found || f.originalSize > 8e6) throw Error("运行记录过大或重复");
      found = true;
      return true;
    },
  })["record.json"];
  if (!data) throw Error("请选择包含 record.json 的完整运行结果 ZIP");
  const report: Report = JSON.parse(strFromU8(data));
  if (
    !report.success ||
    typeof report.versions?.sumo !== "string" ||
    !report.counts?.arrived ||
    ![
      "inserted",
      "arrived",
      "teleports",
      "waiting",
      "unfinished",
      "evaluatedArrivals",
    ].every((k) => Number.isInteger(report.counts[k]) && report.counts[k] >= 0)
  )
    throw Error("无有效运行记录");
  checkSettings(report.settings);
  return { bytes, report };
}
async function hash(data: Uint8Array) {
  const sha = await crypto.subtle.digest("SHA-256", data.slice());
  return Array.from(new Uint8Array(sha), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function numeric(node: Element, key: string) {
  const n = +attr(node, key);
  if (!Number.isFinite(n)) throw Error("无效的 " + key);
  return n;
}
function network(net: Element, settings: Report["settings"]) {
  const lanes = new Map<string, Lane>(),
    roads = new Map<string, Lane[]>(),
    items = new Map<string, string>();
  const indexed = new Map<string, Lane>();
  for (const edge of net.querySelectorAll("edge")) {
    const id = attr(edge, "id"),
      internal =
        id.startsWith(":") || edge.getAttribute("function") === "internal";
    const group: Lane[] = [];
    for (const l of edge.querySelectorAll("lane")) {
      const name = attr(l, "id");
      const shape = attr(l, "shape")
        .trim()
        .split(/\s+/)
        .map((p) => {
          const [x, y] = p.split(",").map(Number);
          if (!Number.isFinite(x) || !Number.isFinite(y))
            throw Error("无效车道坐标");
          return { x, y: -y };
        });
      if (shape.length < 2 || lanes.has(name))
        throw Error("车道形状或编号无效");
      const lane = { id: name, edge: id, shape, internal };
      group.push(lane);
      lanes.set(name, lane);
      indexed.set(id + " " + attr(l, "index"), lane);
    }
    if (!internal && group.length) roads.set(id, group);
  }
  if (!roads.size) throw Error("没有可回放的道路");
  if (settings.mode === "canvas") {
    for (const { id, itemId } of settings.edges ?? []) {
      if (
        typeof itemId !== "string" ||
        !itemId ||
        !roads.has(id) ||
        items.has(id)
      )
        throw Error("绘图道路映射失效");
      items.set(id, itemId);
    }
    if (items.size !== roads.size) throw Error("绘图道路映射缺失");
  }
  const links = Array.from(net.querySelectorAll("connection[tl]"), (c) => {
    const lane = indexed.get(attr(c, "from") + " " + attr(c, "fromLane")),
      index = numeric(c, "linkIndex");
    if (!lane || !Number.isInteger(index) || index < 0)
      throw Error("灯位映射失效");
    return {
      tl: attr(c, "tl"),
      index,
      lane,
      to: attr(c, "to"),
      dir: c.getAttribute("dir") || "",
    };
  });
  return { roads, lanes, items, links };
}
function readFrames(
  xml: Uint8Array,
  tls: Uint8Array | undefined,
  graph: ReturnType<typeof network>,
  step: number,
  size: number,
) {
  const frames: Frame[] = [];
  for (const t of readXml(xml, "fcd-export").children) {
    if (
      t.tagName !== "timestep" ||
      frameIndex(numeric(t, "time"), step, size) !== frames.length
    )
      throw Error("车辆轨迹缺帧或时间重复");
    const seen = new Set<string>();
    const cars = Array.from(t.children, (v) => {
      const lane = attr(v, "lane"),
        road = graph.lanes.get(lane),
        id = attr(v, "id");
      if (!road || seen.has(id)) throw Error("轨迹车道映射失效或车辆重复");
      seen.add(id);
      return {
        id,
        lane,
        edge: road.edge,
        x: numeric(v, "x"),
        y: -numeric(v, "y"),
        angle: numeric(v, "angle"),
        speed: numeric(v, "speed"),
      };
    });
    frames.push({ cars, states: new Map() });
  }
  if (frames.length !== size) throw Error("车辆轨迹不完整，请重新运行");
  const lengths = new Map<string, number>();
  for (const { tl, index } of graph.links)
    lengths.set(tl, Math.max(index + 1, lengths.get(tl) ?? 0));
  if (lengths.size) {
    if (!tls) throw Error("缺少实际灯态，请重新运行");
    for (const t of readXml(tls, "tlsStates").children) {
      const { states } = frames[frameIndex(numeric(t, "time"), step, size)];
      const id = attr(t, "id"),
        state = attr(t, "state");
      if (
        states.has(id) ||
        state.length !== lengths.get(id) ||
        !/^[rRyYgGsuoO]+$/.test(state)
      )
        throw Error("实际灯态与灯位不匹配");
      states.set(id, state);
    }
    if (frames.some((f) => f.states.size !== lengths.size))
      throw Error("实际灯态缺帧");
  }
  return frames;
}

export async function readReplay({ report, bytes }: Result): Promise<Replay> {
  const { settings, replay, runtimeSHA256 } = report;
  if (!replay) throw Error("结果没有轨迹，请开启回放采集后重新运行");
  const files = archiveFiles(bytes),
    { warm, span, clear, step, seed } = settings;
  const size = Math.round((warm + span + clear) / step);
  if (
    replay.version !== 1 ||
    step !== replay.interval ||
    size !== replay.frames
  )
    throw Error("回放版本或采样时间不匹配");
  if (!files["fcd.xml"]) throw Error("缺少车辆轨迹，请重新运行");
  const cfg = readXml(files["scenario.sumocfg"], "configuration");
  const value = (key: string) => cfg.querySelector(key)?.getAttribute("value");
  if (
    value("begin") !== "0" ||
    value("end") !== String(warm + span + clear) ||
    Number(value("step-length")) !== step ||
    value("seed") !== String(seed) ||
    value("net-file") !== "road.net.xml"
  )
    throw Error("运行参数与记录不符");
  const routes = (value("route-files") ?? "").split(","),
    extras = value("additional-files")?.split(",") ?? [];
  const inputs: string[] = [],
    offsets: NonNullable<Conditions["offsets"]> = [],
    durations: Conditions["durations"] = [];
  for (const name of [
    "scenario.sumocfg",
    "road.net.xml",
    ...routes,
    ...extras,
    "fcd.xml",
    ...(files["tls.xml"] ? ["tls.xml"] : []),
  ]) {
    const data = files[name],
      capture = ["fcd.xml", "tls.xml"].includes(name);
    if (
      !data ||
      (await hash(data)) !== (capture ? replay.sha256 : runtimeSHA256)[name]
    )
      throw Error(name + " 校验失败，请使用原结果包");
  }
  const net = readXml(files["road.net.xml"], "net");
  const graph = network(net, settings);
  const job = files["run.json"];
  if (
    !job ||
    (await hash(job)) !== report.inputSHA256["run.json"] ||
    JSON.stringify(JSON.parse(strFromU8(job))) !== JSON.stringify(settings)
  )
    throw Error("道路映射或参数与任务记录不符");
  // Compare offsets separately from durations. Keep programs, states and order intact.
  for (const root of [
    net,
    ...extras.map((n) => readXml(files[n], "additional")),
  ]) {
    for (const tl of root.querySelectorAll("tlLogic")) {
      if (
        tl.getAttribute("type") === "static" &&
        tl.hasAttribute("offset") &&
        /^-?\d+(\.\d+)?$/.test(attr(tl, "offset"))
      ) {
        offsets.push({ label: attr(tl, "id"), seconds: numeric(tl, "offset") });
        tl.removeAttribute("offset");
      }
      Array.from(tl.querySelectorAll("phase")).forEach((p, i) => {
        durations.push({
          label: attr(tl, "id") + " 第 " + (i + 1) + " 段",
          seconds: numeric(p, "duration"),
        });
        p.removeAttribute("duration");
      });
    }
    inputs.push(
      await hash(
        new TextEncoder().encode(new XMLSerializer().serializeToString(root)),
      ),
    );
  }
  const frames = readFrames(
    files["fcd.xml"],
    files["tls.xml"],
    graph,
    step,
    size,
  );
  return {
    ...graph,
    frames,
    settings,
    counts: report.counts,
    version: report.versions.sumo,
    durations,
    offsets,
    inputs: JSON.stringify([inputs, routes.map((n) => runtimeSHA256[n])]),
  };
}
