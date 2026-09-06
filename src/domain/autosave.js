export const AUTOSAVE_INTERVALS = [1, 3, 5, 10];
export const DEFAULT_AUTOSAVE_SETTINGS = Object.freeze({ enabled: true, intervalMinutes: 3 });

export function parseAutosaveSettings(raw) {
  if (!raw) return { ...DEFAULT_AUTOSAVE_SETTINGS };
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (typeof parsed?.enabled !== "boolean" || !AUTOSAVE_INTERVALS.includes(parsed.intervalMinutes)) {
      return { ...DEFAULT_AUTOSAVE_SETTINGS };
    }
    return { enabled: parsed.enabled, intervalMinutes: parsed.intervalMinutes };
  } catch {
    return { ...DEFAULT_AUTOSAVE_SETTINGS };
  }
}

export function shouldRunAutosave({ available, activeProjectId, isDirty, projectBusy, aiBusy, exportBusy }) {
  return Boolean(available && activeProjectId && isDirty && !projectBusy && !aiBusy && !exportBusy);
}
