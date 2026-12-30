import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Clock3,
  Pause,
  Play,
  Plus,
  Redo2,
  Shuffle,
  Trash2,
  Undo2,
  TriangleAlert,
} from "lucide-react";
import type { Project, Item } from "../../packages/core/model";
import {
  changeArm,
  template,
  phase,
  inspect,
  movements,
  atTime,
  timeline,
  turns,
  sides,
  dest,
  validSeconds,
  type Arm,
  type Plan,
  type Phase,
} from "../../packages/core/signals";
import { JunctionDiagram } from "./JunctionDiagram";
import "./junction.css";

type Props = {
  project: Project;
  junction: Item;
  timing: boolean;
  cancel: () => void;
  apply: (plan: Plan, save: boolean) => void;
};
function toggle<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function Junction({ project, junction, timing, cancel, apply }: Props) {
  const [initial] = useState(
    () =>
      project.plans.find((p) => p.junctionId === junction.id) ??
      template(junction.id),
  );
  const [plan, set] = useState(initial),
    [past, back] = useState<Plan[]>([]),
    [future, forward] = useState<Plan[]>([]);
  const [signal, tab] = useState(timing),
    [side, choose] = useState(0),
    [time, seek] = useState(0),
    [playing, play] = useState(false);
  const [invalid, flag] = useState<{ key: string; value: string }>();
  const line = timeline(plan.phases),
    now = atTime(line, time),
    current = now.phase;
  const all = movements(plan.arms),
    issues = inspect(plan),
    arm = plan.arms[side];
  const flows = all.filter((m) =>
    signal ? current.moves.includes(m.id) : m.side === side,
  );
  const errors = signal
    ? issues
        .filter((i) => i.phaseId === current.id)
        .flatMap((i) => i.pair ?? [])
    : [];
  const dirty = plan !== initial;
  function jump(second: number) {
    play(false);
    seek(second);
  }
  function focus(id: string, next = plan) {
    jump(
      timeline(next.phases).spans.find((x) => x.phase.id === id)?.start ?? 0,
    );
  }
  function edit(next: Plan, id = current.id) {
    back([...past.slice(-79), plan]);
    forward([]);
    if (next.offset && timeline(next.phases).cycle !== line.cycle)
      next = { ...next, offset: 0 };
    set(next);
    focus(id, next);
  }
  function undo(redo = false) {
    const stack = redo ? future : past,
      next = stack.at(-1);
    if (!next) return;
    back(redo ? [...past, plan] : past.slice(0, -1));
    forward(redo ? future.slice(0, -1) : [...future, plan]);
    set(next);
    focus(current.id, next);
  }
  function close() {
    if (!dirty || confirm("放弃未应用的路口修改，返回画布？")) cancel();
  }
  function submit(save = false) {
    if (invalid) return;
    if (!issues.length) apply(plan, save);
    else locate(issues[0]);
  }
  function locate(issue: (typeof issues)[number]) {
    if (issue.side !== undefined) {
      tab(false);
      choose(issue.side);
      play(false);
    } else {
      tab(true);
      focus(issue.phaseId ?? current.id);
    }
  }
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => seek((t) => (t + 1) % line.cycle), 1000);
    return () => clearInterval(timer);
  }, [playing, line.cycle]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing) return;
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      const input =
        e.target instanceof HTMLElement && e.target.matches("input,select");
      if (ctrl && k === "s") {
        e.preventDefault();
        submit(true);
        return;
      }
      if (input && k === "escape") {
        (e.target as HTMLElement).blur();
        return;
      }
      if (!input && ctrl && (k === "z" || k === "y")) {
        e.preventDefault();
        undo(k === "y" || e.shiftKey);
      }
      if (k === "escape") close();
    }
    function warn(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", warn);
    };
  });
  const patch = (patch: Partial<Phase>) =>
    edit({
      ...plan,
      phases: plan.phases.map((f) => (f === current ? { ...f, ...patch } : f)),
    });
  function pickTab(v: boolean) {
    tab(v);
    play(false);
  }
  const index = plan.phases.indexOf(current);
  function reorder(delta: number) {
    const list = [...plan.phases];
    list.splice(index, 1);
    list.splice(index + delta, 0, current);
    edit({ ...plan, phases: list });
  }
  const switchArm = (a: Arm) => edit(changeArm(plan, side, a));
  return (
    <main
      className="junction"
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <header>
        <div className="row">
          <button onClick={close} aria-label="返回画布" title="返回画布 Esc">
            <ArrowLeft />
            <span>画布</span>
          </button>
          <i />
          <b title={junction.name}>{junction.name}</b>
        </div>
        <nav className="row">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              className={signal === v ? "on" : ""}
              aria-pressed={signal === v}
              onClick={() => pickTab(v)}
            >
              {v ? <Clock3 /> : <Shuffle />}
              {v ? "信号配时" : "路口渠化"}
            </button>
          ))}
        </nav>
        <div className="row">
          <button
            disabled={!past.length}
            title="撤销方案修改"
            onClick={() => undo()}
          >
            <Undo2 />
          </button>
          <button
            disabled={!future.length}
            title="重做方案修改"
            onClick={() => undo(true)}
          >
            <Redo2 />
          </button>
          <button
            className="primary"
            disabled={!!issues.length || !!invalid}
            onClick={() => submit()}
          >
            <Check />
            应用方案
          </button>
        </div>
      </header>
      <div className="junction-work">
        <section className="diagram">
          <div className="map-title">
            <small>
              {signal
                ? "相位 " + (index + 1) + " / " + plan.phases.length
                : "进口 " + (side + 1) + " / 4"}
            </small>
            <strong>{signal ? current.name : sides[side] + "进口"}</strong>
            {signal ? (
              <span className="lamp" data-light={now.light}>
                {now.light} · {now.second - now.start} / {now.end - now.start} s
              </span>
            ) : (
              <small>
                {arm.lanes.length
                  ? arm.lanes.length + " 条车道 · " + flows.length + " 个流向"
                  : "已关闭"}
              </small>
            )}
          </div>
          <JunctionDiagram
            plan={plan}
            flows={flows}
            selected={side}
            choose={choose}
            light={signal ? now.light : undefined}
            errors={errors}
          />
          <small className="map-note">右侧通行 · 示意图</small>
        </section>
        {signal && (
          <section className="clock">
            <div className="row">
              <button
                className="on"
                aria-label={playing ? "暂停" : "播放"}
                onClick={() => play(!playing)}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <b>
                {now.second} s <small>/ 周期 {line.cycle} s</small>
              </b>
              <div className="key">
                {["绿灯", "黄灯", "全红"].map((t) => (
                  <small key={t} className="lamp" data-light={t}>
                    {t}
                  </small>
                ))}
              </div>
            </div>
            <div className="strips">
              {line.spans.map(({ phase: f, start, end }, i) => (
                <button
                  title={f.name + " · " + start + "–" + end + " s"}
                  aria-label={"定位相位 " + (i + 1)}
                  key={f.id}
                  style={{ flex: end - start }}
                  onClick={() => jump(start)}
                  className={f === current ? "active" : ""}
                >
                  <span>
                    {i + 1} · {f.name}　{end - start}s
                  </span>
                  <div>
                    {[f.green, f.yellow, f.red].map((n, j) => (
                      <div key={j} style={{ flex: n }} />
                    ))}
                  </div>
                </button>
              ))}
            </div>
            <input
              aria-label="周期时间轴"
              type="range"
              min="0"
              max={line.cycle - 1}
              value={now.second}
              onChange={(e) => jump(+e.target.value)}
            />
            <div className="ticks">
              <small>0 s</small>
              <small>{line.cycle} s</small>
            </div>
          </section>
        )}
        <aside className="settings">
          {issues.length > 0 && (
            <div className="issues" role="alert">
              <b className="row">
                <TriangleAlert size={16} />
                请处理 {issues.length} 项校核提示
              </b>
              {issues.map((v, i) => (
                <button key={i} onClick={() => locate(v)}>
                  {v.text}
                  <ChevronRight />
                </button>
              ))}
            </div>
          )}
          {!signal ? (
            <Channel
              {...{ plan, project, side, choose, arm }}
              change={switchArm}
              next={() => pickTab(true)}
            />
          ) : (
            <>
              <div className="row">
                <h3>相位顺序</h3>
                <button
                  className="on"
                  disabled={plan.phases.length >= 16}
                  onClick={() => {
                    const f = phase("相位 " + (plan.phases.length + 1));
                    edit({ ...plan, phases: [...plan.phases, f] }, f.id);
                  }}
                >
                  <Plus />
                  新增相位
                </button>
              </div>
              {initial.offset ? (
                <div className="row">
                  <small>
                    首相位起点 {plan.offset} s ·
                    本页按本地周期预览，改变周期清零
                  </small>
                  {!!plan.offset && (
                    <button
                      className="outline"
                      onClick={() => edit({ ...plan, offset: 0 })}
                    >
                      清零
                    </button>
                  )}
                </div>
              ) : null}
              <div className="phase-list">
                {line.spans.map(({ phase: f, start, end }, i) => (
                  <button
                    key={f.id}
                    className={current === f ? "on" : ""}
                    onClick={() => jump(start)}
                  >
                    <small>{String(i + 1).padStart(2, "0")}</small>
                    <b>{f.name}</b>
                    <small>
                      {start}–{end} s
                    </small>
                  </button>
                ))}
              </div>
              <hr />
              <div className="row phase-name">
                <input
                  aria-label="相位名称"
                  value={current.name}
                  maxLength={30}
                  onFocus={() => play(false)}
                  onChange={(e) => patch({ name: e.target.value })}
                />
                <button
                  title="上移相位"
                  disabled={!index}
                  onClick={() => reorder(-1)}
                >
                  <ArrowUp />
                </button>
                <button
                  title="下移相位"
                  disabled={index === plan.phases.length - 1}
                  onClick={() => reorder(1)}
                >
                  <ArrowDown />
                </button>
                <button
                  title="删除相位"
                  disabled={plan.phases.length === 1}
                  onClick={() => {
                    const phases = plan.phases.filter((f) => f !== current);
                    edit(
                      { ...plan, phases },
                      phases[Math.min(index, phases.length - 1)].id,
                    );
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <div className="durations" key={current.id}>
                {(["green", "yellow", "red"] as const).map((k, i) => (
                  <label key={k}>
                    {["绿灯", "黄灯", "全红"][i]} (s)
                    <input
                      type="number"
                      min={i === 0 ? 1 : 0}
                      max="999"
                      step="1"
                      required
                      aria-invalid={invalid?.key === k}
                      value={invalid?.key === k ? invalid.value : current[k]}
                      onFocus={() => play(false)}
                      onBlur={() => flag(undefined)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onChange={(e) => {
                        const v = e.target.valueAsNumber;
                        if (validSeconds(v, i === 0)) {
                          flag(undefined);
                          patch({ [k]: v });
                        } else flag({ key: k, value: e.target.value });
                      }}
                    />
                  </label>
                ))}
              </div>
              {invalid && (
                <small role="alert">
                  请输入 {invalid.key === "green" ? 1 : 0}–999
                  的整数秒。离开时恢复上次有效值。
                </small>
              )}
              <h3>放行流向</h3>
              <div className="turn-grid">
                {plan.arms.map(
                  (a, s) =>
                    a.lanes.length > 0 && (
                      <div key={s}>
                        <small>{sides[s]}进口</small>
                        {turns.map((t, j) => {
                          const m = all.find(
                            (m) => m.side === s && m.turn === j,
                          );
                          const selected = m && current.moves.includes(m.id);
                          return (
                            <button
                              key={t}
                              aria-label={sides[s] + t}
                              aria-pressed={!!selected}
                              disabled={!m}
                              className={
                                m && errors.includes(m.id)
                                  ? "warn"
                                  : selected
                                    ? "on"
                                    : ""
                              }
                              onClick={() =>
                                m &&
                                patch({ moves: toggle(current.moves, m.id) })
                              }
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    ),
                )}
              </div>
            </>
          )}
          <div className="check-note">
            {!issues.length && (
              <span className="row">
                <Check size={17} />
                {all.length} 个流向已覆盖 · 未检出冲突
              </span>
            )}
            <small>
              仅检查机动车路径交叉、同出口汇入和同进口交织。示意参数，需另行复核行人、共用车道与清空时间。
            </small>
          </div>
        </aside>
      </div>
    </main>
  );
}

function Channel({
  plan,
  project,
  side,
  choose,
  arm,
  change,
  next,
}: {
  plan: Plan;
  project: Project;
  side: number;
  choose: (v: number) => void;
  arm: Arm;
  change: (a: Arm) => void;
  next: () => void;
}) {
  const { lanes } = arm;
  const missing = plan.arms.some((a) => !a.lanes.length);
  return (
    <>
      <h3>进口方向</h3>
      <div className="side-tabs">
        {sides.map((s, i) => (
          <button
            key={s}
            className={side === i ? "on" : ""}
            onClick={() => choose(i)}
          >
            {s}进口
          </button>
        ))}
      </div>
      <label>
        启用{sides[side]}进口
        <input
          type="checkbox"
          checked={!!lanes.length}
          disabled={missing && !!lanes.length}
          onChange={() =>
            change({ roadId: null, lanes: lanes.length ? [] : [[0], [1, 2]] })
          }
        />
      </label>
      {lanes.length ? (
        <>
          <label>
            关联道路
            <select
              value={arm.roadId ?? ""}
              onChange={(e) =>
                change({ ...arm, roadId: e.target.value || null })
              }
            >
              <option value="">不关联</option>
              {project.items
                .filter((i) => i.kind === "road")
                .map((r, i) => (
                  <option key={r.id} value={r.id}>
                    {i + 1} · {r.name}
                  </option>
                ))}
            </select>
          </label>
          <hr />
          <div className="row">
            <h3>车道转向</h3>
            <button
              className="on"
              disabled={lanes.length >= 6}
              onClick={() => change({ ...arm, lanes: [...lanes, []] })}
            >
              <Plus />
              增加车道
            </button>
          </div>
          <div className="turn-grid lanes">
            {lanes.map((lane, i) => (
              <div key={i}>
                <small>{i + 1} 车道</small>
                {turns.map((t, j) => (
                  <button
                    key={t}
                    aria-label={sides[side] + "进口 " + (i + 1) + " 车道" + t}
                    aria-pressed={lane.includes(j)}
                    disabled={!plan.arms[dest(side, j)].lanes.length}
                    className={lane.includes(j) ? "on" : ""}
                    onClick={() =>
                      change({
                        ...arm,
                        lanes: lanes.map((l, k) =>
                          i === k ? toggle(l, j) : l,
                        ),
                      })
                    }
                  >
                    {t}
                  </button>
                ))}
                <button
                  title={"删除车道 " + (i + 1)}
                  disabled={lanes.length === 1}
                  onClick={() =>
                    change({ ...arm, lanes: lanes.filter((_, k) => i !== k) })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
          <small>
            从中央分隔线向外编号。可多选转向，车道设置仅用于此路口。移除流向会同步取消对应放行。
          </small>
        </>
      ) : (
        <small>
          该方向不设进出口。重新启用后，请在其他进口补选通往这里的转向。
        </small>
      )}
      <button className="outline" onClick={next}>
        编辑信号配时
        <ChevronRight />
      </button>
    </>
  );
}
