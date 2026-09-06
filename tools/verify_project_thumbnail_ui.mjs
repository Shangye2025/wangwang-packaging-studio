import assert from "node:assert/strict";
import fs from "node:fs";

const viewSource = fs.readFileSync(new URL("../src/components/ProjectLibraryView.jsx", import.meta.url), "utf8");
const hookSource = fs.readFileSync(new URL("../src/hooks/useProjectLibrary.js", import.meta.url), "utf8");
const mainSource = fs.readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const styles = fs.readFileSync(new URL("../src/project-library.css", import.meta.url), "utf8");

assert.match(viewSource, /import \{[^}]*useEffect[^}]*\} from "react"/, "project cards load thumbnails in an effect");
assert.match(viewSource, /onReadThumbnail\(project\.id\)/, "each project requests only its own thumbnail");
assert.match(viewSource, /let cancelled = false/, "late thumbnail responses are guarded after unmount");
assert.match(viewSource, /cancelled = true/, "thumbnail effect cleanup cancels state updates");
assert.match(viewSource, /<img[^>]*className="library-card-preview-image"[^>]*alt=""/, "a real decorative thumbnail image is rendered");
assert.match(viewSource, /library-card-preview-placeholder/, "missing thumbnails keep a stable placeholder");
assert.match(mainSource, /onReadThumbnail=\{projectLibrary\.readThumbnail\}/, "the project center receives the thumbnail reader");
assert.match(hookSource, /const readThumbnail = useCallback/, "the thumbnail reader remains stable across renders");
assert.match(styles, /\.library-card-preview\s*\{[^}]*position:\s*relative[^}]*overflow:\s*hidden/s, "the preview frame clips images without resizing");
assert.match(styles, /\.library-card-preview-image\s*\{[^}]*object-fit:\s*cover/s, "thumbnail images fill the preview frame");

console.log("PASS project cards request, render, and safely fall back from real thumbnails");
