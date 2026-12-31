import { probe } from "../../packages/project/agent";
import { useLayoutEffect, useRef, useState } from "react";
import {
  defaults,
  destination,
  sameModel,
  type Slot,
  type Profile,
} from "../../packages/project/assistant";
import {
  credential,
  forget,
  readSettings,
  remember,
  slots,
  type Saved,
} from "../../packages/project/modelSettings";
export type ModelSession = {
  profiles: Record<Slot, Profile>;
  saved: Saved;
  slot: Slot;
  preferred: Slot;
};
const names = {
  free: "免费在线 · Nemotron 3.5 Lightning",
  deepseek: "DeepSeek Flash · 官方",
  custom: "自定义 · OpenAI 兼容",
  ollama: "本地 · Ollama",
};

export function useModelSettings(
  session: ModelSession | undefined,
  setSession: (s: ModelSession) => void,
  warn: (error: string) => void,
) {
  const running = useRef<AbortController>();
  useLayoutEffect(() => () => running.current?.abort(), []);
  const key = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [notice, notify] = useState("");
  const [testImage, includeImage] = useState(false);
  const [settings, expand] = useState(false);
  const { slot, profiles, saved, preferred } = session ?? {
    profiles: defaults,
    saved: {} as Saved,
    slot: "free",
    preferred: "free",
  };
  const profile = profiles[slot];
  const entry = saved[slot];
  const stored = entry && sameModel(entry.profile, profile);
  const hasKey = stored && entry.hasKey;
  const free = slot === "free";
  const locked = free || slot === "deepseek";
  useLayoutEffect(() => {
    if (session) return;
    let live = true;
    readSettings()
      .then(({ slot, saved }) => {
        if (!live) return;
        const profiles: Record<Slot, Profile> = { ...defaults };
        for (const s of slots)
          profiles[s] =
            s === "deepseek"
              ? defaults.deepseek
              : (saved[s]?.profile ?? defaults[s]);
        setSession({ profiles, saved, slot, preferred: slot });
      })
      .catch(() => {
        if (!live) return;
        setSession({
          profiles: defaults,
          saved: {},
          slot: "free",
          preferred: "free",
        });
        warn("无法读取浏览器存储，仍可临时使用模型");
      });
    return () => {
      live = false;
    };
  }, [session]);
  function patch(delta: Partial<Profile>) {
    setSession({
      ...session!,
      profiles: { ...profiles, [slot]: { ...profile, ...delta } },
    });
    notify("");
    warn("");
  }
  function typedKey() {
    return free ? "" : (key.current?.value.trim() ?? "");
  }
  async function getToken() {
    return typedKey() || (hasKey ? credential(slot, profile) : "");
  }
  function checkProfile() {
    destination(profile);
    if (slot === "deepseek" && !typedKey() && !hasKey)
      throw Error("请填写 DeepSeek API Key");
    if (typedKey() && sameModel(profile, defaults.free))
      throw Error("免费模型无需密钥，请移除 API Key");
  }
  async function saveSettings(remove = false, tested = false) {
    warn("");
    notify("");
    if (!remove) {
      try {
        checkProfile();
      } catch (e) {
        warn((e as Error).message);
        return;
      }
    }
    setSaving(true);
    try {
      if (remove) {
        await forget(slot);
        const next = { ...saved };
        delete next[slot];
        setSession({
          profiles: { ...profiles, [slot]: defaults[slot] },
          saved: next,
          slot: "free",
          preferred: preferred === slot ? "free" : preferred,
        });
        notify("已清除此模型的配置和密钥");
      } else {
        const value = await getToken();
        let message = "";
        if (tested) {
          const c = document.createElement("canvas");
          c.width = 320;
          c.height = 200;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = "#ecf0f5";
          ctx.fillRect(0, 0, 320, 200);
          ctx.fillStyle = "#596575";
          ctx.fillRect(0, 93, 320, 14);
          ctx.fillRect(153, 0, 14, 200);
          const controller = new AbortController();
          running.current = controller;
          notify(
            testImage
              ? "正在测试文字、多轮工具和合成底图…"
              : "正在测试文字和多轮工具…",
          );
          message = await probe(
            profile,
            value,
            testImage ? c.toDataURL() : undefined,
            controller.signal,
          );
          controller.signal.throwIfAborted();
        }
        const storedProfile =
          tested && testImage && slot !== "free"
            ? { ...profile, vision: true }
            : profile;
        const result = await remember(slot, storedProfile, value);
        setSession({
          ...session!,
          profiles: { ...profiles, [slot]: storedProfile },
          preferred: slot,
          saved: result ? { ...saved, [slot]: result } : saved,
        });
        notify(message || "已设为默认，下次打开即可使用");
      }
      if (key.current) key.current.value = "";
      expand(false);
    } catch (error) {
      notify("");
      warn(
        tested && error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : remove
            ? "清除失败，请检查浏览器存储"
            : "保存失败，请检查浏览器存储或重新填写密钥",
      );
    } finally {
      setSaving(false);
    }
  }

  const modelFields = (
    <>
      <label>
        接口与模型
        <select
          value={slot}
          onChange={(e) => {
            setSession({ ...session!, slot: e.target.value as Slot });
            expand(false);
            notify("");
            warn("");
          }}
        >
          {slots.map((s) => (
            <option key={s} value={s}>
              {names[s]}
              {s === preferred ? "（默认）" : ""}
            </option>
          ))}
        </select>
      </label>
      {free ? (
        <>
          <small>
            免费试用默认由 Kilo 提供，文字用 Lightning，图片用
            Particle-1。可单独选择社区视觉模型。无需密钥，服务可能记录输入并限流，请勿发送个人或保密信息。
          </small>
          {preferred !== slot && (
            <button onClick={() => saveSettings()}>设为默认模型</button>
          )}
        </>
      ) : (
        <>
          {entry && (
            <div className="row model-saved">
              <small>
                {stored
                  ? profile.model + (hasKey ? " · 已保存密钥" : " · 已保存")
                  : "配置已修改"}
              </small>
              <button onClick={() => expand(!settings)}>
                {settings ? "收起" : "管理配置"}
              </button>
            </div>
          )}
          {(!entry || settings) && (
            <>
              {!locked && (
                <>
                  <input
                    aria-label="完整接口地址"
                    placeholder="https://…/v1/chat/completions"
                    value={profile.endpoint}
                    onChange={(e) =>
                      patch({ endpoint: e.target.value, vision: false })
                    }
                    autoComplete="off"
                  />
                  <input
                    aria-label="模型名称"
                    placeholder="模型名称"
                    maxLength={128}
                    value={profile.model}
                    onChange={(e) =>
                      patch({ model: e.target.value, vision: false })
                    }
                    autoComplete="off"
                  />
                </>
              )}
              <input
                key={JSON.stringify([slot, profile.endpoint, profile.model])}
                aria-label="API Key"
                type="password"
                autoComplete="off"
                ref={key}
                placeholder={
                  hasKey
                    ? "留空沿用已保存的密钥"
                    : slot === "deepseek"
                      ? "DeepSeek API Key"
                      : "API Key（可选）"
                }
                onChange={() => notify("")}
              />
              <small>
                {slot === "deepseek" ? "官方 API 按用量计费。" : ""}
                保存后，此浏览器可复用配置和密钥。共享设备请勿保存。
              </small>
              <div className="row">
                <button onClick={() => saveSettings()}>保存并设为默认</button>
                {entry && (
                  <button onClick={() => saveSettings(true)}>清除配置</button>
                )}
              </div>
            </>
          )}
          {stored && !settings && preferred !== slot && (
            <button onClick={() => saveSettings()}>设为默认模型</button>
          )}
        </>
      )}
      <details className="agent-test">
        <summary>测试连接与能力</summary>
        <label>
          <input
            type="checkbox"
            checked={testImage}
            onChange={(e) => includeImage(e.target.checked)}
          />
          额外测试合成路口图
        </label>
        <small>
          发送 {testImage ? 3 : 2} 次内置测试。
          {free
            ? testImage
              ? "免费试用，图片由 Particle-1 处理。"
              : "免费试用。"
            : "服务可能按用量计费。"}
          全部通过后设为默认。
        </small>
        <button type="button" onClick={() => saveSettings(false, true)}>
          测试并保存
        </button>
      </details>
      {notice && <small role="status">{notice}</small>}
    </>
  );
  return {
    modelFields,
    profile,
    free,
    saving,
    patch,
    checkProfile,
    getToken,
    usesKey: Boolean(typedKey() || hasKey),
  };
}
