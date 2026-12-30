import type { Project } from "./model.ts";

// ISO A series, short side first. Screen zoom never enters these calculations.
export const papers = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
} as const;
export const typefaces = {
  仿宋: "FangSong, STFangsong, SimSun, serif",
  黑体: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
  宋体: 'SimSun, "Songti SC", "Noto Serif CJK SC", serif',
};
export type Sheet = {
  paper: keyof typeof papers;
  landscape: boolean;
  margin: number;
  font: keyof typeof typefaces;
  titlePt: number;
  title: string;
  project: string;
  scale: string;
  date: string;
  source: string;
  scope: string;
  north: boolean;
  angle: number;
  number: string;
  note: string;
  frame: boolean;
  legend: boolean;
  background: boolean;
};
export function defaultSheet(p: Project): Sheet {
  return {
    paper: "A3",
    landscape: true,
    margin: 5,
    font: "仿宋",
    titlePt: 18,
    title: "",
    project: "",
    scale: "",
    date: "",
    source: "",
    scope: "",
    north: true,
    angle: 0,
    number: "1-01",
    note: "",
    frame: true,
    legend: Boolean(p.legend),
    background: true,
  };
}
export function validateSheet(s: Sheet) {
  const line = (v: string, max: number) =>
    typeof v === "string" && v.length <= max && !/[\r\n]/.test(v);
  if (
    !s ||
    typeof s.paper !== "string" ||
    !Object.hasOwn(papers, s.paper) ||
    typeof s.font !== "string" ||
    !Object.hasOwn(typefaces, s.font) ||
    !Number.isInteger(s.margin) ||
    s.margin < 5 ||
    s.margin > 30 ||
    !Number.isInteger(s.titlePt) ||
    s.titlePt < 12 ||
    s.titlePt > 36 ||
    !line(s.title, 64) ||
    !line(s.number, 16) ||
    !line(s.project, 64) ||
    !line(s.scale, 16) ||
    !line(s.date, 20) ||
    !line(s.source, 80) ||
    !line(s.scope, 40) ||
    !Number.isInteger(s.angle) ||
    s.angle < 0 ||
    s.angle > 359 ||
    typeof s.note !== "string" ||
    s.note.length > 300 ||
    [s.landscape, s.frame, s.legend, s.background, s.north].some(
      (v) => typeof v !== "boolean",
    )
  )
    throw Error("图纸设置无效，请检查纸张、边距和标题栏");
}
export function sheetSize(s: Sheet) {
  const [short, long] = papers[s.paper];
  return s.landscape ? { w: long, h: short } : { w: short, h: long };
}
// A3 landscape master, in mm. Allow 5 mm more at the binding edge.
export function layout(s: Sheet) {
  const { w, h } = sheetSize(s);
  const unit = Math.min(w, h) / 297;
  const left = s.margin + 5 * unit,
    width = w - s.margin - left;
  const block = (s.landscape ? 22 : 31) * unit;
  const footer = h - s.margin - block,
    height = footer - s.margin;
  const side = width * (s.landscape ? 76.65 / 405 : 0.25);
  const gap = 5 * unit;
  const main = width - side - gap;
  const pad = 4 * unit;
  const area = s.frame
    ? { x: left, y: s.margin, w: main, h: height }
    : { x: left, y: s.margin, w: width, h: h - 2 * s.margin };
  return {
    w,
    h,
    unit,
    left,
    width,
    block,
    footer,
    height,
    side,
    gap,
    main,
    titleSize: (s.titlePt * 25.4) / 72,
    body: {
      x: area.x + pad,
      y: area.y + pad,
      w: area.w - 2 * pad,
      h: area.h - 2 * pad,
    },
  };
}

export function wrapNote(text: string, columns: number) {
  return text.split(/\r?\n/).flatMap((paragraph) => {
    const lines = [""];
    let used = 0;
    for (const char of paragraph) {
      const size = char.charCodeAt(0) < 128 ? 0.58 : 1;
      if (used + size > columns && !/[，。、；：！？）》」]/.test(char)) {
        lines.push("");
        used = 0;
      }
      lines[lines.length - 1] += char;
      used += size;
    }
    return lines;
  });
}
