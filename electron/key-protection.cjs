const PREFIX = "safe-storage:v1:";

function createKeyProtection(safeStorage) {
  const isAvailable = () => Boolean(safeStorage?.isEncryptionAvailable?.());

  function protect(value = "") {
    if (!value || String(value).startsWith(PREFIX)) return String(value || "");
    if (!isAvailable()) throw new Error("系统安全存储不可用，API Key 未保存");
    const encrypted = safeStorage.encryptString(String(value));
    return `${PREFIX}${encrypted.toString("base64")}`;
  }

  function unprotect(value = "") {
    const serialized = String(value || "");
    if (!serialized.startsWith(PREFIX)) return serialized;
    if (!isAvailable()) throw new Error("系统安全存储不可用，无法读取 API Key");
    const payload = serialized.slice(PREFIX.length);
    return safeStorage.decryptString(Buffer.from(payload, "base64"));
  }

  function needsMigration(value = "") {
    const serialized = String(value || "");
    return Boolean(serialized) && !serialized.startsWith(PREFIX);
  }

  return { isAvailable, protect, unprotect, needsMigration };
}

module.exports = { createKeyProtection };
