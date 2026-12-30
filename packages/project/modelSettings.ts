import { createStore, get, getMany, setMany, del } from "idb-keyval";
import {
  defaults,
  destination,
  sameModel,
  type Profile,
  type Slot,
} from "./assistant.ts";

const db = createStore("viaflow-models-v1", "settings");
export const slots = Object.keys(defaults) as Slot[];
type Sealed = {
  key: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
};
type Entry = { profile: Profile; secret?: Sealed };
export type Saved = Partial<
  Record<Slot, { profile: Profile; hasKey: boolean }>
>;

// Bind each credential to one protocol, destination and model, including the slot.
function binding(slot: Slot, p: Profile) {
  return new TextEncoder().encode(
    JSON.stringify([slot, p.api, p.endpoint, p.model]),
  );
}
export async function seal(
  slot: Slot,
  p: Profile,
  value: string,
): Promise<Sealed> {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: binding(slot, p) },
    key,
    new TextEncoder().encode(value),
  );
  return { key, iv, data };
}
export async function unseal(slot: Slot, p: Profile, secret: Sealed) {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: secret.iv, additionalData: binding(slot, p) },
    secret.key,
    secret.data,
  );
  return new TextDecoder().decode(bytes);
}
export async function readSettings() {
  const [active, ...entries] = await getMany(["active", ...slots], db);
  const saved: Saved = {};
  slots.forEach((slot, i) => {
    const entry = entries[i] as Entry | undefined;
    if (!entry || slot === "free") return;
    const p = entry.profile;
    if (
      !p ||
      p.api !== defaults[slot].api ||
      typeof p.model !== "string" ||
      typeof p.endpoint !== "string" ||
      typeof p.vision !== "boolean" ||
      (slot === "deepseek" && !sameModel(p, defaults.deepseek))
    )
      return;
    try {
      destination(p);
      saved[slot] = { profile: p, hasKey: !!entry.secret };
    } catch {
      /* Ignore a damaged entry without disabling other models. */
    }
  });
  const slot: Slot =
    slots.includes(active) && saved[active as Slot] ? active : "free";
  return { slot, saved };
}
export async function remember(slot: Slot, profile: Profile, token: string) {
  destination(profile);
  if (slot === "free") {
    await setMany([["active", slot]], db);
    return;
  }
  const secret = token ? await seal(slot, profile, token) : undefined;
  const entry = { profile, secret };
  await setMany(
    [
      ["active", slot],
      [slot, entry],
    ],
    db,
  );
  return { profile, hasKey: !!secret };
}
export function forget(slot: Slot) {
  return del(slot, db);
}
export async function credential(slot: Slot, profile: Profile) {
  try {
    const entry = await get<Entry>(slot, db);
    if (entry?.secret && sameModel(entry.profile, profile))
      return await unseal(slot, profile, entry.secret);
  } catch {
    /* Never echo a credential or a storage error. */
  }
  throw Error("已保存的密钥不可用，请重新配置");
}
