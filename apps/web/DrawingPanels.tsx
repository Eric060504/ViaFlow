import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  Route,
  TrafficCone,
  Trash2,
  Type,
  X,
  Search,
  Layers3,
} from "lucide-react";
import {
  type Project,
  type Item,
  type Layer,
  roadColor,
  ratio,
  uid,
} from "../../packages/core/model";
import {
  editBatch,
  groupLayers,
  reorder,
  writable,
  type Batch,
  type SnapOptions,
} from "../../packages/core/drawing";

export type Preview = (
  project: Project,
  title: string,
  detail: string,
  selection?: string[],
) => void;
type Props = {
  p: Project;
  commit: (p: Project) => void;
  select: (ids: string[]) => void;
  active: string;
  activate: (id: string) => void;
  close: () => void;
};

export function Layers({ p, commit, select, active, activate, close }: Props) {
  const [query, search] = useState(""),
    [filter, setFilter] = useState(""),
    [limit, more] = useState(40);
  const groups = groupLayers(p).reverse(),
    current = groups.find((g) => g.layer.id === active)!;
  const layer = current.layer;
  function update(v: Partial<Layer>) {
    commit({
      ...p,
      layers: p.layers.map((l) => (l.id === active ? { ...l, ...v } : l)),
    });
  }
  function add() {
    let n = p.layers.length + 1;
    while (p.layers.some((l) => l.name === "图层 " + n)) n++;
    const l = { id: uid(), name: "图层 " + n };
    commit({ ...p, layers: [...p.layers, l] });
    activate(l.id);
    search("");
    setFilter("");
    more(40);
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>(".layer-name")?.select(),
    );
  }
  const visible = current.items
    .filter(
      (i) =>
        i.name.toLowerCase().includes(query.trim().toLowerCase()) &&
        (!filter ||
          i.kind === filter ||
          (filter === "missing" && i.kind === "road" && ratio(i, p) === null)),
    )
    .reverse();
  const targets = writable(layer) ? visible.filter(writable) : [];
  return (
    <aside className="float inspector tree">
      <h3>
        图层 <small>{p.layers.length}</small>
        <button title="新建图层" onClick={add}>
          <Plus />
        </button>
        <button title="关闭面板" onClick={close}>
          <X />
        </button>
      </h3>
      <div className="groups">
        {groups.map(({ layer: l, items }) => {
          const adjust = (v: Partial<Layer>) =>
            commit({
              ...p,
              layers: p.layers.map((a) => (a.id === l.id ? { ...a, ...v } : a)),
            });
          return (
            <div
              className={"row layerrow group " + (l === layer ? "current" : "")}
              key={l.id}
            >
              <button
                aria-label={"切换到 " + l.name}
                aria-pressed={l === layer}
                title={"切换到 " + l.name}
                onClick={() => {
                  activate(l.id);
                  more(40);
                  search("");
                  setFilter("");
                }}
              >
                {l === layer ? <Check /> : <Layers3 />}
                <b>{l.name}</b>
                <small>{items.length}</small>
              </button>
              <button
                title={l.locked ? "解锁图层" : "锁定图层"}
                onClick={() => adjust({ locked: !l.locked })}
              >
                {l.locked ? <Lock /> : <Unlock />}
              </button>
              <button
                title={l.hidden ? "显示图层" : "隐藏图层"}
                onClick={() => adjust({ hidden: !l.hidden })}
              >
                {l.hidden ? <EyeOff /> : <Eye />}
              </button>
            </div>
          );
        })}
      </div>
      <div className="row layer-actions">
        <input
          key={active}
          className="layer-name"
          aria-label="当前图层名称"
          defaultValue={layer.name}
          maxLength={48}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") e.currentTarget.value = layer.name;
          }}
          onBlur={(e) => {
            const name = e.target.value.trim();
            e.target.value = name || layer.name;
            if (name && name !== layer.name) update({ name });
          }}
        />
        <button
          title="上移图层"
          disabled={groups[0] === current}
          onClick={() => commit(reorder(p, active, 1))}
        >
          <ArrowUp />
        </button>
        <button
          title="下移图层"
          disabled={groups.at(-1) === current}
          onClick={() => commit(reorder(p, active, -1))}
        >
          <ArrowDown />
        </button>
        <button
          title="删除空图层"
          disabled={
            groups.length === 1 || !!current.items.length || !writable(layer)
          }
          onClick={() => {
            const layers = p.layers.filter((l) => l !== layer);
            commit({ ...p, layers });
            activate(layers.at(-1)!.id);
          }}
        >
          <Trash2 />
        </button>
      </div>
      {!writable(layer) && (
        <small>
          此图层已{layer.hidden ? "隐藏" : "锁定"}，请切换到可编辑图层后绘制。
        </small>
      )}
      <hr />
      <div className="row filter">
        <Search size={15} />
        <input
          aria-label="搜索当前图层"
          placeholder="搜索当前图层"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            more(40);
          }}
        />
        <select
          aria-label="对象类型"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            more(40);
          }}
        >
          <option value="">全部类型</option>
          <option value="road">道路</option>
          <option value="missing">数据不全</option>
          <option value="junction">路口</option>
          <option value="label">文字</option>
        </select>
      </div>
      <div className="row count">
        <small>匹配 {visible.length} 个对象</small>
        <button
          disabled={!targets.length}
          onClick={() => select(targets.map((i) => i.id))}
        >
          选中可编辑项 ({targets.length})<ChevronRight />
        </button>
      </div>
      <div className="object-list">
        {visible.slice(0, limit).map((t) => {
          const Icon =
            t.kind === "road" ? Route : t.kind === "label" ? Type : TrafficCone;
          const modify = (v: Partial<Item>) =>
            commit({
              ...p,
              items: p.items.map((a) => (a === t ? { ...a, ...v } : a)),
            });
          return (
            <div key={t.id} className="row layerrow">
              <button
                disabled={!writable(layer) || !writable(t)}
                onClick={() => select([t.id])}
              >
                <Icon
                  style={{ color: t.kind === "road" ? roadColor(t, p) : "" }}
                />
                <b>{t.name}</b>
              </button>
              <button
                disabled={!writable(layer)}
                title={t.locked ? "解锁" : "锁定"}
                onClick={() => modify({ locked: !t.locked })}
              >
                {t.locked ? <Lock /> : <Unlock />}
              </button>
              <button
                disabled={!writable(layer)}
                title={t.hidden ? "显示" : "隐藏"}
                onClick={() => modify({ hidden: !t.hidden })}
              >
                {t.hidden ? <EyeOff /> : <Eye />}
              </button>
            </div>
          );
        })}
        {visible.length > limit && (
          <button onClick={() => more(limit + 40)}>再显示 40 项</button>
        )}
        {!current.items.length && <small>新绘制的对象会放入当前图层。</small>}
      </div>
      {p.image && (
        <label>
          底图不透明度
          <input
            type="range"
            min="0"
            max="1"
            step=".01"
            value={p.opacity}
            onChange={(e) => commit({ ...p, opacity: +e.target.value })}
          />
        </label>
      )}
    </aside>
  );
}

const numeric = [
  ["volume", "交通量 (veh/h)", 0, 1e7, false],
  ["lanes", "车道数", 1, 100, true],
  ["capacity", "单车道容量", 1, 1e7, false],
  ["width", "线宽 (px)", 0.1, 200, false],
] as const;
export function BatchForm({
  p,
  selected,
  preview,
}: {
  p: Project;
  selected: Item[];
  preview: Preview;
}) {
  const roads = selected.filter((i) => i.kind === "road");
  const [fields, set] = useState<Record<string, string>>({});
  function bind(k: string) {
    return {
      value: fields[k] ?? "",
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        set({ ...fields, [k]: e.target.value }),
    };
  }
  const patch: Batch = {},
    changes: string[] = [];
  let error = "";
  if (fields.layerId) {
    patch.layerId = fields.layerId;
    changes.push("移入 " + p.layers.find((l) => l.id === fields.layerId)?.name);
  }
  for (const [k, label, min, max, int] of numeric) {
    if (!fields[k]) continue;
    const n = Number(fields[k]);
    if (
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (int && !Number.isInteger(n))
    )
      error =
        label + " 请输入 " + min + " 至 " + max + (int ? " 的整数" : " 的数值");
    patch[k] = n;
    changes.push(label + " " + n);
  }
  const directions = {
    none: "不显示",
    forward: "正向",
    reverse: "反向",
    bidirectional: "双向",
  };
  if (fields.direction) {
    const d = fields.direction as keyof typeof directions;
    patch.direction = d;
    changes.push("箭头 " + directions[d]);
  }
  if (fields.color) {
    patch.color =
      fields.color === "auto" ? undefined : fields.custom || "#2563eb";
    changes.push(patch.color || "恢复 V/C 着色");
  }
  if (fields.clearVolume) {
    patch.volume = null;
    changes.push("清空交通量");
  }
  if (fields.clearCapacity) {
    patch.capacity = null;
    changes.push("恢复默认容量");
  }
  const result =
    !error && changes.length
      ? editBatch(
          p,
          selected.map((i) => i.id),
          patch,
        )
      : null;
  return (
    <>
      {!!roads.length && (
        <small>
          留空保持原值。道路参数仅影响所选的 {roads.length} 条道路。
        </small>
      )}
      {p.layers.length > 1 && (
        <label>
          移至图层
          <select aria-label="移至图层" {...bind("layerId")}>
            <option value="">保持原图层</option>
            {p.layers.filter(writable).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!!roads.length && (
        <>
          {numeric.map(([k, label, min, max, int]) => {
            const mixed = roads.some((i) => i[k] !== roads[0][k]);
            const clear =
              k === "volume"
                ? "clearVolume"
                : k === "capacity"
                  ? "clearCapacity"
                  : null;
            return (
              <label key={k}>
                {label}
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={int ? 1 : "any"}
                  disabled={!!(clear && fields[clear])}
                  placeholder={
                    clear && fields[clear]
                      ? "将清空"
                      : mixed
                        ? "多个值"
                        : String(roads[0][k] ?? "未设置")
                  }
                  {...bind(k)}
                />
              </label>
            );
          })}
          {p.weighted && (
            <small>视图按流量显示线宽，手动线宽将在关闭该选项后生效。</small>
          )}
          <label>
            方向箭头
            <select {...bind("direction")}>
              <option value="">保持原值</option>
              {Object.entries(directions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            道路着色
            <select {...bind("color")}>
              <option value="">保持原值</option>
              <option value="auto">按 V/C</option>
              <option value="custom">自定义</option>
            </select>
          </label>
          {fields.color === "custom" && (
            <label>
              自定义颜色
              <input
                type="color"
                {...bind("custom")}
                value={fields.custom || "#2563eb"}
              />
            </label>
          )}
          <details>
            <summary>清空数据</summary>
            {["clearVolume", "clearCapacity"].map((k, j) => (
              <label key={k}>
                {j ? "恢复默认容量" : "清空交通量"}
                <input
                  type="checkbox"
                  checked={!!fields[k]}
                  onChange={(e) =>
                    set({
                      ...fields,
                      [k]: e.target.checked ? "yes" : "",
                      [j ? "capacity" : "volume"]: "",
                    })
                  }
                />
              </label>
            ))}
          </details>
        </>
      )}
      {error && <small className="danger">{error}</small>}
      {(roads.length > 0 || p.layers.length > 1) && (
        <button
          className="primary"
          disabled={!result?.changed}
          onClick={() =>
            result &&
            preview(
              result.project,
              "修改 " + result.changed + " 个对象",
              changes.join(" · "),
            )
          }
        >
          预览修改{result ? " (" + result.changed + ")" : ""}
        </button>
      )}
    </>
  );
}

export function SnapPanel({
  options,
  set,
  enabled,
  toggle,
  close,
}: {
  options: SnapOptions;
  set: (opts: SnapOptions) => void;
  enabled: boolean;
  toggle: () => void;
  close: () => void;
}) {
  return (
    <aside className="float inspector tree snap-panel">
      <h3>
        绘图吸附
        <button title="关闭面板" onClick={close}>
          <X />
        </button>
      </h3>
      <label>
        启用吸附
        <input type="checkbox" checked={enabled} onChange={toggle} />
      </label>
      <hr />
      {(["node", "mid", "edge", "grid"] as const).map((k, j) => (
        <label key={k}>
          {["端点、节点与路口", "直线中点", "直线上的最近点", "网格交点"][j]}
          <input
            type="checkbox"
            checked={options[k]}
            onChange={() => set({ ...options, [k]: !options[k] })}
          />
        </label>
      ))}
      {options.grid && (
        <label>
          网格间距
          <select
            value={options.spacing}
            onChange={(e) => set({ ...options, spacing: +e.target.value })}
          >
            {[5, 10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} 画幅像素
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        吸附半径 · {options.radius} px
        <input
          type="range"
          min={3}
          max={20}
          value={options.radius}
          onChange={(e) => set({ ...options, radius: +e.target.value })}
        />
      </label>
      <small>按住 Alt 暂停吸附，绘制时按住 Shift 约束为 45° 的倍数。</small>
    </aside>
  );
}
