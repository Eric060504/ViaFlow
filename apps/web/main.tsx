import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Plus,
  ArrowUp,
  Sparkles,
  FolderOpen,
  ImagePlus,
  Settings2,
  Sun,
  Moon,
  Monitor,
  ArrowUpRight,
  Trash2,
  X,
  Layers3,
  MapPin,
  Route,
  LayoutGrid,
  Clock3,
} from "lucide-react";
import {
  blank,
  uid,
  upgrade,
  validate,
  type Project,
} from "../../packages/core/model";
import { bitmap, unpack, loadImage } from "../../packages/project/files";
import {
  recent,
  read,
  remove,
  save,
  type Recent,
} from "../../packages/project/store";
import { example, subtitles, names } from "../../examples";
import { Scene, raster } from "../../packages/renderer/Scene";
import Editor from "./Editor";
import "./style.css";
export function Logo() {
  return (
    <svg viewBox="0 0 36 36" width="32" height="32" aria-label="路绘标志">
      <path
        fill="currentColor"
        d="M0 5h9l10 21-3 6h-4zM15 5h7l-3.5 8zM27 5h9L23 32h-5l6-13-2-4z"
      />
    </svg>
  );
}
function Network() {
  return (
    <svg
      className="network"
      viewBox="0 0 1400 410"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden
    >
      <defs>
        <pattern
          id="grid"
          width="80"
          height="54"
          patternTransform="rotate(-33)"
          patternUnits="userSpaceOnUse"
        >
          <rect
            x="3"
            y="3"
            width="73"
            height="47"
            rx="6"
            stroke="currentColor"
            opacity=".42"
          />
          <path stroke="currentColor" opacity=".28" d="M36 3V50M3 30H36" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
      {[0, 1].map((k) => (
        <g key={k} transform={k ? "translate(1400,414) rotate(180)" : ""}>
          <path
            d="M-25 367 Q90 368 162 249 T464 70L590 -46M-30 100L360 380L500 470M-40 16L106 135Q220 200 370 132T500 12M80 460L154 320L90 180L238 -40"
            stroke="currentColor"
            strokeWidth={5}
          />
          <path
            d="M-10 212 C90 230 157 293 258 214 S390 84 532 94"
            stroke="#689df8"
            strokeWidth="3"
          />
          <path
            d="M32 -25 L158 166 Q218 239 258 214 L511 406"
            stroke="#86b5fa"
            strokeWidth="2"
          />
          {[
            [82, 238],
            [258, 214],
            [158, 166],
            [375, 116],
            [394, 317],
          ].map(([cx, cy], j) => (
            <circle
              key={j}
              cx={cx}
              cy={cy}
              r={j === 1 ? 8 : 5}
              fill="var(--panel)"
              stroke="#3679ec"
              strokeWidth="3"
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
const samples = [0, 1, 2].map(example);
function Home({
  start,
  open,
  file,
  setTheme,
  theme,
  fail,
}: {
  start: (p: Project, task: string) => void;
  open: (p: Project) => void;
  file: (images?: boolean) => void;
  setTheme: (v: string) => void;
  theme: string;
  fail: (e: unknown) => void;
}) {
  const [request, type] = useState(""),
    [attachment, attach] = useState<File>();
  const upload = useRef<HTMLInputElement>(null);
  async function begin(task = request) {
    try {
      const p = attachment
        ? {
            ...blank(attachment.name.replace(/\.[^.]+$/, "")),
            ...(await bitmap(attachment)),
          }
        : blank();
      if (attachment && !task.trim()) open(p);
      else start(p, task.trim());
    } catch (e) {
      fail(e);
    }
  }
  const [list, set] = useState<Recent[]>([]),
    [settings, toggle] = useState(false),
    [all, expand] = useState(false);
  useEffect(() => {
    recent().then(set).catch(fail);
  }, []);
  return (
    <main className="home" onClick={() => toggle(false)}>
      <header>
        <strong className="brand">
          <Logo />
          路绘 <span>ViaFlow</span>
        </strong>
        <button
          title="外观设置"
          onClick={(e) => {
            e.stopPropagation();
            toggle(!settings);
          }}
        >
          <Settings2 />
        </button>
        {settings && (
          <div className="float theme">
            <small>界面外观</small>
            {[Sun, Moon, Monitor].map((Icon, k) => (
              <button
                className={theme === ["light", "dark", "auto"][k] ? "on" : ""}
                key={k}
                onClick={() => setTheme(["light", "dark", "auto"][k])}
              >
                <Icon />
                {["浅色", "深色", "跟随系统"][k]}
              </button>
            ))}
          </div>
        )}
      </header>
      <section className="hero">
        <Network />
        <div className="intro">
          <h1>今天想画什么交通图？</h1>
          <form
            className="launch-agent"
            onSubmit={(e) => {
              e.preventDefault();
              begin();
            }}
            onDrop={(e) => {
              const f = e.dataTransfer.files[0];
              if (f?.type.startsWith("image/")) {
                e.preventDefault();
                e.stopPropagation();
                attach(f);
              }
            }}
          >
            <textarea
              aria-label="描述绘图需求"
              value={request}
              maxLength={2000}
              onChange={(e) => type(e.target.value)}
              placeholder="例如，画一个三横四纵的路网，再应用论文风格…"
              onPaste={(e) => {
                const f = e.clipboardData.files[0];
                if (f?.type.startsWith("image/")) {
                  e.preventDefault();
                  attach(f);
                }
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  if (request.trim() || attachment) begin();
                }
              }}
            />
            <div>
              <input
                ref={upload}
                hidden
                type="file"
                accept="image/*"
                onChange={(e) => {
                  attach(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() =>
                  attachment ? attach(undefined) : upload.current?.click()
                }
              >
                {attachment ? <X /> : <ImagePlus />}
                <span>{attachment?.name || "添加底图"}</span>
              </button>
              <small>
                <Sparkles /> 本机优先 · 联网前确认
              </small>
              <button
                type="submit"
                aria-label="开始绘图"
                className="agent-send"
                disabled={!request.trim() && !attachment}
              >
                <ArrowUp />
              </button>
            </div>
          </form>
          <div className="starters">
            {[
              "画一个三横四纵的路网",
              "新建十字路口",
              "绘制二横二纵，应用论文风格",
            ].map((t) => (
              <button key={t} onClick={() => (attachment ? type(t) : begin(t))}>
                {t}
              </button>
            ))}
          </div>
          <div className="home-actions">
            <button onClick={() => open(blank())}>
              <Plus />
              新建项目
            </button>
            <button onClick={() => file()}>
              <FolderOpen />
              打开项目
            </button>
            <button onClick={() => file(true)}>
              <ImagePlus />
              导入底图
            </button>
          </div>
        </div>
      </section>
      <section className="shelf">
        {list.length > 0 && (
          <>
            <h2>
              <Clock3 />
              最近项目
              {list.length > 3 && (
                <button onClick={() => expand(!all)}>
                  {all ? "收起" : "查看全部"}
                </button>
              )}
            </h2>
            <div className="cards">
              {list.slice(0, all ? undefined : 3).map((r) => (
                <article key={r.id}>
                  <button
                    className="card"
                    onClick={() =>
                      read(r.id)
                        .then((data) => {
                          if (!data) return;
                          const p = validate(upgrade(data));
                          open(
                            p === data
                              ? p
                              : { ...p, id: uid(), name: p.name + " · 0.9.2.1" },
                          );
                        })
                        .catch(fail)
                    }
                  >
                    <div className="preview">
                      <img src={r.thumb} />
                    </div>
                    <div className="info">
                      <b>{r.name}</b>
                      <small>{new Date(r.time).toLocaleString("zh-CN")}</small>
                    </div>
                  </button>
                  <button
                    title="删除本地副本"
                    className="remove"
                    onClick={() => {
                      if (
                        confirm(
                          "删除本机副本「" +
                            r.name +
                            "」？已下载文件不受影响。",
                        )
                      )
                        remove(r.id)
                          .then(() => set(list.filter((x) => x !== r)))
                          .catch(fail);
                    }}
                  >
                    <Trash2 />
                  </button>
                </article>
              ))}
            </div>
          </>
        )}
        <h2>
          <LayoutGrid />
          从示例开始<small>演示数据 · 打开可编辑副本</small>
        </h2>
        <div className="cards">
          {samples.map((p, k) => {
            const Icon = [Route, Layers3, MapPin][k];
            return (
              <button key={k} className="card" onClick={() => open(example(k))}>
                <div className="preview">
                  <svg
                    viewBox="0 0 1200 760"
                    preserveAspectRatio="xMidYMid slice"
                  >
                    <Scene p={p} small />
                  </svg>
                </div>
                <div className="info">
                  <span className={"badge b" + k}>
                    <Icon />
                  </span>
                  <div>
                    <b>{names[k]}</b>
                    <small>{subtitles[k]}</small>
                  </div>
                  <ArrowUpRight />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
let pending = Promise.resolve();
function App() {
  const [start, launch] = useState<{ id: string; text: string }>();
  const [p, change] = useState<Project | null>(null),
    [theme, set] = useState(localStorage.getItem("theme") || "auto"),
    [notice, say] = useState(""),
    [drag, hover] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    last = useRef<Project | null>(null);
  const fail = (e: unknown) =>
    say(e instanceof Error ? e.message : "操作失败，请检查文件或本机存储");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => say(""), 4800);
      return () => clearTimeout(id);
    }
  }, [notice]);
  function file(images = false) {
    const el = input.current!;
    el.accept =
      "image/png,image/jpeg,image/webp,image/svg+xml" +
      (images ? "" : ",.json,.viaflow");
    el.click();
  }
  async function load(f: File) {
    try {
      const name = f.name.replace(/\.[^.]+$/, "");
      const data = f.type.startsWith("image/")
        ? { ...blank(name), ...(await bitmap(f)) }
        : unpack(new Uint8Array(await f.arrayBuffer()), name);
      if (data.image && !f.type.startsWith("image/"))
        await loadImage(data.image);
      say("");
      change(data);
      if (data.legacy) say("原版配时已原样保留。可选中路口另建配时方案");
    } catch (e) {
      fail(e);
    }
  }
  function persist(data: Project) {
    if (last.current === data) return pending;
    last.current = data;
    pending = pending
      .catch(() => {})
      .then(async () => {
        const c = await raster(data, true);
        await save(data, c.toDataURL("image/jpeg", 0.84));
      });
    pending.catch(() => {
      last.current = null;
      say("本地保存失败，请按 Ctrl+S 下载工程文件");
    });
    return pending;
  }
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault();
        if (!(e.target as Element).closest(".launch-agent,.agent-panel"))
          hover(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) hover(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        hover(false);
        const f = e.dataTransfer.files[0];
        if (f) {
          if (p) {
            try {
              await persist(p);
            } catch {
              return;
            }
          }
          load(f);
        }
      }}
    >
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) load(f);
          e.target.value = "";
        }}
      />
      {p ? (
        <Editor
          key={p.id}
          initial={p}
          initialTask={start?.id === p.id ? start.text : undefined}
          update={change}
          home={() => {
            say("");
            change(null);
            launch(undefined);
          }}
          persist={persist}
          say={say}
          theme={theme}
          setTheme={set}
        />
      ) : (
        <Home
          start={(data, text) => {
            launch({ id: data.id, text });
            change(data);
          }}
          open={change}
          fail={fail}
          file={file}
          theme={theme}
          setTheme={set}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button onClick={() => say("")}>
            <X />
          </button>
        </div>
      )}
      {drag && <div className="drop">松开以打开新项目</div>}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
