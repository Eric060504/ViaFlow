import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type RefObject,
  type MutableRefObject,
} from "react";
import {
  ArrowUp,
  Paperclip,
  PanelLeftClose,
  Sparkles,
  ScanLine,
  Settings2,
  X,
  Undo2,
  Check,
  LocateFixed,
  ChevronRight,
} from "lucide-react";
import { ModelDialog, type Context } from "./ModelDialog";
import type { ModelSession } from "./useModelSettings";
import { readSettings, credential } from "../../packages/project/modelSettings";
import {
  defaults,
  type Profile,
  type Slot,
} from "../../packages/project/assistant";
import { agentTask, context, levels } from "../../packages/project/agent";
import {
  AskModel,
  Clarify,
  execute,
  type Task,
} from "../../packages/core/agent";
import { localPlan } from "../../packages/core/intent";
import {
  networkQuestion,
  reviewNetwork,
  type ReviewRow,
} from "../../packages/core/network";
import { type Project, type Item, midpoint } from "../../packages/core/model";
import "./agent.css";

type Entry = {
  user?: boolean;
  text: string;
  refs?: string[];
  rows?: ReviewRow[];
};
import { askMap } from "../../packages/core/questions";
export type Thread = {
  entries: Entry[];
  refs: string[];
  started: boolean;
  previousAttribute?: string;
  value: string;
};
type AIProps = Context & {
  ai: RefObject<HTMLInputElement>;
  help: boolean;
  H: (v: boolean) => void;
  initialTask?: string;
  thread: MutableRefObject<Thread>;
  output: (kind: string) => void;
  upload: (f: File) => Promise<void>;
  current: () => Project;
  show: (v?: Project) => void;
  commit: (v: Project) => void;
  undo: () => void;
  panelWidth: number;
  resize: (w: number) => void;
  focus: boolean;
};
type Pending = {
  mapReview?: boolean;
  readOnly: boolean;
  text: string;
  base: Project;
  selection: string[];
  summary: string;
  slot: Slot;
  profile: Profile;
  hasKey: boolean;
};
export function Assistant(props: AIProps) {
  const {
    p,
    ids,
    active,
    select,
    say,
    ai,
    help,
    H,
    initialTask,
    thread,
    show,
    focus,
  } = props;
  const memory = thread.current;
  const [value, set] = useState(memory.value),
    [entries, log] = useState(memory.entries);
  const [dialog, open] = useState<"image" | "settings" | "center">(),
    [session, setSession] = useState<ModelSession>();
  const [draft, preview] = useState<{
      task: Task;
      base: Project;
      text: string;
    }>(),
    [original, compare] = useState(false);
  const [choices, ask] = useState<Item[]>([]),
    [pending, authorize] = useState<Pending>();
  const [busy, run] = useState(false),
    [held, pause] = useState(false),
    [progress, status] = useState<string[]>([]);
  const [mode, route] = useState("自动"),
    [compat, compatible] = useState(false),
    [level, tune] = useState<keyof typeof levels>("均衡");
  const [seconds, timeout] = useState(150),
    [cost, cap] = useState(""),
    [inPrice, priceIn] = useState(""),
    [outPrice, priceOut] = useState("");
  const job = useRef<AbortController>(),
    paused = useRef(false),
    mounted = useRef(true),
    scroller = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null);
  const selected = p.items.filter((i) => ids.includes(i.id));
  const change = (s: string) => {
    memory.value = s;
    set(s);
  };
  const add = (
    text: string,
    user = false,
    refs?: string[],
    rows?: ReviewRow[],
  ) => {
    memory.entries = [...memory.entries.slice(-59), { text, user, refs, rows }];
    log(memory.entries);
  };
  function stop() {
    show();
    job.current?.abort();
    job.current = undefined;
    paused.current = false;
    pause(false);
    run(false);
    status([]);
  }
  function discard() {
    preview(undefined);
    show();
    compare(false);
    authorize(undefined);
    ask([]);
  }
  function recover(text: string) {
    if (!memory.value) change(text);
  }
  useLayoutEffect(() => {
    mounted.current = true;
    if (initialTask && !memory.started) {
      memory.started = true;
      submit(initialTask);
    }
    return () => {
      mounted.current = false;
      job.current?.abort();
      show();
    };
  }, []);
  useEffect(() => {
    if (
      (draft && draft.base !== p) ||
      (pending && pending.base !== p) ||
      job.current
    ) {
      const t = draft?.text || pending?.text;
      stop();
      discard();
      if (t) recover(t);
      add("工程已变化，旧任务已停止。请按最新画布重新发送。");
    }
  }, [p]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries, help, draft, pending, progress, choices]);
  function accept(task: Task) {
    show();
    preview(undefined);
    compare(false);
    memory.refs = task.refs;
    const fields: Record<string, string> = {
      volume: "交通量",
      width: "线宽",
      capacity: "容量",
      lanes: "车道数",
    };
    const changedFields = task.steps.filter((s) => fields[s.op]);
    memory.previousAttribute =
      changedFields.length === 1 && task.steps.at(-1) === changedFields[0]
        ? fields[changedFields[0].op]
        : undefined;
    props.commit(task.project);
    select([]);
    add("已应用 · " + task.notes.join("\n"), false, task.refs);
  }
  function finish(task: Task, text: string, model = false) {
    if (task.project === p) {
      memory.refs = task.refs;
      memory.previousAttribute = undefined;
      add(task.notes.join("\n"), false, task.refs);
      if (task.steps.at(-1)?.op === "find") select(task.refs);
    } else if (
      !model &&
      task.steps.length === 1 &&
      task.changes.length === 1 &&
      task.refs.length === 1 &&
      [
        "width",
        "volume",
        "lanes",
        "direction",
        "capacity",
        "name",
        "color",
      ].includes(task.steps[0].op)
    ) {
      accept(task);
    } else {
      preview({ task, text, base: p });
      show(task.project);
    }
  }
  function problem(error: unknown, text: string) {
    if (error instanceof Clarify) ask(error.choices);
    add(error instanceof Error ? error.message : "任务未完成，请重试");
    recover(text);
  }
  async function submit(raw: string, selection = ids) {
    const text = raw.trim();
    if (!text || busy || draft || pending) return;
    H(true);
    ask([]);
    ai.current?.blur();
    const questionOnly = mode === "只读问答";
    if (
      !questionOnly &&
      /^(?:导出|下载|保存)(?:高清)?(工程|图片|PNG|SVG|图纸|PDF)$/i.test(text)
    ) {
      const kind = text
        .replace(/^(?:导出|下载|保存)(?:高清)?/, "")
        .toUpperCase();
      props.output(kind === "图片" ? "PNG" : kind);
      change("");
      return;
    }
    if (
      !questionOnly &&
      /(?:识别|提取|描绘).*(?:底图|图片|截图|地图)|从底图|照着图|底图识别/.test(
        text,
      ) &&
      !/问题|检查|诊断/.test(text) &&
      mode !== "仅本机"
    ) {
      change(text);
      open("image");
      return;
    }
    const history = memory.entries.filter((e) => e.user).map((e) => e.text);
    add(text, true);
    change("");
    try {
      let report;
      const local = askMap(p, text, selection, memory.refs, questionOnly);
      if (local && local.project !== p) {
        finish(
          {
            project: local.project,
            refs: local.refs,
            steps: [],
            changes: local.refs,
            notes: local.parts.map((x) => x.text),
          },
          text,
          true,
        );
        return;
      }
      if (local || questionOnly || networkQuestion(text)) {
        report = local ?? reviewNetwork(p, text, selection, memory.refs);
        memory.refs = report.refs;
        memory.previousAttribute = undefined;
        for (const part of report.parts)
          add(part.text, false, part.refs, part.rows);
        if (
          (local && !local.canReview) ||
          mode === "仅本机" ||
          (mode === "自动" &&
            !/建议|如何|为什么|为何|原因|怎么|优化|改善|评价|合理|假如|如果|优先|解释|影响|分析一下.*方案|可行|风险|是否适合|设计.*问题|严重|分析.*结构|注意什么|诊断.*原因/.test(
              text,
            ))
        )
          return;
      } else if (mode !== "模型") {
        try {
          const short = text
            .replace(/\s+/g, "")
            .match(
              /^再?((?:提高|增加|降低|减少|改成|改为)\d+(?:\.\d+)?(?:%|％|像素|px)?)$/,
            );
          const steps = localPlan(
            p,
            short && memory.previousAttribute && !selection.length
              ? "它的" + memory.previousAttribute + short[1]
              : text,
          );
          if (
            selection.length &&
            /这条路|这些道路|这个路口|这个对象/.test(text) &&
            steps[0]?.target === "last"
          )
            steps[0].target = "selected";
          const task = execute(p, selection, memory.refs, steps, active.id);
          finish(task, text);
          return;
        } catch (e) {
          if (!(e instanceof AskModel) || mode === "仅本机") throw e;
        }
      }
      const settings = await readSettings().catch(() => ({
        slot: "free" as const,
        saved: {} as ModelSession["saved"],
      }));
      if (
        !mounted.current ||
        props.current() !== p ||
        memory.entries.filter((e) => e.user).at(-1)?.text !== text
      )
        return;
      const slot = settings.slot,
        entry = settings.saved[slot],
        profile = entry?.profile ?? defaults[slot];
      cap("");
      priceIn("");
      priceOut("");
      authorize({
        mapReview: !!local,
        readOnly: !!report,
        slot,
        profile,
        hasKey: !!entry?.hasKey,
        text,
        base: p,
        selection,
        summary: local
          ? local.reviewSummary()
          : report
            ? report.summary()
            : context(p, selection, memory.refs, history),
      });
    } catch (e) {
      problem(e, text);
    }
  }
  async function send(q: Pending) {
    if (job.current || q.base !== props.current()) return;
    const controller = new AbortController();
    job.current = controller;
    authorize(undefined);
    run(true);
    status([]);
    const valid = () =>
      mounted.current &&
      job.current === controller &&
      !controller.signal.aborted &&
      props.current() === p;
    try {
      const key = q.hasKey ? await credential(q.slot, q.profile) : "";
      if (!valid()) return;
      const result = await agentTask({
        ...q,
        key,
        p,
        last: memory.refs,
        layerId: active.id,
        seconds,
        budget:
          q.slot !== "free" && cost
            ? {
                max: Number(cost),
                input: Number(inPrice),
                output: Number(outPrice),
              }
            : undefined,
        draft: (candidate) => {
          if (valid()) show(candidate);
        },
        limit: q.readOnly ? 1 : levels[level],
        compat,
        signal: controller.signal,
        wait: async () => {
          while (paused.current && valid())
            await new Promise((resolve) => setTimeout(resolve, 110));
          controller.signal.throwIfAborted();
        },
        progress: (line) => {
          if (valid()) status((a) => [...a, line]);
        },
      });
      if (!valid()) return;
      show();
      add(
        (result.answer
          ? (q.mapReview && result.calls
              ? "模型选出的核对建议\n"
              : q.readOnly
                ? "模型解读 · 供核对\n"
                : "模型建议 · ") +
            result.answer +
            "\n"
          : "") +
          result.calls +
          " 次请求" +
          (result.tokens ? " · " + result.tokens + " tokens" : "") +
          " · " +
          (result.task ? "已核对工具结果" : "未修改画布") +
          (result.reserved ? " · 估算预留 " + result.reserved.toFixed(5) : ""),
      );
      if (result.task) finish(result.task, q.text, true);
    } catch (e) {
      if (valid()) {
        show();
        problem(e, q.text);
      }
    } finally {
      if (job.current === controller) stop();
    }
  }
  const samples = p.items.length
    ? [
        mode === "仅本机" ? "检查当前路网" : "建议优先核对哪里？",
        selected.length ? "检查选中的对象" : "哪些道路缺数据？",
        "哪条路的饱和度最高？",
        "路网诊断",
      ]
    : ["画一个三横四纵的路网", "新建十字路口", "绘制二横二纵，应用论文风格"];
  const visible = help && !focus;
  function attach(f?: File) {
    if (!f || !f.type.startsWith("image/"))
      return say("请添加一张图片作为底图");
    if (draft || pending || busy) return say("请先完成或停止当前任务");
    H(true);
    props.upload(f);
  }
  return (
    <>
      <aside
        className={visible ? "agent-panel" : "float assistant agent-closed"}
        hidden={focus}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          attach(e.dataTransfer.files[0]);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !dialog && !e.nativeEvent.isComposing) {
            e.stopPropagation();
            if (draft || pending) {
              recover(draft?.text || pending?.text || "");
              discard();
            } else H(false);
          }
        }}
      >
        {visible && (
          <>
            <div className="agent-head">
              <Sparkles />
              <b>路绘助手</b>
              {!!entries.length && (
                <button
                  title="清空本次对话"
                  disabled={busy || !!draft || !!pending}
                  onClick={() => {
                    if (confirm("清除当前对话和引用？画布与撤销记录将保留。")) {
                      memory.entries = [];
                      memory.refs = [];
                      memory.previousAttribute = undefined;
                      log([]);
                      ask([]);
                      change("");
                    }
                  }}
                >
                  清空
                </button>
              )}
              <button
                title="模型设置"
                onClick={() => open("center")}
                disabled={busy || !!draft || !!pending}
              >
                <Settings2 />
              </button>
              <button title="收起助手" onClick={() => H(false)}>
                <PanelLeftClose />
              </button>
            </div>
            <div
              role="separator"
              aria-label="调整对话宽度"
              className="agent-resize"
              onPointerDown={(e) =>
                e.currentTarget.setPointerCapture(e.pointerId)
              }
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  props.resize(Math.min(490, Math.max(300, e.clientX - 16)));
              }}
            />
            <div ref={scroller} className="agent-log" aria-live="polite">
              {!entries.length && (
                <div className="agent-welcome">
                  <h3>
                    {p.items.length
                      ? "想了解这张路网的哪一部分？"
                      : "从哪里开始？"}
                  </h3>
                  <p>
                    {p.items.length
                      ? "直接问整张图，或选中道路、路口再问。只读问答可请模型解读。"
                      : "先在画布上画路，或说出绘图需求。画好后可检查路网。"}
                  </p>
                  {samples.map((t) => (
                    <button key={t} onClick={() => submit(t)}>
                      {t}
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              )}
              {entries.map((e, i) => (
                <div
                  key={i}
                  className={e.user ? "agent-question" : "agent-reply"}
                >
                  {e.rows ? (
                    <div className="network-results">
                      <b>{e.text.split("\n")[0]}</b>
                      {e.rows.map((row, rowIndex) => (
                        <button
                          key={rowIndex}
                          title={"定位" + row.name}
                          disabled={!p.items.some((i) => i.id === row.id)}
                          onClick={() => select([row.id])}
                        >
                          <span>{row.name}</span>
                          <strong>{row.value}</strong>
                          <small>{row.basis}</small>
                        </button>
                      ))}
                    </div>
                  ) : (
                    e.text
                  )}
                  {!!e.refs?.length && (
                    <button
                      onClick={() =>
                        select(
                          e.refs!.filter((id) =>
                            p.items.some((i) => i.id === id),
                          ),
                        )
                      }
                    >
                      <LocateFixed />
                      定位 {e.refs.length} 项
                    </button>
                  )}
                </div>
              ))}
              {choices.map((i) => {
                const pt = midpoint(i.points);
                return (
                  <button
                    className="agent-option"
                    key={i.id}
                    onClick={() => {
                      select([i.id]);
                      submit(value, [i.id]);
                    }}
                  >
                    {i.name} · {Math.round(pt.x)}, {Math.round(pt.y)}
                  </button>
                );
              })}
              {pending && (
                <section className="task-box">
                  <b>
                    {pending.mapReview
                      ? "允许模型选择一条核对建议？"
                      : pending.readOnly
                        ? "允许模型只读解读路网？"
                        : "允许本次任务联网？"}
                  </b>
                  <div>{pending.profile.model}</div>
                  <small>{pending.profile.endpoint}</small>
                  <p>
                    {pending.slot === "free"
                      ? "免费试用可能记录输入。请勿发送个人或保密资料。"
                      : "服务可能按量计费。"}
                    {pending.mapReview
                      ? "只发送本次问题、本机结论、最多 80 项证据和候选建议。仅请求一次，模型不能改写结论或修改画布。"
                      : pending.readOnly
                        ? "只发送本次提问、本机检查结果和最多 80 项道路、路口摘要。不发图片和历史，不开放修改工具。仅请求 1 次。"
                        : "发送本次指令、最近四条需求、最多 80 项对象摘要和本轮工具反馈，不含图片。"}
                  </p>
                  <details>
                    <summary>核对工程摘要与上下文</summary>
                    <pre>
                      {JSON.stringify(JSON.parse(pending.summary), null, 2)}
                    </pre>
                  </details>
                  {!pending.readOnly && (
                    <>
                      <label>
                        调用上限{" "}
                        <select
                          value={level}
                          onChange={(e) =>
                            tune(e.target.value as keyof typeof levels)
                          }
                        >
                          {Object.entries(levels).map(([k, v]) => (
                            <option key={k} value={k}>
                              {k} · {v} 次
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={compat}
                          onChange={(e) => compatible(e.target.checked)}
                        />{" "}
                        兼容计划
                      </label>
                    </>
                  )}
                  <details>
                    <summary>时限与费用控制</summary>
                    <label>
                      时限（秒）
                      <input
                        aria-label="任务时限"
                        type="number"
                        min={15}
                        max={300}
                        value={seconds}
                        onChange={(e) => timeout(Number(e.target.value))}
                      />
                    </label>
                    {pending.slot !== "free" && (
                      <>
                        <label>
                          本轮预算
                          <input
                            type="number"
                            min="0"
                            placeholder="可选，与单价同币种"
                            value={cost}
                            onChange={(e) => cap(e.target.value)}
                          />
                        </label>
                        {cost && (
                          <>
                            <label>
                              每百万输入单价
                              <input
                                type="number"
                                min="0"
                                value={inPrice}
                                onChange={(e) => priceIn(e.target.value)}
                              />
                            </label>
                            <label>
                              每百万输出单价
                              <input
                                type="number"
                                min="0"
                                value={outPrice}
                                onChange={(e) => priceOut(e.target.value)}
                              />
                            </label>
                            <small>
                              按你填写的最高单价和请求大小预留，费用为估计，不限制服务商实际扣费。
                            </small>
                          </>
                        )}
                      </>
                    )}
                  </details>
                  <small>
                    每次最多 1600 输出 tokens，限时 {seconds}{" "}
                    秒。费用以服务商账单为准。
                  </small>
                  <div className="row">
                    <button
                      onClick={() => {
                        recover(pending.text);
                        discard();
                      }}
                    >
                      返回修改
                    </button>
                    <button className="primary" onClick={() => send(pending)}>
                      授权本次任务
                    </button>
                  </div>
                </section>
              )}
              {busy && (
                <section className="task-box">
                  <b>{held ? "等待继续" : "正在执行"}</b>
                  {progress.map((s, j) => (
                    <div key={j}>{s}</div>
                  ))}
                  <div className="row">
                    <button
                      onClick={() => {
                        paused.current = !held;
                        pause(!held);
                      }}
                    >
                      {held ? "继续执行" : "暂停后续步骤"}
                    </button>
                    <button
                      onClick={() => {
                        stop();
                        add("已停止，画布未改变。");
                        recover(
                          entries.filter((e) => e.user).at(-1)?.text || "",
                        );
                      }}
                    >
                      停止任务
                    </button>
                  </div>
                </section>
              )}
              {draft && (
                <section className="task-box">
                  <b>
                    {original ? "查看原图" : "预览修改"} ·{" "}
                    {draft.task.steps.length || 1} 步
                  </b>
                  {draft.task.notes.map((t, j) => (
                    <div key={j}>
                      {j + 1}. {t}
                    </div>
                  ))}
                  <button
                    onClick={() => {
                      show(original ? draft.task.project : undefined);
                      compare(!original);
                    }}
                  >
                    {original ? "回到预览" : "对比原图"}
                  </button>
                  <div className="row">
                    <button
                      onClick={() => {
                        discard();
                        recover(draft.text);
                        add("已放弃草稿，原图未变。");
                      }}
                    >
                      取消
                    </button>
                    <button
                      className="primary"
                      onClick={() => {
                        if (props.current() === draft.base) accept(draft.task);
                      }}
                    >
                      <Check />
                      应用修改
                    </button>
                  </div>
                </section>
              )}
            </div>
            <div className="agent-links">
              {p.items.length > 0 && (
                <button
                  disabled={busy || !!draft || !!pending}
                  onClick={() =>
                    submit(
                      p.topology.roads.length || p.topology.crossings.length
                        ? "路网诊断"
                        : "检查当前路网",
                    )
                  }
                >
                  <ScanLine />
                  检查路网
                </button>
              )}
              <button
                aria-label="自选模型与底图识别"
                disabled={busy || !!draft || !!pending}
                onClick={() => open("settings")}
              >
                <Settings2 />
                模型
              </button>
              {p.image && !p.items.length && (
                <button
                  disabled={busy || !!draft || !!pending}
                  onClick={() => open("image")}
                >
                  <ScanLine />
                  识别底图
                </button>
              )}
              <button
                disabled={busy || !!draft || !!pending}
                onClick={() => props.undo()}
              >
                <Undo2 />
                撤销
              </button>
            </div>
          </>
        )}
        <form
          className="agent-compose"
          onSubmit={(e) => {
            e.preventDefault();
            submit(value);
          }}
        >
          {visible && !!selected.length && (
            <button
              type="button"
              className="agent-ref"
              onClick={() => select([])}
            >
              {selected[0].name}
              {selected.length > 1 ? " 等 " + selected.length + " 项" : ""}
              <X />
            </button>
          )}
          <div className="row">
            <button
              type="button"
              title={visible ? "添加底图" : "智能编辑 Ctrl+K"}
              onClick={() => (visible ? file.current?.click() : H(true))}
            >
              {visible ? <Paperclip /> : <Sparkles />}
            </button>
            <input
              type="file"
              accept="image/*"
              hidden
              ref={file}
              onChange={(e) => {
                attach(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <input
              ref={ai}
              value={value}
              aria-label="智能编辑"
              maxLength={2000}
              onFocus={() => H(true)}
              onChange={(e) => change(e.target.value)}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  attach(e.clipboardData.files[0]);
                }
              }}
              placeholder={
                busy || draft
                  ? "补充要求，重新规划…"
                  : selected.length
                    ? "询问或编辑选中对象…"
                    : "问路网，或描述绘图需求…"
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.nativeEvent.isComposing)
                  e.preventDefault();
              }}
            />
            <button
              className="agent-send"
              title="发送任务"
              disabled={!value.trim() || !!pending || busy || !!draft}
            >
              <ArrowUp />
            </button>
          </div>
          {visible && (
            <div className="agent-mode">
              <select
                aria-label="执行方式"
                value={mode}
                onChange={(e) => route(e.target.value)}
                disabled={busy || !!pending}
              >
                {["自动", "只读问答", "仅本机", "模型"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              {(busy || draft) && value.trim() ? (
                <button
                  type="button"
                  onClick={() => {
                    const old =
                      draft?.text ||
                      entries.filter((e) => e.user).at(-1)?.text ||
                      "";
                    stop();
                    discard();
                    change(old + "，" + value);
                    add("原任务已停，已合并补充要求，请核对后发送。");
                  }}
                >
                  停止并补充
                </button>
              ) : (
                <small>
                  {mode === "仅本机"
                    ? "不会发送联网请求"
                    : mode === "只读问答"
                      ? "只问不改 · 外发前确认"
                      : "外发前确认范围"}
                </small>
              )}
            </div>
          )}
        </form>
      </aside>
      {dialog && (
        <ModelDialog
          {...{
            p,
            ids,
            active,
            applyModel: props.applyModel,
            select,
            say,
            session,
            setSession,
          }}
          settingsOnly={dialog === "center"}
          initialText={value}
          startImage={dialog === "image"}
          close={() => open(undefined)}
        />
      )}
    </>
  );
}
