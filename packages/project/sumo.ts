import { strToU8, unzipSync, zipSync } from "fflate";
import { item, uid, validate, type Project, type Pt } from "../core/model.ts";
import { checkSettings, type Settings } from "../core/sumo.ts";

export const maxSize = 24 * 1024 * 1024;
export const zipText = (data: Record<string, string>) =>
  zipSync(
    Object.fromEntries(Object.entries(data).map(([k, v]) => [k, strToU8(v)])),
  );
export function archiveFiles(bytes: Uint8Array) {
  const seen = new Set<string>();
  let sum = 0;
  if (bytes.length > maxSize) throw Error("ZIP 超过 24 MiB");
  return unzipSync(bytes, {
    filter(f) {
      const name = f.name.replace(/\/$/, "").toLowerCase();
      if (
        /[\\:\x00-\x1f]/.test(name) ||
        name
          .split("/")
          .some((p) =>
            ["", ".", "..", "__proto__", "constructor", "prototype"].includes(
              p,
            ),
          ) ||
        seen.has(name)
      )
        throw Error("非法路径或重名文件 " + name);
      seen.add(name);
      sum += f.originalSize;
      if (sum > maxSize || seen.size > 512)
        throw Error("ZIP 解压超过 24 MiB 或 512 个条目");
      return !f.name.endsWith("/");
    },
  });
}
export function resolveFile(entry: string, value: string) {
  const parts = entry.split("/").slice(0, -1),
    name = value.trim().replaceAll("\\", "/");
  if (!name || name.startsWith("/") || name.includes(":"))
    throw Error("禁止绝对路径或空引用 " + name);
  for (const part of name.split("/")) {
    if (part === "..") {
      if (!parts.length) throw Error("引用越界 " + name);
      parts.pop();
    } else if (part !== "" && part !== ".") parts.push(part);
  }
  return parts.join("/");
}
const decode = (bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);
export function readXml(data: Uint8Array, tag: string) {
  const text = decode(data);
  if (/<!(DOCTYPE|ENTITY)/i.test(text)) throw Error("禁止外部声明");
  const root = new DOMParser().parseFromString(
    text,
    "application/xml",
  ).documentElement;
  if (root.tagName !== tag || root.querySelector("parsererror"))
    throw Error("无效的 " + tag + " XML");
  return root;
}
export const attr = (e: Element, k: string) => {
  const v = e.getAttribute(k);
  if (!v) throw Error(e.tagName + " 缺少 " + k);
  return v;
};
const list = (e: Element, tag: string) =>
  Array.from(e.children).filter((n) => n.tagName === tag);
const encode = (data: Uint8Array) => {
  let s = "";
  for (let i = 0; i < data.length; i += 8192)
    s += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(s);
};
export const original = (data: string) =>
  Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
export function inspectSource(data: Uint8Array, entry?: string) {
  const files = archiveFiles(data),
    names = Object.keys(files),
    entries = names.filter((n) => n.endsWith(".sumocfg"));
  if (!entries.length) throw Error("请提供含 .sumocfg 的完整 ZIP 或目录");
  entry ??= entries[0];
  if (!entries.includes(entry)) throw Error("不存在的 SUMO 入口");
  const cfg = readXml(files[entry], "configuration");
  const input = list(cfg, "input");
  if (input.length !== 1) throw Error("需要一个 input 配置");
  const refs = (key: string) => {
    const nodes = list(input[0], key);
    if (nodes.length > 1) throw Error("重复配置 " + key);
    return nodes.flatMap((n) =>
      attr(n, "value")
        .split(",")
        .map((s) => resolveFile(entry!, s)),
    );
  };
  const nets = refs("net-file"),
    routes = refs("route-files"),
    extra = refs("additional-files");
  if (nets.length !== 1) throw Error("需要一个 net-file 路网");
  const used = new Set([entry, ...nets, ...routes, ...extra]),
    missing = [...used].filter((n) => !Object.hasOwn(files, n));
  if (missing.length) throw Error("缺少文件 " + missing.join("、"));
  const net = readXml(files[nets[0]], "net");
  const docs = [
    ...routes.map((n) => readXml(files[n], "routes")),
    ...extra.map((n) => readXml(files[n], "additional")),
  ];
  const allowed: Record<string, string[]> = {
    net: "location type restriction edge lane neigh junction request connection tlLogic phase prohibition roundabout".split(
      " ",
    ),
    routes: "vType route vehicle flow trip stop".split(" "),
    additional: "busStop access vType route tlLogic phase".split(" "),
  };
  const unsupported = [
    ...new Set(
      [
        ...Array.from(input[0].children).filter(
          (e) =>
            !["route-files", "net-file", "additional-files"].includes(
              e.tagName,
            ),
        ),
        ...Array.from(cfg.querySelectorAll("include")),
        ...[net, ...docs].flatMap((d) =>
          Array.from(d.querySelectorAll("*")).filter(
            (e) =>
              !allowed[d.tagName].includes(e.tagName) ||
              (e.tagName === "tlLogic" &&
                e.getAttribute("type") !== "static") ||
              Array.from(e.attributes).some((a) =>
                /file|href|output|path|url/i.test(a.name),
              ),
          ),
        ),
      ].map((e) => e.tagName),
    ),
  ];
  const junctions = new Map(
    list(net, "junction").map((j) => [
      attr(j, "id"),
      { x: +attr(j, "x"), y: +attr(j, "y") },
    ]),
  );
  const skipped: string[] = [],
    ids = new Set<string>();
  const roads = list(net, "edge").flatMap((e) => {
    const id = attr(e, "id");
    if (ids.has(id)) throw Error("重复道路 " + id);
    ids.add(id);
    if (id.startsWith(":") || e.getAttribute("function") === "internal")
      return [];
    const lanes = list(e, "lane"),
      a = junctions.get(e.getAttribute("from") || ""),
      b = junctions.get(e.getAttribute("to") || "");
    if (!lanes.length || !a || !b) {
      skipped.push(id);
      return [];
    }
    const shape = (
      e.getAttribute("shape") ||
      lanes[0].getAttribute("shape") ||
      ""
    )
      .trim()
      .split(/\s+/)
      .map((s) => {
        const [x, y] = s.split(",").map(Number);
        return { x, y };
      });
    const points = [a, ...shape.slice(1, -1), b],
      speed = +(+attr(lanes[0], "speed") * 3.6).toFixed(6);
    if (
      !Number.isFinite(speed) ||
      speed <= 0 ||
      points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
    )
      throw Error(id + " 的坐标或速度无效");
    return [
      {
        id,
        name: e.getAttribute("name") || id,
        speed,
        lanes: lanes.length,
        points,
      },
    ];
  });
  if (!roads.length || roads.length > 5000)
    throw Error("需要 1–5000 条有端点和车道的普通道路");
  const lights = [net, ...docs].flatMap((d) => list(d, "tlLogic"));
  const connections = list(net, "connection");
  for (const light of lights) {
    const indexes = connections
      .filter((c) => c.getAttribute("tl") === attr(light, "id"))
      .map((c) => +attr(c, "linkIndex"));
    const length = indexes.reduce((v, i) => Math.max(i + 1, v), 0);
    if (
      !length ||
      !list(light, "phase").length ||
      list(light, "phase").some(
        (p) =>
          attr(p, "state").length !== length ||
          !/^[rRyYgGsuoO]+$/.test(attr(p, "state")) ||
          !(+attr(p, "duration") > 0),
      )
    )
      throw Error("无效灯色或受控连接长度 " + attr(light, "id"));
  }
  return {
    data,
    entry,
    entries,
    roads,
    skipped,
    unsupported,
    nets,
    routes,
    extra,
    others: names.filter((n) => !used.has(n)),
    lights: lights.length,
    connections: connections.length,
    demands: docs.reduce(
      (sum, d) => sum + d.querySelectorAll("vehicle,flow,trip").length,
      0,
    ),
  };
}
export type Inspection = ReturnType<typeof inspectSource>;
export function projectSource(p: Project, s: Inspection) {
  if (p.sumo) throw Error("当前工程已有原件，请新建项目再导入");
  let left = Infinity,
    right = -Infinity,
    top = -Infinity,
    bottom = Infinity;
  for (const road of s.roads)
    for (const v of road.points) {
      left = Math.min(left, v.x);
      right = Math.max(right, v.x);
      bottom = Math.min(bottom, v.y);
      top = Math.max(top, v.y);
    }
  const meters = Math.max(
    (right - left) / (0.84 * p.w),
    (top - bottom) / (0.84 * p.h),
  );
  if (!(meters > 0)) throw Error("路网范围为空");
  const pos = ({ x, y }: Pt) => ({
    x: p.w / 2 + (x - (left + right) / 2) / meters,
    y: p.h / 2 - (y - (top + bottom) / 2) / meters,
  });
  const layer = { id: uid(), name: "SUMO · " + s.entry.split("/").pop() };
  const added = s.roads.map((r) => ({
    ...item("road", r.name, r.points.map(pos)),
    layerId: layer.id,
    lanes: r.lanes,
    direction: "forward" as const,
  }));
  const links = added.map((i, k) => ({
    itemId: i.id,
    edge: s.roads[k].id,
    speed: s.roads[k].speed,
  }));
  return validate({
    ...p,
    layers: [...p.layers, layer],
    items: [...p.items, ...added],
    sumo: { archive: encode(s.data), entry: s.entry, meters, links },
  });
}
export function importJob(source: Inspection, settings: Settings) {
  checkSettings(settings);
  if (!source.routes.length || !source.demands || source.unsupported.length)
    throw Error("需有有效车辆需求且无不支持的输入");
  return zipSync({
    "source.zip": [source.data, { level: 0 }],
    "run.json": strToU8(
      JSON.stringify({ ...settings, mode: "import", entry: source.entry }),
    ),
  });
}
