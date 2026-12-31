import { useRef, useState, useLayoutEffect } from "react";
import { X, Sparkles, ScanLine, ShieldCheck, Check, Undo2 } from "lucide-react";
import { type Project, type Layer } from "../../packages/core/model";
import {
  grant,
  assertScope,
  modelTool,
  type Scope,
  type Grant,
} from "../../packages/core/commands";
import { writable } from "../../packages/core/drawing";
import { traceMap } from "../../packages/core/map-trace";
import {
  addDrafts,
  reviewable,
  pending,
  type Draft,
  type Area,
} from "../../packages/core/vision";
import {
  crop,
  cropCanvas,
  freeVision,
  hordeVision,
  destination,
  request,
  type Payload,
} from "../../packages/project/assistant";
import { useModelSettings, type ModelSession } from "./useModelSettings";
import { Scene } from "../../packages/renderer/Scene";
import { VisionMap, ReviewList } from "./VisionReview";
import "./assistant.css";

export type Context = {
  p: Project;
  ids: string[];
  active: Layer;
  select: (ids: string[]) => void;
  say: (s: string) => void;
  applyModel: (base: Project, next: Project, pick: string[]) => void;
};
type Props = Context & {
  session?: ModelSession;
  setSession: (s: ModelSession) => void;
  initialText: string;
  startImage?: boolean;
  settingsOnly?: boolean;
  close: () => void;
};
type Proposal = {
  project?: Project;
  title: string;
  summary: string;
  selection: string[];
  targets: string[];
};
const scopes = {
  selected: "选中道路",
  all: "全部可编辑道路",
  view: "全图显示设置",
};
export function ModelDialog({
  p,
  ids,
  active,
  applyModel,
  say,
  select,
  session,
  setSession,
  initialText,
  startImage,
  settingsOnly,
  close,
}: Props) {
  const [base] = useState(p);
  const [text, edit] = useState(initialText),
    [scope, allow] = useState<Scope>("selected");
  const [image, mode] = useState(!!startImage);
  const [problem, report] = useState("");
  const full = { x: 0, y: 0, w: p.w, h: p.h };
  const [area, frame] = useState<Area>(full);
  const [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const [send, setSend] = useState<{ input: Payload; grant?: Grant }>();
  const [agree, consent] = useState(false);
  const [drafts, update] = useState<Draft[]>([]),
    [current, choose] = useState(0);
  const [result, preview] = useState<Proposal>();
  const [original, compare] = useState(false);
  // Preserve the complete previous draft (including user edits) when switching.
  const [beforeTrace, remember] = useState<Draft[]>();
  const traced = beforeTrace !== undefined;
  const ref = useRef<HTMLDialogElement>(null);
  const {
    modelFields,
    profile: configured,
    free,
    saving,
    patch,
    checkProfile,
    getToken,
    usesKey,
  } = useModelSettings(session, setSession, warn);
  const [community, chooseCommunity] = useState(false);
  const profile =
    free && image ? (community ? hordeVision : freeVision) : configured;
  const horde = profile === hordeVision;
  const job = useRef<AbortController>();
  const reviewing = drafts.length > 0;
  const count = drafts.filter(pending).length;
  const protocol = profile.api === "ollama" ? "Ollama" : "OpenAI 兼容";
  const changing = !result && !reviewing && !send;
  function cancel() {
    job.current?.abort();
    job.current = undefined;
    wait(false);
    setSend(undefined);
    consent(false);
    warn("");
  }
  function exit() {
    cancel();
    close();
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => {
      job.current?.abort();
      el.close();
    };
  }, []);
  useLayoutEffect(() => {
    if (base !== p) exit();
  }, [p]);
  useLayoutEffect(() => {
    if (ref.current) ref.current.querySelector("section")!.scrollTop = 0;
  }, [changing, reviewing, !!result]);
  useLayoutEffect(() => {
    if (error)
      ref.current
        ?.querySelector('[role="alert"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [error, changing]);
  async function trace() {
    if (!p.image || !writable(active) || busy) return;
    const token = new AbortController();
    job.current = token;
    wait(true);
    warn("");
    try {
      const canvas = await cropCanvas(p, area);
      if (token.signal.aborted) return;
      const { width, height } = canvas;
      const { data } = canvas
        .getContext("2d")!
        .getImageData(0, 0, width, height);
      const roads = traceMap(data, width, height, area);
      if (!roads.length)
        throw Error("未找到连续的彩色道路，请检查框选范围或试用模型识别。");
      const nodes = drafts.filter((d) => d.kind === "junction");
      if (roads.length + nodes.length > 40)
        throw Error("合计超过 40 项，请缩小范围。");
      remember(drafts);
      update([
        ...roads,
        ...nodes.map((d) => ({ ...d, confidence: null, reviewed: false })),
      ]);
      compare(false);
      choose(0);
    } catch (e) {
      if (!token.signal.aborted)
        warn(e instanceof DOMException ? "底图无法读取" : (e as Error).message);
    } finally {
      if (!token.signal.aborted) wait(false);
    }
  }
  function restoreDraft() {
    update(beforeTrace ?? []);
    remember(undefined);
    warn("");
    compare(false);
    choose(0);
  }
  async function prepare() {
    warn("");
    consent(false);
    const token = new AbortController();
    job.current = token;
    try {
      checkProfile();
      if (image) {
        if (!profile.vision || !writable(active) || !p.image)
          throw Error("请检查底图、图层和模型视觉能力");
        wait(true);
        const png = await crop(p, area);
        if (!token.signal.aborted)
          setSend({ input: { png, area, instruction: text } });
      } else {
        if (!text.trim()) throw Error("请填写指令");
        assertScope(text, scope);
        setSend({ input: { text, scope }, grant: grant(p, ids, scope) });
      }
    } catch (e) {
      if (!token.signal.aborted)
        warn(e instanceof DOMException ? "底图无法裁切" : (e as Error).message);
    } finally {
      if (!token.signal.aborted) wait(false);
    }
  }
  async function run() {
    if (!send || busy || (image && !agree)) return;
    const token = new AbortController();
    job.current = token;
    wait(true);
    warn("");
    try {
      const answer = await request(
        profile,
        send.input,
        free ? "" : await getToken(),
        token.signal,
        horde ? 240000 : undefined,
      );
      if (token.signal.aborted) return;
      if ("png" in send.input) {
        const checked = reviewable(answer, send.input.area);
        compare(false);
        // Community nodes sometimes return high-confidence crossings on
        // parallel streets. Keep their confidence visible, but require review.
        update(
          checked.drafts.map((d) =>
            horde && d.kind === "junction" ? { ...d, requireReview: true } : d,
          ),
        );
        report(
          checked.issues.length
            ? "已保留 " +
                checked.drafts.length +
                " 项，跳过 " +
                checked.issues.length +
                " 项。" +
                checked.issues[0]
            : "",
        );
        choose(0);
      } else {
        const r = modelTool(p, ids, send.grant!, send.input.text, answer);
        preview(
          "project" in r
            ? { ...r, title: r.message, selection: ids }
            : {
                title: r.message,
                summary: "仅更新画布选择",
                selection: r.ids,
                targets: r.ids,
              },
        );
      }
    } catch (e) {
      if (!token.signal.aborted) warn((e as Error).message);
    } finally {
      if (!token.signal.aborted) {
        wait(false);
        setSend(undefined);
        consent(false);
      }
    }
  }
  function check() {
    try {
      const r = addDrafts(p, active.id, drafts);
      preview({
        ...r,
        targets: r.selection,
        title: "添加 " + drafts.length + " 个对象",
        summary:
          "图层 · " +
          active.name +
          (traced ? " / 配色描线，非实测" : " / 模型识别，非实测"),
      });
      warn("");
    } catch (e) {
      warn((e as Error).message);
    }
  }
  const shown = result?.project ?? p;
  const targets = new Set(result?.targets ?? []);
  const originals = new Map(result ? p.items.map((i) => [i.id, i]) : []);
  const affected = result ? shown.items.filter((i) => targets.has(i.id)) : [];
  const caption = settingsOnly
    ? "模型设置"
    : result
      ? "应用前预览"
      : reviewing
        ? "核对识别结果"
        : send
          ? "确认发送内容"
          : "自选模型";
  return (
    <dialog
      className="model-dialog"
      ref={ref}
      aria-label="模型助手"
      onCancel={exit}
    >
      <div className="model-head row">
        <Sparkles />
        <b>{caption}</b>
        {!changing && (
          <small title={profile.model}>
            {traced
              ? "配色描线 · 未发送新请求"
              : protocol + " · " + profile.model}
          </small>
        )}
        <button aria-label="关闭模型助手" onClick={exit}>
          <X />
        </button>
      </div>
      <div className="model-body">
        <div className="model-map">
          {image && !result ? (
            send && "png" in send.input ? (
              <img src={send.input.png} alt="实际发送的底图范围" />
            ) : reviewing && original ? (
              <img src={p.image} alt="识别前原图" />
            ) : (
              <VisionMap
                {...{ p, drafts, current, choose, area, update }}
                frame={(a) => {
                  if (!busy) frame(a);
                }}
              />
            )
          ) : (
            <svg viewBox={"0 0 " + p.w + " " + p.h} aria-label="本机画布预览">
              <Scene p={shown} />
            </svg>
          )}
          {reviewing && !result ? (
            <div className="row">
              <button
                aria-pressed={original}
                onClick={() => compare(!original)}
              >
                {original ? "返回识别结果" : "对比原图"}
              </button>
              <small>{original ? "已隐藏识别线条" : "拖动节点修正位置"}</small>
            </div>
          ) : (
            <small>
              {image && !result
                ? send
                  ? "实际发送的 PNG"
                  : "在底图上拖动框选发送区域"
                : "本机画布 · 不随指令发送"}
            </small>
          )}
        </div>
        <section>
          <div hidden={!changing}>
            <fieldset
              disabled={!session || busy || saving || !changing}
              onChange={() => warn("")}
            >
              {settingsOnly ? (
                <small>
                  选择服务并设为默认。返回画布后，路绘助手将用它处理需要模型的任务。
                </small>
              ) : (
                <div className="model-tabs">
                  <button
                    className={!image ? "on" : ""}
                    onClick={() => {
                      mode(false);
                      warn("");
                    }}
                  >
                    <Sparkles />
                    文字指令
                  </button>
                  <button
                    className={image ? "on" : ""}
                    onClick={() => {
                      mode(true);
                      warn("");
                    }}
                  >
                    <ScanLine />
                    底图识别
                  </button>
                </div>
              )}
              {modelFields}
              {settingsOnly ? null : image ? (
                <>
                  <label>
                    识别要求
                    <input
                      value={text}
                      placeholder="只识别主干道与路口"
                      maxLength={500}
                      onChange={(e) => edit(e.target.value)}
                    />
                  </label>
                  {free ? (
                    <label>
                      免费视觉模型
                      <select
                        value={community ? "qwen" : "particle"}
                        onChange={(e) =>
                          chooseCommunity(e.target.value === "qwen")
                        }
                      >
                        <option value="particle">Particle-1 · Kilo</option>
                        <option value="qwen">Qwen4 35B · AI Horde</option>
                      </select>
                      {horde && (
                        <small>
                          社区志愿者节点处理，可能需排队数分钟。仅限公开图片。
                        </small>
                      )}
                    </label>
                  ) : session?.slot === "deepseek" ? (
                    <small>已预设图片输入 · {profile.model}</small>
                  ) : (
                    <label className="row">
                      <input
                        type="checkbox"
                        checked={profile.vision}
                        onChange={(e) => patch({ vision: e.target.checked })}
                      />
                      该模型支持图片输入
                    </label>
                  )}
                  {!p.image ? (
                    <strong>请先返回画布导入底图</strong>
                  ) : !writable(active) ? (
                    <strong>请先切换到可编辑图层</strong>
                  ) : (
                    <>
                      <div className="row">
                        <b>
                          {Math.round(area.w)} × {Math.round(area.h)} px
                        </b>
                        <button onClick={() => frame(full)}>恢复整图</button>
                      </div>
                      <small>
                        提取道路中心线和路口到「{active.name}
                        」。交通量和车道数留空。
                      </small>
                      <button onClick={trace}>按配色描线</button>
                      <small>
                        仅适合标准 OSM
                        黄、橙、红色道路。只处理框选区域，不读文字要求，不上传图片，不判断路口。
                      </small>
                    </>
                  )}
                </>
              ) : (
                <>
                  <small>
                    这里用于单条指令测试。连续对话或多步制图请设为默认，返回画布使用路绘助手。
                  </small>
                  <label>
                    允许范围
                    <select
                      value={scope}
                      onChange={(e) => allow(e.target.value as Scope)}
                    >
                      {Object.entries(scopes).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    编辑指令
                    <input
                      placeholder={
                        scope === "view"
                          ? "例如 显示 V/C"
                          : "例如 线宽设为 8 像素"
                      }
                      maxLength={500}
                      value={text}
                      onChange={(e) => edit(e.target.value)}
                    />
                  </label>
                  <small>
                    {scope === "view"
                      ? "标注、底图透明度或论文主题"
                      : "线宽、交通量或查找缺失数据 · 跳过隐藏及锁定"}
                  </small>
                </>
              )}
            </fieldset>
          </div>
          {send && (
            <>
              <h3>
                <ShieldCheck />
                仅授权本次请求
              </h3>
              <small>目标服务 · {profile.model}</small>
              <b dir="ltr">{destination(profile)}</b>
              {"png" in send.input ? (
                <>
                  <b>
                    底图范围 ·{" "}
                    {area.x === 0 &&
                    area.y === 0 &&
                    area.w === p.w &&
                    area.h === p.h
                      ? "整张"
                      : "局部"}
                  </b>
                  <small>
                    起点 ({area.x}, {area.y}) · {area.w} × {area.h} px
                  </small>
                  <div>
                    发送预览 PNG、识别规则和要求「{text || "识别此图"}
                    」。图内文字也会发送。
                    {horde
                      ? "由 AI Horde 社区志愿者节点接收，可能记录内容。只发送可公开的地图，请勿发送个人或保密资料。"
                      : free
                        ? "免费试用可能记录输入，请勿发送个人或保密资料。"
                        : ""}
                  </div>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={agree}
                      disabled={busy}
                      onChange={(e) => consent(e.target.checked)}
                    />
                    允许发送此范围的底图
                  </label>
                </>
              ) : (
                <>
                  <b>
                    {scopes[scope]}{" "}
                    {scope !== "view" &&
                      " · " + send.grant!.targets.length + " 条"}
                  </b>
                  <div className="model-quote">{text}</div>
                  <small>
                    发送上述指令、范围类型和命令规则。工程、图像及对象 ID
                    留在本机。
                  </small>
                </>
              )}
              <small>
                同时发送模型名{usesKey ? "和用于认证的密钥" : ""}
                。取消请求无法收回已发送的内容。
              </small>
            </>
          )}
          {reviewing && !traced && problem && (
            <strong role="alert">{problem}</strong>
          )}
          {reviewing &&
            !result &&
            !busy &&
            (traced ? (
              !!beforeTrace?.length && (
                <button onClick={restoreDraft}>放弃描线，恢复原草稿</button>
              )
            ) : (
              <button
                onClick={trace}
                title="仅适合标准 OSM 黄、橙、红色道路，保留路口，原草稿可恢复"
              >
                按配色重描道路
              </button>
            ))}
          {reviewing && !result && (
            <ReviewList
              traced={traced}
              {...{ drafts, current }}
              choose={(index) => {
                compare(false);
                choose(index);
              }}
              update={(list) => {
                compare(false);
                if (!list.length && traced) return restoreDraft();
                update(list);
                warn("");
              }}
            />
          )}
          {result && (
            <>
              <h3>{result.title}</h3>
              <div>{result.summary}</div>
              {!image && <div className="model-quote">{text}</div>}
              {affected.length > 0 && (
                <div className="model-items target-list">
                  {affected.map((i) => {
                    const old = originals.get(i.id);
                    const before =
                      old && result.project
                        ? old.width !== i.width
                          ? old.width + " → " + i.width + " px"
                          : old.volume !== i.volume
                            ? (old.volume ?? "空") + " → " + i.volume + " veh/h"
                            : "保持原值"
                        : i.id.slice(0, 8);
                    return (
                      <div key={i.id} title={i.id}>
                        {i.name} <small>{before}</small>
                      </div>
                    );
                  })}
                </div>
              )}
              {result.project && <small>确认后可通过 Ctrl+Z 整体撤销。</small>}
            </>
          )}
          {error && <strong role="alert">{error}</strong>}
        </section>
      </div>
      <div className="model-foot row">
        {settingsOnly ? (
          <button onClick={exit}>返回画布</button>
        ) : busy ? (
          <>
            <span role="status">
              {send
                ? horde
                  ? "社区模型排队或识别中，最多 4 分钟…"
                  : "等待模型响应…"
                : "准备底图…"}
            </span>
            <button onClick={cancel}>取消请求</button>
          </>
        ) : result ? (
          <>
            <button onClick={() => preview(undefined)}>
              <Undo2 />
              返回修改
            </button>
            <button onClick={exit}>取消</button>
            <button
              className="primary"
              onClick={() => {
                if (result.project)
                  applyModel(base, result.project, result.selection);
                else {
                  select(result.selection);
                  say(result.title);
                }
                exit();
              }}
            >
              <Check />
              {result.project ? "应用修改" : "选择结果"}
            </button>
          </>
        ) : reviewing ? (
          <>
            <button
              onClick={() => {
                update([]);
                remember(undefined);
                warn("");
              }}
            >
              放弃草稿
            </button>
            <button className="primary" disabled={!!count} onClick={check}>
              预览添加 {drafts.length} 项
            </button>
          </>
        ) : send ? (
          <>
            <button onClick={cancel}>拒绝发送</button>
            <button
              className="primary"
              onClick={run}
              disabled={image && !agree}
            >
              确认发送
            </button>
          </>
        ) : (
          <>
            <button onClick={exit}>返回画布</button>
            <button
              className="primary"
              disabled={
                !session ||
                saving ||
                (image && (!p.image || !profile.vision || !writable(active)))
              }
              onClick={prepare}
            >
              核对发送内容
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
