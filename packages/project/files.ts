import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import {
  migrate,
  upgrade,
  validate,
  uid,
  type Project,
} from "../core/model.ts";
const manifest = { format: "viaflow", version: 4 };
export function pack(p: Project) {
  return zipSync(
    {
      "manifest.json": strToU8(JSON.stringify(manifest)),
      "project.json": strToU8(JSON.stringify(validate(p))),
    },
    { level: 2 },
  );
}
export function unpack(data: Uint8Array, name: string): Project {
  try {
    return decode(data, name);
  } catch (e) {
    throw Error("无法打开工程，请检查文件格式及内容 · " + (e as Error).message);
  }
}
function decode(data: Uint8Array, name: string): Project {
  if (data[0] !== 80)
    return migrate(JSON.parse(strFromU8(data).replace(/^\uFEFF/, "")), name);
  let total = 0;
  const entries = unzipSync(data, {
    filter: (f) => {
      if (!["manifest.json", "project.json"].includes(f.name)) return false;
      total += f.originalSize;
      if (total > 150 * 1024 * 1024) throw Error("工程解压后超过 150 MB");
      return true;
    },
  });
  const read = (n: string) => JSON.parse(strFromU8(entries[n]));
  const m = read("manifest.json");
  if (m.format !== manifest.format || ![1, 2, 3, 4].includes(m.version))
    throw Error("不支持的工程版本");
  const project = { ...read("project.json"), id: uid() };
  if (m.version === 3 && (!project.layers || !project.plans))
    throw Error("旧工程缺少图层或方案");
  return validate(m.version < 4 ? upgrade(project, m.version) : project);
}
export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(Error("底图无法读取"));
    im.src = src;
  });
}
export async function bitmap(file: File) {
  const image = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const im = await loadImage(image);
  return { image, w: im.naturalWidth, h: im.naturalHeight };
}
export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
