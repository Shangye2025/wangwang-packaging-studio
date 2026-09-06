import assert from "node:assert/strict";
import fs from "node:fs";

const projectView = fs.readFileSync(new URL("../src/components/ProjectLibraryView.jsx", import.meta.url), "utf8");
const dialogPath = new URL("../src/components/TextInputDialog.jsx", import.meta.url);
const styles = fs.readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

assert.doesNotMatch(projectView, /window\.prompt/, "native prompt inputs must not be used");
assert.equal(fs.existsSync(dialogPath), true, "the app must provide a styled text input dialog");

const dialog = fs.readFileSync(dialogPath, "utf8");
assert.match(dialog, /role="dialog"/);
assert.match(dialog, /aria-modal="true"/);
assert.match(dialog, /<form[^>]*onSubmit=/, "Enter submits through a real form");
assert.match(dialog, /event\.key === "Escape"/, "Escape closes the dialog");
assert.match(dialog, /inputRef\.current\?\.select\(\)/, "the initial value is selected for replacement");

assert.match(styles, /input:not\(\[type="file"\]\):not\(\[type="range"\]\):not\(\[type="checkbox"\]\)/, "text-like inputs share a readable base style");
assert.match(styles, /caret-color:\s*#f4f2ed/, "the caret remains visible on dark fields");
assert.match(styles, /::placeholder\s*\{[^}]*color:/s, "placeholder text has an explicit color");
assert.match(styles, /:-webkit-autofill/, "browser autofill receives an explicit dark style");
assert.match(styles, /-webkit-text-fill-color:\s*#f4f2ed/, "autofilled text remains readable");
assert.match(styles, /\.text-input-dialog-panel/, "the replacement dialog has application styling");

console.log("PASS native prompts are replaced and text field states have explicit readable styling");
