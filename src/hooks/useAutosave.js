import { useEffect, useRef, useState } from "react";
import { AUTOSAVE_INTERVALS, DEFAULT_AUTOSAVE_SETTINGS, parseAutosaveSettings, shouldRunAutosave } from "../domain/autosave.js";

const STORAGE_KEY = "packaging-studio-autosave-settings";

function readSettings() {
  return parseAutosaveSettings(window.localStorage.getItem(STORAGE_KEY));
}

export function useAutosave({ available, activeProjectId, isDirty, projectBusy, aiBusy, exportBusy, saveCurrent }) {
  const [settings, setSettings] = useState(readSettings);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const latestRef = useRef(null);

  latestRef.current = { available, activeProjectId, isDirty, projectBusy, aiBusy, exportBusy, saveCurrent };

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    if (!settings.enabled) return undefined;
    const timer = window.setInterval(async () => {
      const latest = latestRef.current;
      if (!shouldRunAutosave(latest)) return;
      setSaving(true);
      setError("");
      try {
        const saved = await latest.saveCurrent(false, "autosave");
        if (saved) setLastSavedAt(new Date());
      } catch (saveError) {
        setError(saveError?.message || "自动保存失败");
      } finally {
        setSaving(false);
      }
    }, settings.intervalMinutes * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [settings.enabled, settings.intervalMinutes]);

  let statusText = `自动保存已开启 · 每 ${settings.intervalMinutes} 分钟`;
  if (!settings.enabled) statusText = "自动保存已关闭";
  else if (!activeProjectId) statusText = "首次手动保存后启用";
  else if (lastSavedAt) statusText = `上次自动保存 ${lastSavedAt.toLocaleTimeString("zh-CN", { hour12: false })}`;
  if (saving) statusText = "正在自动保存...";
  if (error) statusText = `自动保存失败：${error}`;

  return {
    available,
    settings,
    intervals: AUTOSAVE_INTERVALS,
    statusText,
    saving,
    setEnabled: (enabled) => setSettings((current) => ({ ...current, enabled: Boolean(enabled) })),
    setIntervalMinutes: (intervalMinutes) => setSettings((current) => ({
      ...current,
      intervalMinutes: AUTOSAVE_INTERVALS.includes(Number(intervalMinutes)) ? Number(intervalMinutes) : DEFAULT_AUTOSAVE_SETTINGS.intervalMinutes,
    })),
  };
}
