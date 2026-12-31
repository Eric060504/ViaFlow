import { useMemo, memo } from "react";
import { flushSync } from "react-dom";
import { scope } from "../../packages/core/routes";
import { sharedMove } from "../../packages/core/links";
import { checkTopology } from "../../packages/core/topology";
import { Layers, SnapPanel, type Preview } from "./DrawingPanels";
import {
  editable,
  writable,
  snapDefaults,
  snapIndex,
  type Match,
} from "../../packages/core/drawing";
import { useEffect, useState, useRef, type PointerEvent as PE } from "react";
import {
  MousePointer2,
  Route,
  TrafficCone,
  Type,
  PenTool,
  Hand,
  Layers3,
  Undo2,
  Redo2,
  Minus,
  Plus,
  Scan,
  Download,
  SlidersHorizontal,
  ChevronDown,
  Home,
  ImagePlus,
  Save,
  FileImage,
  FileCode2,
  Printer,
  Network,
  SunMoon,
  Magnet,
  Check,
  Maximize2,
} from "lucide-react";
import {
  item,
  uid,
  mix,
  path,
  shift,
  dist,
  type Project,
  type Pt,
  type Item,
} from "../../packages/core/model";
import { bitmap, download, pack } from "../../packages/project/files";
import { Scene, raster, svg, thickness } from "../../packages/renderer/Scene";
import { Logo } from "./main";
import { Inspector } from "./Panels";
import { Assistant, type Thread } from "./Assistant";
import { Coordination } from "./Coordination";
import { Junction } from "./Junction";
import { SheetWorkspace } from "./SheetWorkspace";
import { SumoWorkspace } from "./SumoWorkspace";
import { applyPlan, removeItems, copyPlans } from "../../packages/core/signals";
const tools = [
  ["选择与移动", "V", MousePointer2],
  ["绘制道路", "L", Route],
  ["添加路口", "J", TrafficCone],
  ["文字标注", "T", Type],
  ["曲线道路", "S", PenTool],
  ["平移", "H", Hand],
] as const;
type Drag = {
  mode: "move" | "point" | "pan" | "box";
  start: Pt;
  base: Project;
  ids: string[];
  index: number;
  origin: Pt;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};
type Props = {
  initial: Project;
  initialTask?: string;
  update: (v: Project) => void;
  persist: (v: Project) => Promise<void>;
  home: () => void;
  say: (s: string) => void;
  theme: string;
  setTheme: (s: string) => void;
};
export default function Editor({
  initial: p,
  initialTask,
  update,
  persist,
  home,
  say,
  theme,
  setTheme,
}: Props) {
  const [tool, T] = useState(0),
    [panel, P] = useState(""),
    [menu, M] = useState(""),
    [ids, I] = useState<string[]>([]),
    [draft, D] = useState<Pt[]>([]),
    [cursor, C] = useState<Pt>(),
    [box, B] = useState<Pt[]>(),
    [focus, F] = useState(false),
    [snap, S] = useState(true),
    [saved, A] = useState("正在保存"),
    [help, H] = useState(!!initialTask),
    [candidate, showCandidate] = useState<Project>(),
    [panelWidth, resizePanel] = useState(344);
  const thread = useRef<Thread>({
    started: false,
    refs: [],
    entries: [],
    value: "",
  });
  const [view, V] = useState({ x: 0, y: 0, z: 1 }),
    [size, R] = useState({ x: innerWidth, y: innerHeight });
  const current = useRef(p);
  current.current = p;
  const before = useRef<Project[]>([]),
    after = useRef<Project[]>([]),
    drag = useRef<Drag>(),
    space = useRef(false),
    file = useRef<HTMLInputElement>(null),
    ai = useRef<HTMLInputElement>(null);
  const side =
    help && !focus && size.x >= 980
      ? Math.min(panelWidth, size.x * 0.39) + 16
      : 0;
  const bottom = help && !focus && !side ? Math.min(size.y * 0.48, 450) : 0;
  const freeWidth = size.x - side - (side && panel && size.x > 1180 ? 305 : 0);
  const midX = side + freeWidth / 2,
    midY = (size.y - bottom) / 2;
  const scale =
    Math.max(
      0.03,
      Math.min(
        (freeWidth - 110) / p.w,
        (size.y - bottom - (bottom ? 92 : 160)) / p.h,
      ),
    ) * view.z;
  const tx = midX - (p.w * scale) / 2 + view.x,
    ty = midY - (p.h * scale) / 2 + view.y;
  const [activeId, activate] = useState(
    () => p.layers.find(writable)?.id || p.layers[0].id,
  );
  const active = p.layers.find((l) => l.id === activeId) ?? p.layers.at(-1)!;
  const [options, configure] = useState(snapDefaults),
    [match, showMatch] = useState<Match>();
  const index = useMemo(() => snapIndex(p), [p]);
  const available = useMemo(() => editable(p), [p]);
  const picked = useMemo(() => new Set(ids), [ids]);
  const selected = useMemo(
    () => available.filter((i) => picked.has(i.id)),
    [available, picked],
  );
  const [review, reviewChange] = useState<{
    project: Project;
    title: string;
    detail: string;
    selection?: string[];
  }>();
  const preview: Preview = (project, title, detail, selection) => {
    H(false);
    M("");
    reviewChange({ project, title, detail, selection });
  };
  const [moving, ghost] = useState<{
    x: number;
    y: number;
    point?: Pt;
    index: number;
  }>();
  const [snapPanel, openSnap] = useState(false);
  const [design, openDesign] = useState<{ id: string; timing: boolean }>();
  const [sheetOpen, openSheet] = useState(false);
  const [coordOpen, openCoord] = useState(false);
  const [sumoOpen, openSumo] = useState(false);
  function showSheet() {
    M("");
    space.current = false;
    openSheet(true);
  }
  const choosing = tool === 1 || tool === 4 || tool === 2 || tool === 3;
  function applyPreview() {
    if (!review) return;
    commit(review.project);
    reviewChange(undefined);
    select(review.selection ?? []);
    say("已" + review.title + " · Ctrl+Z 撤销");
  }
  function layerCommit(next: Project) {
    commit(next);
    const allowed = new Set(editable(next).map((i) => i.id));
    I(ids.filter((id) => allowed.has(id)));
  }
  const drawing = tool === 1 || tool === 4;
  function select(v: string[]) {
    openSnap(false);
    I(v);
    P(v.length ? "item" : "");
  }
  function switchTool(t: number) {
    showMatch(undefined);
    T(t);
    D([]);
    C(undefined);
    select([]);
    M("");
  }
  function commit(next: Project, base = p) {
    if (next === base) return;
    try {
      checkTopology(next);
    } catch {
      say("操作会破坏路网引用，请先合并或解除连接");
      return;
    }
    before.current = [...before.current.slice(-79), base];
    after.current = [];
    update(next);
  }
  function history(back = true) {
    const a = back ? before : after,
      b = back ? after : before;
    const next = a.current.pop();
    if (!next) return;
    b.current.push(p);
    update(next);
    switchTool(0);
  }
  function patch(v: Partial<Item>) {
    if (selected.length !== 1) return;
    const r = selected[0];
    const next = {
      ...p,
      items: p.items.map((i) => (r === i ? { ...i, ...v } : i)),
    };
    if (v.points && p.topology.roads.some((row) => row.roadId === r.id)) {
      const points = v.points;
      const at = r.points.findIndex((pt, i) => pt !== points[i]);
      const delta = points.length - r.points.length;
      const topology = structuredClone(p.topology);
      const ss = topology.roads.find((row) => row.roadId === r.id)!.segments;
      if (
        at < 1 ||
        Math.abs(delta) !== 1 ||
        (delta < 0 && ss.some((s) => s.end === at))
      ) {
        say("请先合并或解除交通节点");
        return;
      }
      for (const s of ss) if (s.end >= at) s.end += delta;
      next.topology = topology;
      preview(next, "调整控制点", "保留分段、通行规则及断面属性", [r.id]);
      return;
    }
    commit(next);
  }
  function remove() {
    if (!selected.length) return;
    let next: Project;
    try {
      next = removeItems(p, new Set(selected.map((i) => i.id)));
    } catch (e) {
      say((e as Error).message);
      return;
    }
    const count = p.plans.length - next.plans.length;
    if (selected.length > 1 || count)
      preview(
        next,
        "删除 " + selected.length + " 个对象",
        count
          ? "同时删除 " + count + " 份渠化与配时方案"
          : "画布显示删除后的效果",
      );
    else {
      commit(next);
      select([]);
    }
  }
  function copy() {
    const add = selected.map((i) => ({
      ...i,
      id: uid(),
      name: i.name + " 副本",
      points: shift(i.points, 18 / scale, 18 / scale),
      locked: false,
    }));
    if (add.length) {
      const plans = copyPlans(
        p,
        new Map(selected.map((i, j) => [i.id, add[j].id])),
      );
      const next = {
          ...p,
          items: [...p.items, ...add],
          plans: [...p.plans, ...plans],
        },
        selection = add.map((i) => i.id);
      if (add.length > 1)
        preview(
          next,
          "复制 " + add.length + " 个对象",
          "副本保留原图层",
          selection,
        );
      else {
        commit(next);
        select(selection);
      }
    }
  }
  function zoom(factor: number, x = midX, y = midY) {
    V((a) => {
      const z = Math.max(0.1, Math.min(20, a.z * factor)),
        r = z / a.z;
      return {
        z,
        x: a.x * r + (x - midX) * (1 - r),
        y: a.y * r + (y - midY) * (1 - r),
      };
    });
  }
  function fit() {
    V({ x: 0, y: 0, z: 1 });
  }
  function world(e: { clientX: number; clientY: number }) {
    return { x: (e.clientX - tx) / scale, y: (e.clientY - ty) / scale };
  }
  function target(e: PE, skip?: { id: string; index: number }) {
    let a = world(e);
    if (e.shiftKey && draft.length) {
      const b = draft.at(-1)!,
        ang =
          (Math.round((Math.atan2(a.y - b.y, a.x - b.x) * 4) / Math.PI) *
            Math.PI) /
          4,
        r = dist(a, b);
      a = { x: b.x + r * Math.cos(ang), y: b.y + r * Math.sin(ang) };
    }
    const hit = snap && !e.altKey ? index(a, scale, options, skip) : undefined;
    const aligned =
      !e.shiftKey || !draft.length || !hit || dist(hit.point, a) < 1e-6;
    showMatch(aligned ? hit : undefined);
    if (hit && aligned) a = hit.point;
    return {
      x: Math.min(p.w, Math.max(0, a.x)),
      y: Math.min(p.h, Math.max(0, a.y)),
    };
  }
  function add(i: Item) {
    if (!writable(active)) {
      say("当前图层不可编辑，请切换图层");
      P("layers");
      return;
    }
    showMatch(undefined);
    commit({ ...p, items: [...p.items, { ...i, layerId: active.id }] });
    select([i.id]);
    D([]);
    C(undefined);
    if (!drawing) T(0);
  }
  function finish(pts = draft) {
    if (pts.length < 2) return;
    const n = p.items.filter((i) => i.kind === "road").length + 1;
    add({
      ...item("road", "道路 " + n, pts),
      smooth: tool === 4,
      width: Math.max(2, Math.round(p.w * 0.008)),
    });
  }
  function down(e: PE<SVGSVGElement>) {
    if (e.button === 2 || drag.current) return;
    openSnap(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    M("");
    const a = world(e),
      el = (e.target as SVGElement).dataset,
      id = el.id;
    const start = (mode: Drag["mode"], pick = ids, index = -1) => {
      const bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
      if (mode === "move") {
        const chosen = new Set(pick);
        bounds.minX = -Infinity;
        bounds.minY = -Infinity;
        bounds.maxX = Infinity;
        bounds.maxY = Infinity;
        for (const i of available)
          if (chosen.has(i.id))
            for (const q of i.points) {
              bounds.minX = Math.max(bounds.minX, -q.x);
              bounds.minY = Math.max(bounds.minY, -q.y);
              bounds.maxX = Math.min(bounds.maxX, p.w - q.x);
              bounds.maxY = Math.min(bounds.maxY, p.h - q.y);
            }
      }
      drag.current = {
        bounds,
        mode,
        start: a,
        base: p,
        ids: pick,
        index,
        origin: { x: e.clientX, y: e.clientY },
      };
    };
    if (space.current || tool === 5 || e.button === 1) {
      start("pan");
      return;
    }
    if (choosing && !writable(active)) {
      P("layers");
      say("当前图层不可编辑，请切换图层");
      return;
    }
    if (drawing) {
      if (a.x < 0 || a.y < 0 || a.x > p.w || a.y > p.h) return;
      const pt = target(e);
      if (draft.length && dist(draft.at(-1)!, pt) < 3 / scale) {
        finish();
        return;
      }
      if (!draft.length) select([]);
      D([...draft, pt]);
      C(pt);
      return;
    }
    if (tool === 2 || tool === 3) {
      if (a.x < 0 || a.y < 0 || a.x > p.w || a.y > p.h) return;
      const v = item(
        tool === 2 ? "junction" : "label",
        tool === 2 ? "交叉口" : "文字标注",
        [target(e)],
      );
      if (tool === 3) v.width = Math.max(8, p.w * 0.022);
      add(v);
      return;
    }
    if (id) {
      const obj = p.items.find((i) => i.id === id)!;
      if (el.mid !== undefined) {
        const points = obj.points.slice(),
          j = Number(el.mid);
        points.splice(j, 0, mix(points[j - 1], points[j]));
        patch({ points });
        return;
      }
      if (el.index !== undefined) {
        start("point", [id], Number(el.index));
        return;
      }
      const pick = e.shiftKey
        ? ids.includes(id)
          ? ids.filter((x) => x !== id)
          : [...ids, id]
        : ids.includes(id)
          ? ids
          : [id];
      select(pick);
      if (pick.includes(id)) start("move", pick);
    } else {
      if (!e.shiftKey) select([]);
      start("box", e.shiftKey ? ids : []);
    }
  }
  function move(e: PE) {
    const d = drag.current;
    if (!d) {
      if (choosing && !review) C(target(e));
      return;
    }
    const x = (e.clientX - d.origin.x) / scale,
      y = (e.clientY - d.origin.y) / scale;
    if (d.mode === "pan") {
      V((v) => ({ ...v, x: v.x + e.movementX, y: v.y + e.movementY }));
      return;
    }
    if (d.mode === "box") {
      B([d.start, world(e)]);
      return;
    }
    if (!x && !y) {
      ghost(undefined);
      showMatch(undefined);
      return;
    }
    const { minX, minY, maxX, maxY } = d.bounds;
    ghost({
      x: Math.max(minX, Math.min(maxX, x)),
      y: Math.max(minY, Math.min(maxY, y)),
      index: d.index,
      point:
        d.mode === "point"
          ? target(e, { id: d.ids[0], index: d.index })
          : undefined,
    });
  }
  function cancelDrag() {
    drag.current = undefined;
    ghost(undefined);
    B(undefined);
    showMatch(undefined);
  }
  function up() {
    const d = drag.current;
    cancelDrag();
    if (!d) return;
    if (d.mode === "box" && box) {
      const [a, b] = box;
      select([
        ...new Set([
          ...d.ids,
          ...available
            .filter(
              (i) =>
                !i.hidden &&
                !i.locked &&
                i.points.some(
                  (t) =>
                    (t.x - a.x) * (t.x - b.x) <= 0 &&
                    (t.y - a.y) * (t.y - b.y) <= 0,
                ),
            )
            .map((i) => i.id),
        ]),
      ]);
      B(undefined);
    } else if (moving && (d.mode === "point" || d.mode === "move")) {
      const { point, x, y, index } = moving;
      const chosen = new Set(d.ids);
      const items = d.base.items.map((i) =>
        chosen.has(i.id)
          ? {
              ...i,
              points: point
                ? i.points.map((q, j) => (j === index ? point : q))
                : shift(i.points, x, y),
            }
          : i,
      );
      try {
        const result = sharedMove(d.base, items);
        if (result.ids.length)
          preview(
            result.project,
            "移动共用节点",
            result.ids.length +
              " 条道路同步移动，流量和方案引用保持原值，请核对路口标记",
            result.ids,
          );
        else commit(result.project, d.base);
      } catch (e) {
        say((e as Error).message);
      }
    }
  }
  async function output(kind: string, p = current.current) {
    M("");
    try {
      if (kind === "工程") {
        download(new Blob([pack(p).slice().buffer]), p.name + ".viaflow");
        return;
      }
      if (kind === "SVG") {
        download(
          new Blob([svg(p)], { type: "image/svg+xml" }),
          p.name + ".svg",
        );
        return;
      }
      const c = await raster(p);
      c.toBlob((b) =>
        b
          ? (download(b, p.name + ".png"),
            say("已导出 " + c.width + " × " + c.height + " PNG"))
          : say("图片生成失败"),
      );
    } catch {
      say("导出失败，请检查底图和数据");
    }
  }
  async function upload(f: File) {
    const base = p;
    try {
      const img = await bitmap(f);
      if (current.current !== base) return say("工程已变化，请重新添加底图");
      if (
        p.items.length &&
        !confirm("替换底图并拉伸到当前画幅？已有道路坐标不变。")
      )
        return;
      commit({
        ...p,
        ...(p.items.length ? { image: img.image } : img),
        opacity: 1,
        muted: false,
      });
      fit();
      P("view");
    } catch {
      say("无法加载图片");
    }
  }
  useEffect(() => {
    let active = true;
    A("正在保存");
    const flush = () => {
      persist(p).then(
        () => {
          if (active) A("已保存到本机");
        },
        () => {
          if (active) A("未保存");
        },
      );
    };
    const timer = setTimeout(flush, 550);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [p]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (coordOpen || design || sheetOpen || sumoOpen || e.isComposing) return;
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      if (document.querySelector("dialog.model-dialog[open]")) {
        if (ctrl && ["s", "k", "p"].includes(k)) e.preventDefault();
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(".agent-panel,.agent-closed") &&
        !(ctrl && ["s", "k", "p", "z", "y"].includes(k))
      )
        return;
      if (review) {
        if (k === "escape") {
          e.preventDefault();
          reviewChange(undefined);
        } else if (ctrl) e.preventDefault();
        return;
      }
      if (drag.current) {
        if (k === "escape") cancelDrag();
        if (ctrl) e.preventDefault();
        return;
      }
      if (ctrl && k === "p") {
        e.preventDefault();
        if (e.target instanceof HTMLInputElement) e.target.blur();
        showSheet();
        return;
      }
      if (ctrl && k === "s") {
        e.preventDefault();
        if (e.target instanceof HTMLInputElement) e.target.blur();
        requestAnimationFrame(() => output("工程"));
        return;
      }
      if (ctrl && k === "k") {
        e.preventDefault();
        // Focus before the next key event. A delayed focus can miss Escape
        // or reopen a panel that the user has already closed.
        flushSync(() => {
          F(false);
          H(true);
        });
        ai.current?.focus();
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.matches("input,select,textarea")
      ) {
        if (k === "escape") (e.target as HTMLElement).blur();
        return;
      }
      if (ctrl) {
        if (k === "a") {
          e.preventDefault();
          F(false);
          switchTool(0);
          select(available.map((i) => i.id));
          return;
        }
        if (k === "z" || k === "y") {
          e.preventDefault();
          history(k === "z" && !e.shiftKey);
        }
        if (k === "d") {
          e.preventDefault();
          copy();
        }
        return;
      }
      if (k === "m") {
        S(!snap);
        showMatch(undefined);
        return;
      }
      if (k === "tab") {
        e.preventDefault();
        if (!focus) switchTool(0);
        F(!focus);
        return;
      }
      if (k === "escape") {
        switchTool(0);
        F(false);
        return;
      }
      if (k === " ") {
        space.current = true;
        e.preventDefault();
        return;
      }
      if (k === "enter" && drawing) {
        finish();
        return;
      }
      if (k === "backspace" && draft.length) {
        D(draft.slice(0, -1));
        return;
      }
      if ((k === "delete" || k === "backspace") && ids.length) {
        remove();
        return;
      }
      const n = tools.findIndex((t) => t[1].toLowerCase() === k);
      if (n >= 0) switchTool(n);
    }
    const release = () => {
        space.current = false;
      },
      resize = () => R({ x: innerWidth, y: innerHeight });
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", release);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", release);
      window.removeEventListener("resize", resize);
    };
  });
  const menuToggle = (s: string) => M(menu === s ? "" : s);
  const back = async () => {
    try {
      await persist(p);
      home();
    } catch {
      say("无法保存到本机。请先下载工程。");
    }
  };
  const u = 1 / scale;
  const patchRef = useRef(patch);
  patchRef.current = patch;
  if (coordOpen)
    return (
      <Coordination
        p={p}
        selected={selected[0]?.id}
        close={() => openCoord(false)}
        apply={(next) => {
          commit(next);
          openCoord(false);
          say("已应用干线相位差 · Ctrl+Z 整体撤销");
        }}
      />
    );
  if (sumoOpen)
    return (
      <SumoWorkspace
        p={p}
        close={() => openSumo(false)}
        apply={(next) => {
          commit(next);
          openSumo(false);
          say("已添加 SUMO 图层与原件 · Ctrl+Z 整体撤销");
        }}
      />
    );
  if (sheetOpen)
    return (
      <SheetWorkspace
        p={p}
        close={() => openSheet(false)}
        save={(sheet, download) => {
          const next = p.sheet === sheet ? p : { ...p, sheet };
          commit(next);
          if (download) output("工程", next);
          else say("版式已应用到工程 · 返回画布后可撤销");
        }}
      />
    );
  if (design)
    return (
      <Junction
        project={p}
        junction={p.items.find((i) => i.id === design.id)!}
        timing={design.timing}
        cancel={() => openDesign(undefined)}
        apply={(plan, save) => {
          const next = applyPlan(p, plan);
          commit(next);
          openDesign(undefined);
          if (save) output("工程", next);
          say("已应用路口方案 · Ctrl+Z 撤销");
        }}
      />
    );
  return (
    <div
      className={
        "studio" + (side ? " with-agent" : "") + (bottom ? " with-drawer" : "")
      }
      style={
        {
          "--rail": side + "px",
          "--drawer": bottom + "px",
        } as React.CSSProperties
      }
      onClick={(e) => {
        if (!(e.target as Element).closest(".dropdown")) M("");
      }}
    >
      <input
        hidden
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={(e) => {
          if (e.target.files?.[0]) upload(e.target.files[0]);
          e.target.value = "";
        }}
      />
      <svg
        className="paper"
        viewBox={review ? "0 0 " + p.w + " " + p.h : undefined}
        style={{
          cursor:
            drawing || tool === 2 || tool === 3
              ? "crosshair"
              : tool === 5
                ? "grab"
                : "default",
        }}
        onWheel={(e) =>
          !drag.current &&
          zoom(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY)
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancelDrag}
        onPointerLeave={() => {
          C(undefined);
          showMatch(undefined);
        }}
        onDoubleClick={(e) => {
          if (drawing) {
            finish();
            return;
          }
          const id = (e.target as SVGElement).dataset.id;
          if (id) select([id]);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <g
          transform={
            review
              ? undefined
              : "translate(" + tx + " " + ty + ") scale(" + scale + ")"
          }
        >
          <rect width={p.w} height={p.h} className="sheet" />
          <Scene
            p={review?.project ?? (!focus && help ? candidate : undefined) ?? p}
          />
          {!focus && (review || candidate || selected.length === 1) && (
            <g pointerEvents="none">
              {scope(review?.project ?? candidate ?? p)
                .filter((s) => review || candidate || picked.has(s.road.id))
                .map((s) => (
                  <g key={s.id}>
                    {[s.points[0], s.points.at(-1)!].map((pt, i) => (
                      <circle
                        key={i}
                        cx={pt.x}
                        cy={pt.y}
                        r={4 * u}
                        stroke="white"
                        strokeWidth={1.5 * u}
                        fill="#127a80"
                      />
                    ))}
                  </g>
                ))}
            </g>
          )}
          {!review && !focus && (
            <>
              {snap &&
                options.grid &&
                choosing &&
                options.spacing * scale >= 5 && (
                  <g pointerEvents="none">
                    <defs>
                      <pattern
                        id="snap-grid"
                        x={-options.spacing / 2}
                        y={-options.spacing / 2}
                        width={options.spacing}
                        height={options.spacing}
                        patternUnits="userSpaceOnUse"
                      >
                        <circle
                          cx={options.spacing / 2}
                          cy={options.spacing / 2}
                          r={u}
                          fill="#2563eb66"
                        />
                      </pattern>
                    </defs>
                    <rect width={p.w} height={p.h} fill="url(#snap-grid)" />
                  </g>
                )}
              <Hits {...{ available, picked, u, p, tool, patchRef }} />
              {moving && (
                <g
                  pointerEvents="none"
                  transform={
                    moving.point
                      ? undefined
                      : "translate(" + moving.x + " " + moving.y + ")"
                  }
                >
                  <Ghost
                    selected={selected}
                    point={moving.point}
                    index={moving.index}
                    u={u}
                  />
                </g>
              )}
            </>
          )}
          {match && !review && (choosing || moving) && (
            <g
              pointerEvents="none"
              transform={
                "translate(" +
                match.point.x +
                " " +
                match.point.y +
                ") scale(" +
                u +
                ")"
              }
              stroke="#2563eb"
              strokeWidth="2"
            >
              <rect x="-6" y="-6" width="12" height="12" rx="2" fill="#fff" />
              <circle r="2" fill="#2563eb" />
              <rect
                x="12"
                y="-30"
                width="42"
                height="22"
                rx="6"
                fill="#245fed"
                stroke="none"
              />
              <text
                x="33"
                y="-15"
                fontSize="12"
                textAnchor="middle"
                stroke="none"
                fill="white"
              >
                {match.kind}
              </text>
            </g>
          )}
          {!review && draft.length > 0 && (
            <g stroke="#2563eb" fill="white" pointerEvents="none">
              <path
                d={path(cursor ? [...draft, cursor] : draft, tool === 4)}
                strokeWidth={3 * u}
                fill="none"
              />
              {draft.map((a, j) => (
                <circle
                  key={j}
                  cx={a.x}
                  cy={a.y}
                  r={4 * u}
                  strokeWidth={2 * u}
                />
              ))}
            </g>
          )}
          {!review && cursor && drawing && (
            <circle
              cx={cursor.x}
              cy={cursor.y}
              r={7 * u}
              stroke="#2563eb"
              fill="#2563eb22"
              strokeWidth={u}
            />
          )}
          {box && (
            <rect
              x={Math.min(box[0].x, box[1].x)}
              y={Math.min(box[0].y, box[1].y)}
              width={Math.abs(box[1].x - box[0].x)}
              height={Math.abs(box[1].y - box[0].y)}
              stroke="#2563eb"
              fill="#2563eb22"
              strokeWidth={u}
            />
          )}
        </g>
      </svg>
      {review && (
        <dialog
          className="review"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => reviewChange(undefined)}
        >
          <h3>预览 · {review.title}</h3>
          <small>{review.detail}</small>
          <div className="row">
            <button onClick={() => reviewChange(undefined)}>取消</button>
            <button className="primary" onClick={applyPreview}>
              <Check />
              应用修改
            </button>
          </div>
        </dialog>
      )}
      {!focus ? (
        <>
          <div className="float bar left dropdown">
            <button
              className="logo"
              aria-label="返回首页"
              title="返回首页"
              onClick={back}
            >
              <Logo />
            </button>
            <button className="project" onClick={() => menuToggle("project")}>
              <b>{p.name}</b>
              <ChevronDown />
            </button>
            <i />
            <button
              title="撤销 Ctrl+Z"
              disabled={!before.current.length}
              onClick={() => history()}
            >
              <Undo2 />
            </button>
            <button
              title="重做 Ctrl+Shift+Z"
              disabled={!after.current.length}
              onClick={() => history(false)}
            >
              <Redo2 />
            </button>
            {menu === "project" && (
              <div className="float menu">
                <small>{saved}</small>
                <input
                  aria-label="项目名称"
                  defaultValue={p.name}
                  onBlur={(e) => {
                    if (e.target.value.trim() && e.target.value !== p.name)
                      commit({ ...p, name: e.target.value.trim() });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                <button onClick={back}>
                  <Home />
                  返回首页
                </button>
                <button
                  onClick={() => {
                    M("");
                    file.current?.click();
                  }}
                >
                  <ImagePlus />
                  导入底图
                </button>
                <button onClick={() => output("工程")}>
                  <Save />
                  保存工程 Ctrl+S
                </button>
                <button
                  onClick={() =>
                    setTheme(
                      theme === "auto"
                        ? "light"
                        : theme === "light"
                          ? "dark"
                          : "auto",
                    )
                  }
                >
                  <SunMoon />
                  外观 ·{" "}
                  {theme === "auto"
                    ? "跟随系统"
                    : theme === "light"
                      ? "浅色"
                      : "深色"}
                </button>
                <button
                  onClick={() => {
                    switchTool(0);
                    F(true);
                    M("");
                  }}
                >
                  <Maximize2 />
                  专注画布 Tab
                </button>
              </div>
            )}
          </div>
          <div className="float bar right dropdown">
            <button title="上传底图" onClick={() => file.current?.click()}>
              <ImagePlus />
            </button>
            <button
              title="视图设置"
              className={panel === "view" ? "on" : ""}
              onClick={() => {
                openSnap(false);
                P(panel === "view" ? "" : "view");
              }}
            >
              <SlidersHorizontal />
              <span>视图</span>
            </button>
            <i />
            <button className="primary" onClick={() => menuToggle("export")}>
              <Download />
              导出
            </button>
            {menu === "export" && (
              <div className="float menu">
                <button title="图纸排版 · Ctrl+P" onClick={showSheet}>
                  <Printer />
                  图纸排版与 PDF
                </button>
                <button
                  onClick={() => {
                    M("");
                    space.current = false;
                    openSumo(true);
                  }}
                >
                  <Network />
                  SUMO 双向工程
                </button>
                <button onClick={() => output("PNG")}>
                  <FileImage />
                  高清 PNG
                </button>
                <button onClick={() => output("SVG")}>
                  <FileCode2 />
                  矢量 SVG
                </button>
                <button onClick={() => output("工程")}>
                  <Save />
                  保存工程 .viaflow
                </button>
              </div>
            )}
          </div>
          <div className="float tools">
            {tools.map(([name, key, Icon], j) => (
              <button
                key={key}
                className={tool === j ? "on" : ""}
                title={name + " (" + key + ")"}
                onClick={() => switchTool(j)}
              >
                <Icon />
              </button>
            ))}
            <hr />
            <button
              title="吸附设置 · M 开关 · Alt 暂停"
              className={snap ? "on" : ""}
              onClick={() => {
                showMatch(undefined);
                openSnap(!snapPanel);
                P("");
              }}
            >
              <Magnet />
            </button>
          </div>
          <button
            className="float layer"
            aria-label="图层"
            onClick={() => {
              openSnap(false);
              P(panel === "layers" ? "" : "layers");
            }}
          >
            <Layers3 />
            图层{p.layers.length > 1 && <span>{active.name}</span>}
          </button>
          <div className="float zoom">
            <button title="缩小" onClick={() => zoom(0.8)}>
              <Minus />
            </button>
            <button title="重置" onClick={fit}>
              {Math.round(view.z * 100)}%
            </button>
            <button title="放大" onClick={() => zoom(1.25)}>
              <Plus />
            </button>
            <i />
            <button title="适应画幅" onClick={fit}>
              <Scan />
            </button>
          </div>
          {!help && !p.items.length && !p.image && !tool && !panel && (
            <div className="empty">
              <button onClick={() => file.current?.click()}>
                <ImagePlus />
                导入底图
              </button>
              <button onClick={() => switchTool(1)}>
                <Route />
                直接画路
              </button>
            </div>
          )}
          {drawing && (
            <div className="float hint">
              {draft.length ? "双击结束 · 退格撤回" : "单击添加节点 · 双击完成"}
              {draft.length > 1 && (
                <button title="完成道路" onClick={() => finish()}>
                  <Check />
                </button>
              )}
              <button onClick={() => switchTool(0)}>退出</button>
            </div>
          )}
          {snapPanel && (
            <SnapPanel
              options={options}
              set={configure}
              enabled={snap}
              toggle={() => {
                S(!snap);
                showMatch(undefined);
              }}
              close={() => openSnap(false)}
            />
          )}
          {panel === "layers" && (
            <Layers
              p={p}
              commit={layerCommit}
              active={active.id}
              activate={activate}
              close={() => P("")}
              select={(v) => {
                switchTool(0);
                select(v);
              }}
            />
          )}
          <Inspector
            coordinate={() => {
              M("");
              H(false);
              openCoord(true);
            }}
            design={(timing) => {
              M("");
              H(false);
              openDesign({ id: selected[0].id, timing });
            }}
            preview={preview}
            {...{ p, selected, panel, patch, remove, copy, commit, select }}
            close={() => P("")}
          />
        </>
      ) : (
        <button className="float layer" onClick={() => F(false)}>
          退出专注 · Tab
        </button>
      )}
      <Assistant
        {...{
          p,
          ids,
          select,
          say,
          ai,
          help,
          H,
          active,
          initialTask,
          thread,
          upload,
          commit,
          focus,
          panelWidth,
        }}
        resize={resizePanel}
        undo={() => history()}
        current={() => current.current}
        show={showCandidate}
        applyModel={(base, next, pick) => {
          if (current.current !== base) return say("工程已变化，请重新预览");
          commit(next);
          select(pick);
          say("已应用模型建议 · Ctrl+Z 撤销");
        }}
        output={(kind) =>
          kind === "图纸" || kind === "PDF" ? showSheet() : output(kind)
        }
      />
    </div>
  );
}

const Hits = memo(function Hits({
  available,
  picked,
  u,
  p,
  tool,
  patchRef,
}: {
  available: Item[];
  picked: Set<string>;
  u: number;
  p: Project;
  tool: number;
  patchRef: React.MutableRefObject<(v: Partial<Item>) => void>;
}) {
  return (
    <>
      {available.map((i) => {
        const a = i.points[0],
          active = picked.has(i.id);
        return (
          <g key={i.id} className={tool === 0 ? "object" : ""}>
            {i.kind === "road" ? (
              <path
                data-id={i.id}
                className={active ? "selected" : "hit"}
                d={path(i.points, i.smooth)}
                fill="none"
                strokeWidth={Math.max(15 * u, thickness(i, p) + 7 * u)}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              <rect
                data-id={i.id}
                className={active ? "selected" : "hit"}
                x={
                  a.x -
                  (i.kind === "label" ? (i.width * i.name.length) / 2 : 20 * u)
                }
                width={
                  i.kind === "label"
                    ? Math.max(i.width * i.name.length, 25 * u)
                    : 40 * u
                }
                y={a.y - (i.kind === "label" ? i.width : 30 * u)}
                height={i.kind === "label" ? i.width * 1.3 : 60 * u}
              />
            )}
            {active &&
              picked.size === 1 &&
              i.kind === "road" &&
              tool === 0 &&
              i.points.map((q, j) => {
                const mid = j && mix(q, i.points[j - 1]);
                return (
                  <g key={j} stroke="#2563eb" strokeWidth={2 * u} fill="white">
                    {!!mid && (
                      <circle
                        data-id={i.id}
                        data-mid={j}
                        cx={mid.x}
                        cy={mid.y}
                        r={4 * u}
                        fill="#d3e6ff"
                      />
                    )}
                    <circle
                      data-id={i.id}
                      data-index={j}
                      cx={q.x}
                      cy={q.y}
                      r={5 * u}
                      onContextMenu={() => {
                        if (i.points.length > 2)
                          patchRef.current({
                            points: i.points.filter((_, k) => k !== j),
                          });
                      }}
                    />
                  </g>
                );
              })}
          </g>
        );
      })}
    </>
  );
});
const Ghost = memo(function Ghost({
  selected,
  point,
  index,
  u,
}: {
  selected: Item[];
  point?: Pt;
  index: number;
  u: number;
}) {
  return (
    <g fill="none" stroke="#2563eb" strokeWidth={3 * u} strokeLinecap="round">
      {selected.map((i) => {
        const pts = point
          ? i.points.map((q, j) => (j === index ? point : q))
          : i.points;
        return i.kind === "road" ? (
          <path key={i.id} d={path(pts, i.smooth)} />
        ) : (
          <circle key={i.id} cx={pts[0].x} cy={pts[0].y} r={8 * u} />
        );
      })}
    </g>
  );
});
