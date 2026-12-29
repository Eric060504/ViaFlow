import { blank, item, type Project } from "../packages/core/model";
const image = (content: string) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760">' +
      content +
      "</svg>",
  );
function city(blue: boolean) {
  let seed = 412;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let blocks = "";
  for (let x = -400; x < 1700; x += 126)
    for (let y = -400; y < 1200; y += 88) {
      const park = random() < 0.12;
      blocks +=
        '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="116" height="78" fill="' +
        (park ? "#cce6d4" : blue ? "#e6ebf3" : "#e8eaea") +
        '" rx="6"/>';
      if (!park)
        for (let n = 0; n < 6; n++)
          blocks +=
            '<rect x="' +
            (x + 8 + 34 * (n % 3)) +
            '" y="' +
            (y + 9 + (n > 2 ? 32 : 0)) +
            '" width="' +
            (17 + 14 * random()) +
            '" height="' +
            (12 + 15 * random()) +
            '" rx="2" fill="' +
            (blue ? "#d7e0ef" : "#dce0e1") +
            '"/>';
    }
  return image(
    '<rect width="100%" height="100%" fill="#fafbfc"/><g transform="rotate(' +
      (blue ? 16 : -12) +
      ' 600 380)">' +
      blocks +
      '</g><path d="' +
      (blue
        ? "M0 700Q280 550 360 630T800 600T1200 180"
        : "M-30 650C300 740 500 340 900 480S1200 320 1300 400") +
      '" fill="none" stroke="#c5e3fa" stroke-width="95"/>',
  );
}
function cross() {
  const arm =
    '<g><path d="M-112 120V680H112V120" fill="#fefefe"/><path d="M-4 180V680M4 180V680" stroke="#e3bb52" stroke-width="4"/><path d="M-56 190V680M56 190V680" stroke="#bfc8d0" stroke-width="3" stroke-dasharray="19 12"/><path d="M-108 142H108" stroke="#c0c9d2" stroke-width="32" stroke-dasharray="7 7"/><path d="M0 184H110" stroke="#8898ac" stroke-width="5"/><path d="M82 245V285M72 258L82 244L92 258 M30 285V265L16 250M16 264V250H30" stroke="#6c7e92" stroke-width="4" fill="none"/></g>';
  return image(
    '<rect width="100%" height="100%" fill="#d2e6da"/><g transform="translate(600 380)"><rect x="-129" y="-620" width="258" height="1240" fill="#e0e3e7"/><rect x="-620" y="-129" width="1240" height="258" fill="#e0e3e7"/><rect x="-159" y="-159" width="318" height="318" rx="36" fill="white"/>' +
      [0, 90, 180, 270]
        .map((d) => '<g transform="rotate(' + d + ')">' + arm + "</g>")
        .join("") +
      "</g>",
  );
}
export const names = ["滨江片区交通量调查", "主干道与支路", "十字路口转向流量"];
export const subtitles = ["饱和度热力图", "道路分级与标注", "交叉口示意图"];
export function example(k: number): Project {
  const p = blank(names[k] + " · 示例");
  p.image = k === 2 ? cross() : city(k === 1);
  p.legend = k === 0;
  p.label = k === 2 ? "交通量" : "名称";
  const road = (
    name: string,
    volume: number,
    pts: number[],
    width = 14,
    color?: string,
    lanes = 2,
  ) => {
    const points = [];
    for (let j = 0; j < pts.length; j += 2)
      points.push({ x: pts[j], y: pts[j + 1] });
    p.items.push({
      ...item("road", name, points),
      volume,
      width,
      lanes,
      smooth: true,
      color,
      direction: k === 2 ? "forward" : "none",
    });
  };
  if (k === 0) {
    road(
      "滨江路",
      1680,
      [0, 554, 190, 525, 427, 410, 680, 350, 880, 376, 1070, 390, 1200, 310],
      19,
    );
    road("江南大道", 4110, [0, 295, 314, 225, 570, 170, 930, 95, 1200, 36], 18);
    road("临桥路", 3660, [270, 0, 314, 225, 370, 332, 427, 410, 569, 760], 16);
    road("新城路", 2400, [526, 0, 570, 170, 614, 256, 680, 350, 817, 760]);
    road("中山路", 4630, [900, 0, 930, 95, 880, 376, 845, 512, 919, 760], 20);
    road("东湖路", 3150, [0, 417, 370, 332, 614, 256, 908, 217, 1200, 148], 14);
    road("南堤路", 1610, [440, 760, 600, 582, 845, 580, 1025, 612, 1200, 570]);
  } else if (k === 1) {
    const a = "#245fbd",
      b = "#6999df",
      c = "#699f99";
    road("西街", 500, [452, 0, 390, 226, 325, 445, 246, 760], 11, b);
    road("文澜路", 800, [920, 0, 826, 310, 739, 592, 684, 760], 11, b);
    road("林荫路", 600, [0, 338, 325, 445, 739, 592, 1200, 716], 11, c);
    road(
      "云杉街",
      480,
      [240, 0, 390, 226, 590, 340, 826, 310, 1200, 182],
      11,
      c,
    );
    road(
      "环城大道",
      2250,
      [96, 120, 390, 226, 590, 340, 906, 436, 1200, 520],
      24,
      a,
    );
    road("中央大街", 2000, [697, 0, 590, 340, 468, 760], 22, a);
    road(
      "东环路",
      1230,
      [
        0, 200, 158, 150, 390, 226, 539, 130, 826, 125, 1023, 220, 1085, 385,
        906, 436, 739, 592, 528, 566, 325, 445, 158, 150,
      ],
      13,
      b,
    );
  } else {
    road(
      "南向东",
      420,
      [630, 760, 630, 505, 638, 455, 675, 413, 765, 413, 1200, 413],
      13,
      "#2563eb",
      1,
    );
    road(
      "西向北",
      360,
      [0, 409, 475, 409, 555, 403, 625, 338, 630, 270, 630, 0],
      14,
      "#f59e0b",
      1,
    );
    road("东向西", 820, [1200, 297, 0, 297], 16, "#07966a", 1);
    road("北向南", 740, [519, 0, 519, 760], 16, "#245eb9", 1);
    road("南向北", 910, [682, 760, 682, 0], 16, "#7563c2", 1);
    road("西向东", 820, [0, 462, 1200, 462], 16, "#07966a", 1);
    p.items.push(item("junction", "中心路口", [{ x: 600, y: 380 }]));
  }
  return p;
}
