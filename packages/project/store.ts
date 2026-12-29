import { get, setMany, createStore, getMany, keys, delMany } from "idb-keyval";
import type { Project } from "../core/model";
export type Recent = { id: string; name: string; time: number; thumb: string };
const db = createStore("viaflow-01", "projects");
const dbKey = (id: string) => "project:" + id;
export async function recent() {
  const indexes = (await keys<string>(db)).filter((k) => k.startsWith("info:"));
  return (await getMany<Recent>(indexes, db))
    .filter((v): v is Recent => !!v)
    .sort((a, b) => b.time - a.time);
}
export const read = (id: string) => get<Project>(dbKey(id), db);
export async function save(p: Project, thumb: string) {
  await setMany(
    [
      [dbKey(p.id), p],
      ["info:" + p.id, { id: p.id, name: p.name, thumb, time: Date.now() }],
    ],
    db,
  );
}
export async function remove(id: string) {
  await delMany([dbKey(id), "info:" + id], db);
}
