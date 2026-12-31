import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { score } from "../tests/agent-map-score.mjs";
import { hashes } from "../tests/agent-images.mjs";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const { outputFiles } = await build({
    entryPoints: ["packages/core/map-trace.ts"],
    bundle: true,
    format: "iife",
    globalName: "colorTest",
    write: false,
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  for (const variant of ["native", "half", "double", "jpeg"]) {
    let P = 0,
      R = 0;
    for (const name in hashes) {
      const src =
        "data:image/png;base64," +
        readFileSync("docs/live91/" + name + ".png").toString("base64");
      const out = await page.evaluate(
        async ({ variant, src }) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          const c = document.createElement("canvas"),
            w = variant === "half" ? 256 : variant === "double" ? 1024 : 512;
          c.width = c.height = w;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0, w, w);
          if (variant === "jpeg") {
            img.src = c.toDataURL("image/jpeg", 0.85);
            await img.decode();
            ctx.drawImage(img, 0, 0);
          }
          const t = performance.now();
          const drafts = colorTest.traceMap(
            ctx.getImageData(0, 0, w, w).data,
            w,
            w,
            { x: 0, y: 0, w: 512, h: 512 },
          );
          return { drafts, ms: Math.round(performance.now() - t) };
        },
        { variant, src },
      );
      const s = score(name, out.drafts);
      P += s.precision.hit / s.precision.length;
      R += s.recall.hit / s.recall.length;
      console.log(
        variant,
        name,
        s.predicted,
        s.precision.percent,
        s.recall.percent,
        out.ms,
      );
    }
    console.log(variant, "macro", (P * 25).toFixed(1), (R * 25).toFixed(1));
  }
} finally {
  await browser.close();
}
