const path = require("node:path");
const fs = require("node:fs/promises");
const { app, safeStorage } = require("electron");
const { createKeyProtection } = require("./key-protection.cjs");

const keyProtection = createKeyProtection(safeStorage);
const providerKeys = ["deepseek", "seedream", "agentPlan", "customText", "customImage"];

const defaultSettings = {
  textProvider: "agent-plan",
  imageProvider: "volcengine-seedream",
  deepseek: {
    apiKey: "",
    baseUrl: "https://api.deepseek.com",
    model: "deepseek-chat",
  },
  seedream: {
    apiKey: "",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3/images/generations",
    model: "doubao-seedream-5-0-260128",
    size: "2K",
  },
  agentPlan: {
    apiKey: "",
    baseUrl: "https://ark.cn-beijing.volces.com/api/plan/v3",
    model: "doubao-seed-2.0-code",
  },
  customText: {
    apiKey: "",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  customImage: {
    apiKey: "",
    endpoint: "https://api.openai.com/v1/images/generations",
    model: "gpt-image-1",
    size: "1024x1024",
  },
};

function normalizeSeedreamModel(settings) {
  if (!settings?.seedream) return settings;
  if (!settings.seedream.model || ["doubao-seedream-3-0-t2i-250415", "doubao-seedream-4-0-250828"].includes(settings.seedream.model)) {
    settings.seedream.model = defaultSettings.seedream.model;
    settings.seedream.size = defaultSettings.seedream.size;
  }
  return settings;
}

function normalizeAgentPlanModel(settings) {
  if (!settings?.agentPlan) return settings;
  if (!settings.agentPlan.model || settings.agentPlan.model === "ark-code-latest") {
    settings.agentPlan.model = defaultSettings.agentPlan.model;
  }
  return settings;
}

function maskKey(value = "") {
  if (!value) return "";
  if (value.length <= 8) return "****";
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

function getStorePath() {
  return path.join(app.getPath("userData"), "ai-settings.json");
}

function mergeSettings(stored = {}) {
  const settings = { ...defaultSettings, ...stored };
  providerKeys.forEach((provider) => {
    settings[provider] = { ...defaultSettings[provider], ...stored[provider] };
  });
  return normalizeAgentPlanModel(normalizeSeedreamModel(settings));
}

function mapSettingsKeys(settings, transform) {
  const mapped = { ...settings };
  providerKeys.forEach((provider) => {
    mapped[provider] = {
      ...settings[provider],
      apiKey: transform(settings[provider]?.apiKey || "", provider),
    };
  });
  return mapped;
}

function protectSettingsKeys(settings) {
  return mapSettingsKeys(settings, (value) => keyProtection.protect(value));
}

function unprotectSettingsKeys(settings) {
  return mapSettingsKeys(settings, (value) => {
    try {
      return keyProtection.unprotect(value);
    } catch {
      return "";
    }
  });
}

function maskSettingsKeys(settings) {
  return mapSettingsKeys(settings, (value) => maskKey(value));
}

function settingsNeedMigration(settings) {
  return providerKeys.some((provider) => keyProtection.needsMigration(settings[provider]?.apiKey));
}

async function writeProtectedSettings(settings) {
  await fs.mkdir(path.dirname(getStorePath()), { recursive: true });
  await fs.writeFile(getStorePath(), JSON.stringify(protectSettingsKeys(settings), null, 2), "utf8");
}

async function readAiSettings({ masked = true } = {}) {
  try {
    const raw = await fs.readFile(getStorePath(), "utf8");
    const stored = mergeSettings(JSON.parse(raw));
    const needsMigration = settingsNeedMigration(stored);
    const settings = unprotectSettingsKeys(stored);
    if (needsMigration && keyProtection.isAvailable()) {
      await writeProtectedSettings(settings).catch(() => {});
    }
    return masked ? maskSettingsKeys(settings) : settings;
  } catch {
    const settings = mergeSettings();
    return masked ? maskSettingsKeys(settings) : settings;
  }
}

async function saveAiSettings(nextSettings = {}) {
  const current = await readAiSettings({ masked: false });
  const merged = normalizeAgentPlanModel(normalizeSeedreamModel({
    ...current,
    ...nextSettings,
    deepseek: {
      ...current.deepseek,
      ...nextSettings.deepseek,
      apiKey: nextSettings.deepseek?.apiKey?.includes("...")
        ? current.deepseek.apiKey
        : nextSettings.deepseek?.apiKey ?? current.deepseek.apiKey,
    },
    seedream: {
      ...current.seedream,
      ...nextSettings.seedream,
      apiKey: nextSettings.seedream?.apiKey?.includes("...")
        ? current.seedream.apiKey
        : nextSettings.seedream?.apiKey ?? current.seedream.apiKey,
    },
    agentPlan: {
      ...current.agentPlan,
      ...nextSettings.agentPlan,
      apiKey: nextSettings.agentPlan?.apiKey?.includes("...")
        ? current.agentPlan.apiKey
        : nextSettings.agentPlan?.apiKey ?? current.agentPlan.apiKey,
    },
    customText: {
      ...current.customText,
      ...nextSettings.customText,
      apiKey: nextSettings.customText?.apiKey?.includes("...")
        ? current.customText.apiKey
        : nextSettings.customText?.apiKey ?? current.customText.apiKey,
    },
    customImage: {
      ...current.customImage,
      ...nextSettings.customImage,
      apiKey: nextSettings.customImage?.apiKey?.includes("...")
        ? current.customImage.apiKey
        : nextSettings.customImage?.apiKey ?? current.customImage.apiKey,
    },
  }));
  await writeProtectedSettings(merged);
  return readAiSettings({ masked: true });
}

async function clearAiSettings() {
  await fs.rm(getStorePath(), { force: true });
  return readAiSettings({ masked: true });
}

module.exports = {
  defaultSettings,
  readAiSettings,
  saveAiSettings,
  clearAiSettings,
};
