export const THEME_STORAGE_KEY = "packaging-studio-theme";
export const DEFAULT_THEME_ID = "obsidian";

export const THEMES = [
  {
    id: "obsidian",
    name: "曜石暗黑",
    subtitle: "沉稳石墨摄影棚",
    mode: "dark",
    swatches: ["#16191e", "#2b3038", "#eceae2"],
    stageBackdrop: {
      top: "#1b1e24",
      mid: "#30343c",
      bottom: "#17191f",
      bloomInner: "rgba(146, 152, 162, 0.72)",
      bloomMid: "rgba(96, 102, 112, 0.44)",
      vignetteAlpha: 0.44,
      isLight: false,
    },
  },
  {
    id: "ocean",
    name: "深海蓝调",
    subtitle: "冷静科技深海军蓝",
    mode: "dark",
    swatches: ["#0d1526", "#1a2842", "#38bdf8"],
    stageBackdrop: {
      top: "#0e1729",
      mid: "#1e3252",
      bottom: "#0b1220",
      bloomInner: "rgba(96, 165, 250, 0.42)",
      bloomMid: "rgba(56, 130, 210, 0.24)",
      vignetteAlpha: 0.48,
      isLight: false,
    },
  },
  {
    id: "forest",
    name: "森绿工坊",
    subtitle: "静谧松林包装工坊",
    mode: "dark",
    swatches: ["#0f1a16", "#1c2f28", "#34d399"],
    stageBackdrop: {
      top: "#111e19",
      mid: "#213930",
      bottom: "#0d1713",
      bloomInner: "rgba(82, 186, 146, 0.36)",
      bloomMid: "rgba(48, 128, 98, 0.22)",
      vignetteAlpha: 0.46,
      isLight: false,
    },
  },
  {
    id: "ivory",
    name: "象牙极简",
    subtitle: "纯净明亮设计画室",
    mode: "light",
    swatches: ["#eef2f7", "#ffffff", "#2563eb"],
    stageBackdrop: {
      top: "#dde4ee",
      mid: "#cfd8e6",
      bottom: "#c2ccdc",
      bloomInner: "rgba(255, 255, 255, 0.75)",
      bloomMid: "rgba(241, 245, 251, 0.42)",
      vignetteAlpha: 0.16,
      isLight: true,
    },
  },
  {
    id: "kraft",
    name: "温润纸艺",
    subtitle: "暖调印厂原纸质感",
    mode: "light",
    swatches: ["#efe8dc", "#fcfaf5", "#c2590a"],
    stageBackdrop: {
      top: "#e2d9ca",
      mid: "#d5cab8",
      bottom: "#c8bba6",
      bloomInner: "rgba(255, 250, 240, 0.72)",
      bloomMid: "rgba(242, 234, 220, 0.40)",
      vignetteAlpha: 0.16,
      isLight: true,
    },
  },
  {
    id: "blush",
    name: "樱雾柔光",
    subtitle: "轻盈薰衣草雾感",
    mode: "light",
    swatches: ["#eef0fa", "#ffffff", "#6366f1"],
    stageBackdrop: {
      top: "#dfe3f5",
      mid: "#d0d6ee",
      bottom: "#c2c9e6",
      bloomInner: "rgba(255, 255, 255, 0.74)",
      bloomMid: "rgba(236, 239, 252, 0.42)",
      vignetteAlpha: 0.16,
      isLight: true,
    },
  },
];

export function getThemeById(id) {
  return THEMES.find((theme) => theme.id === id) || THEMES[0];
}

export function readSavedThemeId() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return THEMES.some((theme) => theme.id === saved) ? saved : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function applyThemeToDocument(themeId) {
  const theme = getThemeById(themeId);
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.theme = theme.id;
    document.documentElement.dataset.themeMode = theme.mode;
    document.documentElement.style.colorScheme = theme.mode;
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme.id);
  } catch {
    // Storage might be disabled in restricted environments.
  }
  return theme;
}
