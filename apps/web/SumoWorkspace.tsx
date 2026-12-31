import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Play,
  Network,
  FileArchive,
  FolderOpen,
  Check,
  Square,
  ArrowRight,
} from "lucide-react";
import { zipSync } from "fflate";
import {
  readReplay,
  resultOf,
  type Result,
  type Replay as Playback,
} from "../../packages/project/replay";
import { Replay } from "./Replay";
import { midpoint, path, type Project } from "../../packages/core/model";
import {
  checkSettings,
  defaults,
  generate,
  roadDefaults,
  roadsOf,
  canvasRoads,
  explicit,
  type RoadSpec,
  type Settings,
} from "../../packages/core/sumo";
import {
  archiveFiles,
  importJob,
  inspectSource,
  maxSize,
  original,
  projectSource,
  zipText,
  type Inspection,
} from "../../packages/project/sumo";
import { download } from "../../packages/project/files";
import runner from "../../viaflow_sumo.py?raw";
import "./sumo.css";

const fixture = import.meta.glob<string>("../../examples/sumo/**/*", {
  eager: true,
  query: "?raw",
  import: "default",
});
const sample = () =>
  zipText(
    Object.fromEntries(
      Object.entries(fixture).map(([name, text]) => [
        name.split("/sumo/")[1],
        text,
      ]),
    ),
  );
const local =
  location.hostname === "127.0.0.1" &&
  !!document.querySelector('meta[name="viaflow-local"]');
const headers = { "X-ViaFlow": "0.8" };
const save = (bytes: Uint8Array, name: string) =>
  download(
    new Blob([bytes.slice()], { type: "application/zip" }),
    name + ".zip",
  );
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
function attempt<T>(fn: () => T) {
  try {
    return { value: fn(), error: "" };
  } catch (e) {
    return { error: message(e) };
  }
}
const metrics = {
  inserted: "已发车",
  arrived: "已到达",
  waiting: "待插入",
  unfinished: "未完成",
  teleports: "Teleport",
  evaluatedArrivals: "评价期到达",
};

export function SumoWorkspace({
  p,
  close,
  apply,
}: {
  p: Project;
  close: () => void;
  apply: (next: Project) => void;
}) {
  const [canvas, setMode] = useState(!p.sumo && roadsOf(p).length > 0);
  const [source, load] = useState<Inspection | undefined>(() =>
    p.sumo
      ? attempt(() => inspectSource(original(p.sumo!.archive), p.sumo!.entry))
          .value
      : undefined,
  );
  const [error, fail] = useState(
    p.sumo && !source ? "原件解析失败，请核对原始 ZIP" : "",
  );
  const [meter, scale] = useState(
    p.topology.meters
      ? String(p.topology.meters)
      : p.sumo &&
          roadsOf(p).every((i) => p.sumo!.links.some((l) => l.itemId === i.id))
        ? String(p.sumo.meters)
        : "",
  );
  const [specs, setSpecs] = useState(() => roadDefaults(p)),
    [routes, route] = useState("");
  const [settings, configure] = useState<Settings>(defaults),
    [confirmed, confirm] = useState(false);
  const [busy, working] = useState(false),
    [result, finish] = useState<Result>();
  const [archive, setArchive] = useState<Result>(),
    [playback, view] = useState<Playback>();
  const [checking, check] = useState(false),
    resultFile = useRef<HTMLInputElement>(null);
  const shown = archive ?? result;
  const task = useRef(""),
    reading = useRef(0),
    zip = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const [focus, select] = useState(-1);
  const [invalid, setInvalid] = useState<{
    entries: string[];
    data: Uint8Array;
    entry: string;
  }>();
  const choices = source ?? invalid;
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const roads = useMemo(() => canvasRoads(p), [p]);
  const draft = useMemo(
    () =>
      source
        ? attempt(() =>
            projectSource(
              p.sumo ? { ...p, sumo: undefined, items: [], plans: [] } : p,
              source,
            ),
          )
        : undefined,
    [source, p],
  );
  const preview = canvas
    ? roads
    : (draft?.value?.items.slice(-source!.roads.length) ?? []);
  const generated = useMemo(
    () =>
      canvas
        ? attempt(() => generate(p, +meter, specs, routes, settings))
        : undefined,
    [p, canvas, meter, specs, routes, settings],
  );
  const problem =
    attempt(() => checkSettings(settings)).error ||
    (canvas
      ? generated?.error
      : source
        ? !source.routes.length || !source.demands
          ? "未找到车辆需求，暂不可运行"
          : source.unsupported.length
            ? "不支持运行 " + source.unsupported.join("、")
            : ""
        : "");
  function reset() {
    setArchive(undefined);
    confirm(false);
    finish(undefined);
    fail("");
    select(-1);
    reading.current++;
  }
  function show(bytes: Uint8Array, entry?: string) {
    reset();
    const res = attempt(() => inspectSource(bytes, entry));
    setInvalid(undefined);
    if (!res.value) {
      const entries = attempt(() =>
        Object.keys(archiveFiles(bytes)).filter((n) => n.endsWith(".sumocfg")),
      ).value;
      if (entries?.length)
        setInvalid({ entries, entry: entry ?? entries[0], data: bytes });
    }
    load(res.value);
    fail(res.error);
  }
  async function open(files: File[]) {
    if (!files.length) return;
    reset();
    load(undefined);
    setInvalid(undefined);
    const id = reading.current;
    try {
      if (
        files.length > 512 ||
        files.reduce((sum, f) => sum + f.size, 0) > maxSize
      )
        throw Error("限 512 个文件、24 MiB");
      const data = files[0].webkitRelativePath
        ? zipSync(
            Object.fromEntries(
              await Promise.all(
                files.map(async (f) => [
                  f.webkitRelativePath.split("/").slice(1).join("/"),
                  new Uint8Array(await f.arrayBuffer()),
                ]),
              ),
            ),
          )
        : new Uint8Array(await files[0].arrayBuffer());
      if (reading.current === id) show(data);
    } catch (e) {
      if (reading.current === id) fail(message(e));
    }
  }
  function cancel() {
    const id = task.current;
    task.current = "";
    if (id)
      void fetch("/cancel/" + id, {
        method: "POST",
        headers,
        keepalive: true,
      }).catch(() => {});
  }
  useEffect(() => {
    window.addEventListener("pagehide", cancel);
    return () => {
      reading.current++;
      cancel();
      window.removeEventListener("pagehide", cancel);
    };
  }, []);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (playback) view(undefined);
        else if (archive || checking) {
          reading.current++;
          setArchive(undefined);
          fail("");
        } else close();
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        ["p", "s", "k"].includes(e.key.toLowerCase())
      )
        e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function job() {
    const bytes = canvas
      ? zipText(generated!.value!.files)
      : importJob(source!, settings);
    if (bytes.length > maxSize) throw Error("任务包超过 24 MiB");
    return bytes;
  }
  async function run() {
    const id = crypto.randomUUID();
    task.current = id;
    working(true);
    finish(undefined);
    fail("");
    try {
      const res = await fetch("/run/" + id, {
        method: "POST",
        headers,
        body: job().slice(),
      });
      if (!res.ok)
        throw Error(
          res.status === 409
            ? "上个进程正在清理，请稍后重试"
            : await res.text(),
        );
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (task.current === id) finish(resultOf(bytes));
    } catch (e) {
      if (task.current === id) fail(message(e));
    } finally {
      if (task.current === id) {
        task.current = "";
        working(false);
      }
    }
  }
  async function replay(file?: File) {
    const id = ++reading.current;
    check(true);
    fail("");
    try {
      if (file && file.size > maxSize) throw Error("结果 ZIP 超过 24 MiB");
      const next = file
        ? resultOf(new Uint8Array(await file.arrayBuffer()))
        : shown!;
      if (id !== reading.current) return;
      if (file) setArchive(next);
      if (!next.report.replay) return;
      const data = await readReplay(next);
      if (id === reading.current) view(data);
    } catch (e) {
      if (id === reading.current) fail(message(e));
    } finally {
      check(false);
    }
  }
  if (playback) return <Replay a={playback} back={() => view(undefined)} />;
  const ready =
    !checking &&
    !archive &&
    !!(canvas ? generated?.value : source) &&
    !problem &&
    confirmed;
  const info = generated?.value;
  const unit = Math.max(p.w / 950, p.h / 610);
  const options = (key: "warm" | "span" | "clear" | "seed", label: string) => (
    <label>
      {label}
      <input
        type="number"
        min="0"
        value={Number.isNaN(settings[key]) ? "" : settings[key]}
        onChange={(e) => {
          reset();
          configure({ ...settings, [key]: e.target.valueAsNumber });
        }}
      />
    </label>
  );
  function patch(k: number, s: Partial<RoadSpec>) {
    reset();
    setSpecs(specs.map((v, j) => (j === k ? { ...v, ...s } : v)));
  }
  return (
    <main className="sumo">
      <header>
        <button onClick={close}>
          <ArrowLeft />
          画布
        </button>
        <strong>
          <Network />
          SUMO 双向工程
        </strong>
        <div className="row">
          <small className="sumo-mode">
            {local ? "本机运行模式" : "离线文件模式"}
          </small>
          <input
            type="file"
            hidden
            aria-label="回放结果"
            accept=".zip,application/zip"
            ref={resultFile}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void replay(file);
              e.target.value = "";
            }}
          />
          <button
            className="outline"
            disabled={busy || checking}
            onClick={() => resultFile.current?.click()}
          >
            {checking ? "正在核验" : "打开结果包"}
          </button>
        </div>
      </header>
      <div className="sumo-grid">
        <section className="sumo-stage">
          {archive ? (
            <div className="sumo-empty">
              <FileArchive size={42} />
              <b>
                已保存的运行结果 · 种子 {archive.report.settings.seed} · 步长{" "}
                {archive.report.settings.step} s
              </b>
              <button
                className="outline"
                disabled={checking}
                onClick={() => {
                  setArchive(undefined);
                  fail("");
                }}
              >
                返回当前输入
              </button>
            </div>
          ) : (
            <>
              <div className="sumo-title">
                <b>
                  {canvas ? "道路与行驶方向" : (source?.entry ?? "工程预览")}
                </b>
                <small>
                  {preview.length} 条道路{" "}
                  {info
                    ? " · " +
                      info.nodes +
                      " 节点 · " +
                      info.conns.length +
                      " 连接 · " +
                      Object.keys(info.signals).length +
                      " 信号"
                    : ""}
                </small>
              </div>
              {preview.length ? (
                <svg
                  className="sumo-map"
                  viewBox={[
                    -35 * unit,
                    -35 * unit,
                    p.w + 70 * unit,
                    p.h + 70 * unit,
                  ].join(" ")}
                >
                  {preview.map((r, k) => {
                    const pts =
                      canvas && specs[k].direction === "reverse"
                        ? r.points.slice().reverse()
                        : r.points;
                    const a = pts[0],
                      b = pts.at(-1)!,
                      m = midpoint(pts);
                    const color = focus === k ? "#dd751f" : "var(--blue)";
                    const angle =
                      (Math.atan2(b.y - pts.at(-2)!.y, b.x - pts.at(-2)!.x) *
                        180) /
                      Math.PI;
                    const arrow = (pos: typeof a, deg: number) => (
                      <path
                        transform={
                          "translate(" +
                          pos.x +
                          " " +
                          pos.y +
                          ") rotate(" +
                          deg +
                          ") scale(" +
                          unit +
                          ")"
                        }
                        d="M-8 0L-25 -8L-22 0L-25 8Z"
                        fill={color}
                      />
                    );
                    return (
                      <g key={k} onClick={() => select(k)}>
                        <title>{r.name}</title>
                        <path
                          d={path(pts)}
                          fill="none"
                          stroke={color}
                          strokeWidth={(focus === k ? 6 : 3) * unit}
                        />
                        {[a, b].map((v, i) => (
                          <circle
                            key={i}
                            cx={v.x}
                            cy={v.y}
                            r={5 * unit}
                            fill="var(--panel)"
                            stroke={color}
                            strokeWidth={2 * unit}
                          />
                        ))}
                        {arrow(b, angle)}
                        {canvas &&
                          specs[k].direction === "bidirectional" &&
                          arrow(
                            a,
                            (Math.atan2(a.y - pts[1].y, a.x - pts[1].x) * 180) /
                              Math.PI,
                          )}
                        {preview.length < 80 && (
                          <text
                            x={m.x}
                            y={m.y - 12 * unit}
                            textAnchor="middle"
                            fontSize={17 * unit}
                            fill="var(--text)"
                            stroke="var(--panel)"
                            strokeWidth={5 * unit}
                            paintOrder="stroke"
                          >
                            {canvas ? "E" + (k + 1) : source!.roads[k].id}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              ) : (
                <div className="sumo-empty">
                  <Network size={42} />
                  <b>
                    {canvas
                      ? "画布还没有可见道路"
                      : "选择 SUMO 工程，检查道路和文件"}
                  </b>
                  {canvas ? (
                    <button className="outline" onClick={close}>
                      返回绘制
                    </button>
                  ) : (
                    <button className="primary" onClick={() => show(sample())}>
                      试用双路段示例 <ArrowRight />
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {shown ? (
            <div className="sumo-record">
              <div className="sumo-title">
                <b>基准完成 · {shown.report.versions.sumo}</b>
                {shown.report.replay ? (
                  <button
                    className="outline"
                    disabled={checking}
                    onClick={() => void replay()}
                  >
                    <Play />
                    二维回放
                  </button>
                ) : (
                  <small>没有轨迹，请开启回放采集后重新运行</small>
                )}
                <button
                  className="primary"
                  onClick={() => save(shown.bytes, "ViaFlow-result")}
                >
                  <Download />
                  完整工程与记录
                </button>
              </div>
              <div>
                {Object.entries(metrics).map(([k, v]) => (
                  <div key={k}>
                    <small>{v}</small>
                    <b>{shown.report.counts[k]}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <small className="sumo-note">
              {canvas
                ? "仅精确重合的端点连通，曲线按折线处理。蓝色箭头表示行驶方向。"
                : "普通道路以路口中心对齐，内部连接与信号保留在原件。导入图层按画幅居中，未与底图配准。"}
            </small>
          )}
        </section>
        <aside>
          <fieldset disabled={busy || checking || !!archive}>
            <div className="sumo-switch">
              {["导入工程", "从画布生成"].map((title, k) => (
                <button
                  key={title}
                  className={canvas === !!k ? "on" : ""}
                  onClick={(e) => {
                    if (canvas !== !!k) {
                      reset();
                      setMode(!!k);
                      e.currentTarget.closest("aside")?.scrollTo(0, 0);
                    }
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
            {!canvas ? (
              <section>
                <div className="sumo-actions">
                  <input
                    hidden
                    ref={zip}
                    type="file"
                    accept=".zip"
                    onChange={(e) => {
                      void open(Array.from(e.target.files ?? []));
                      e.target.value = "";
                    }}
                  />
                  <input
                    hidden
                    ref={folder}
                    type="file"
                    {...{ webkitdirectory: "" }}
                    onChange={(e) => {
                      void open(Array.from(e.target.files ?? []));
                      e.target.value = "";
                    }}
                  />
                  <button
                    className="outline"
                    onClick={() => zip.current?.click()}
                  >
                    <FileArchive />
                    打开 ZIP
                  </button>
                  <button
                    className="outline"
                    onClick={() => folder.current?.click()}
                  >
                    <FolderOpen />
                    选择目录
                  </button>
                  <button onClick={() => show(sample())}>载入示例</button>
                </div>
                <p>
                  只选工程专用目录，包含 .sumocfg
                  和引用文件。全部原件随工程保存，最多 24 MiB。
                </p>
                {choices && choices.entries.length > 1 && (
                  <label>
                    入口
                    <select
                      value={choices.entry}
                      onChange={(e) => show(choices.data, e.target.value)}
                    >
                      {choices.entries.map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                )}
                {source && (
                  <>
                    <h3>可编辑 · {source.roads.length} 条道路</h3>
                    <div className="sumo-list">
                      {source.roads.map((r, i) => (
                        <button
                          key={r.id}
                          className={focus === i ? "on" : ""}
                          onClick={() => select(i)}
                        >
                          <b>{r.id}</b>
                          <span>{r.name === r.id ? "" : r.name}</span>
                          <small>
                            {r.lanes} 车道 · {r.speed.toFixed(1)} km/h
                          </small>
                        </button>
                      ))}
                    </div>
                    <h3>
                      原件保留 · {source.demands} 项需求 · {source.lights}{" "}
                      组灯控
                    </h3>
                    <p>
                      路网 {source.nets.join("、")}
                      <br />
                      路线 {source.routes.join("、") || "无"}
                      <br />
                      附加 {source.extra.join("、") || "无"}
                      <br />
                      其他仅归档 {source.others.join("、") || "无"}
                    </p>
                    {source.skipped.length > 0 && (
                      <p>无法转绘 {source.skipped.join("、")}</p>
                    )}
                    <div className="sumo-actions">
                      <button
                        className="primary"
                        disabled={!!p.sumo || !draft?.value}
                        onClick={() => apply(draft!.value!)}
                      >
                        <Check />
                        添加到画布
                      </button>
                      <button
                        onClick={() => save(source.data, "ViaFlow-original")}
                      >
                        <Download />
                        原件 ZIP
                      </button>
                    </div>
                    {p.sumo && (
                      <p>当前画布已关联原件。要添加另一工程，请新建画布。</p>
                    )}
                    {draft?.error && <p role="alert">{draft.error}</p>}
                  </>
                )}
              </section>
            ) : (
              <section>
                <label>
                  长度标定 · 米 / 画布像素
                  <input
                    type="number"
                    step="any"
                    placeholder="例如 200 米 ÷ 400 像素 = 0.5"
                    value={meter}
                    onChange={(e) => {
                      reset();
                      scale(e.target.value);
                    }}
                  />
                </label>
                <h3>可见道路 · 每方向车道与限速 km/h</h3>
                <div className="sumo-list">
                  {roads.map((r, k) => (
                    <div key={k} className={focus === k ? "on" : ""}>
                      <button onClick={() => select(k)} title={r.name}>
                        E{k + 1} {r.name} ·{" "}
                        {explicit(p)
                          ? [
                              r.segment.forward ?? "—",
                              r.segment.reverse ?? "—",
                            ].join("/")
                          : (r.lanes ?? "?")}{" "}
                        车道
                      </button>
                      <select
                        disabled={explicit(p)}
                        aria-label={r.name + "方向"}
                        value={specs[k].direction}
                        onChange={(e) =>
                          patch(k, {
                            direction: e.target.value as RoadSpec["direction"],
                          })
                        }
                      >
                        <option value="forward">正向</option>
                        <option value="reverse">反向</option>
                        <option value="bidirectional">双向</option>
                      </select>
                      <input
                        aria-label={r.name + "限速"}
                        type="number"
                        value={specs[k].speed || ""}
                        onChange={(e) => patch(k, { speed: +e.target.value })}
                      />
                    </div>
                  ))}
                </div>
                <p>
                  {explicit(p)
                    ? "按已确认路段与禁转生成，缺项请返回道路属性补齐。"
                    : "旧版任务假设：重合端点相连，未标方向暂按正向，请核实。"}
                  新路默认 50 km/h。双向反程在编号后加
                  r。无方案节点按同编号车道连接，排除掉头。
                </p>
                <label>
                  发车间隔（秒）与路径 · 每行一组
                  <textarea
                    rows={2}
                    placeholder="5 E1 E2"
                    value={routes}
                    onChange={(e) => {
                      reset();
                      route(e.target.value);
                    }}
                  />
                </label>
                <p>从 0 秒发车至评价结束。断面交通量不参与推断。</p>
                {info && (
                  <details>
                    <summary>核对 {info.conns.length} 条连接与信号流向</summary>
                    <pre>
                      {info.conns.join("\n") +
                        "\n" +
                        JSON.stringify(info.signals, null, 2)}
                    </pre>
                  </details>
                )}
              </section>
            )}

            <section>
              <h3>基准运行 · 秒</h3>
              <div className="sumo-fields">
                {options("warm", "预热")}
                {options("span", "评价")}
                {options("clear", "清空")}
                {options("seed", "种子")}
                <label>
                  步长
                  <select
                    value={settings.step}
                    onChange={(e) => {
                      reset();
                      configure({ ...settings, step: +e.target.value });
                    }}
                  >
                    {[1, 0.5, 0.2, 0.1].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                回放采集
                <select
                  value={settings.replay === false ? "off" : "on"}
                  onChange={(e) => {
                    reset();
                    configure({ ...settings, replay: e.target.value === "on" });
                  }}
                >
                  <option value="on">逐步记录车辆和信号 · 适合小型工程</option>
                  <option value="off">仅基准统计 · 不采集回放</option>
                </select>
              </label>
              {problem ? (
                <p role="alert">{problem}</p>
              ) : (
                <label className="sumo-agree">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={!canvas && !source}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  {canvas
                    ? "已核对标定、方向、车道、连接、信号与发车假设"
                    : "按原件输入运行副本，忽略画布修改与原配置的时间、输出及其他选项"}
                </label>
              )}
              {!local && (
                <div className="sumo-help">
                  本机运行需 Python 3.10+ 和 SUMO。把脚本放到 ViaFlow.html
                  旁，执行 <code>python viaflow_sumo.py</code>{" "}
                  并访问终端网址。也可直接运行任务包。
                  <button
                    onClick={() =>
                      download(new Blob([runner]), "viaflow_sumo.py")
                    }
                  >
                    <Download />
                    下载本机脚本
                  </button>
                </div>
              )}
            </section>
          </fieldset>
          {error && (
            <div ref={alert} role="alert">
              {error}
            </div>
          )}
          <footer>
            {busy ? (
              <button
                className="outline"
                onClick={() => {
                  cancel();
                  working(false);
                  fail("已请求中止，旧结果将忽略");
                }}
              >
                <Square />
                取消运行
              </button>
            ) : (
              <>
                <button
                  className={local ? "outline" : "primary"}
                  disabled={!ready}
                  onClick={() => {
                    try {
                      save(job(), "ViaFlow-job");
                    } catch (e) {
                      fail(message(e));
                    }
                  }}
                >
                  <Download />
                  下载任务包
                </button>
                {local && (
                  <button className="primary" disabled={!ready} onClick={run}>
                    <Play />
                    运行基准
                  </button>
                )}
              </>
            )}
          </footer>
        </aside>
      </div>
    </main>
  );
}
