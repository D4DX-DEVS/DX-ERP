// Copies the ONNX Runtime Web files the ID card background remover loads (src/lib/id-card/remove-background.ts) from
// node_modules into public/vendor/ort, which is git-ignored. Runs on npm install (postinstall), so the copy always
// matches the installed version.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules/onnxruntime-web/dist");
const to = join(root, "public/vendor/ort");
const files = ["ort.wasm.bundle.min.mjs", "ort-wasm-simd-threaded.wasm"];

if (!existsSync(from)) {
  console.warn("vendor-ort: onnxruntime-web is not installed; the ID card background remover won't work.");
} else {
  mkdirSync(to, { recursive: true });
  for (const file of files) copyFileSync(join(from, file), join(to, file));
}
