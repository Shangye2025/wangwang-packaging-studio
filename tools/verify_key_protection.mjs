import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const modulePath = new URL("../electron/key-protection.cjs", import.meta.url);
assert.equal(fs.existsSync(modulePath), true, "the OS-backed key protection module must exist");

const require = createRequire(import.meta.url);
const { createKeyProtection } = require(fileURLToPath(modulePath));

const fakeSafeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(`protected:${value}`, "utf8"),
  decryptString: (value) => value.toString("utf8").replace(/^protected:/, ""),
};
const protection = createKeyProtection(fakeSafeStorage);
const encrypted = protection.protect("sk-test-secret");

assert.match(encrypted, /^safe-storage:v1:/);
assert.equal(encrypted.includes("sk-test-secret"), false, "persisted values must not contain plaintext keys");
assert.equal(protection.unprotect(encrypted), "sk-test-secret");
assert.equal(protection.unprotect("legacy-plaintext-key"), "legacy-plaintext-key", "legacy plaintext remains readable for migration");
assert.equal(protection.needsMigration("legacy-plaintext-key"), true);
assert.equal(protection.needsMigration(encrypted), false);
assert.equal(protection.protect(""), "");

const unavailable = createKeyProtection({ isEncryptionAvailable: () => false });
assert.throws(() => unavailable.protect("secret"), /系统安全存储不可用/);

const secureStoreSource = fs.readFileSync(new URL("../electron/secure-store.cjs", import.meta.url), "utf8");
assert.match(secureStoreSource, /createKeyProtection\(safeStorage\)/, "secure-store must use Electron safeStorage");
assert.match(secureStoreSource, /protectSettingsKeys/, "settings must be protected before writing");
assert.match(secureStoreSource, /unprotectSettingsKeys/, "settings must be decrypted after reading");

console.log("PASS OS-backed API key encryption, legacy migration, and unavailable-storage rejection");
