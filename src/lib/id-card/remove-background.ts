/**
 * Background removal for ID card photos, entirely in the browser (the photo never leaves it): MODNet portrait matting
 * (Apache-2.0, public/models/modnet-fp16.onnx) run by ONNX Runtime Web (MIT, WebAssembly, copied into public/vendor/ort
 * by scripts/vendor-ort.mjs on npm install). The first use downloads about 28 MB; the browser caches it after that.
 */
import type * as Ort from "onnxruntime-web";

const ORT_PATH = "/vendor/ort/ort.wasm.bundle.min.mjs";
const WASM_URL = "/vendor/ort/ort-wasm-simd-threaded.wasm";
const MODEL_URL = "/models/modnet-fp16.onnx";
/** MODNet works on the photo with its shorter side at 512 px, both sides a multiple of 32. */
const MODEL_SIDE = 512;
/** Largest cut-out produced (the card uses at most 700 px of it). */
const MAX_SIDE = 2000;

interface Runtime {
  ort: typeof Ort;
  session: Ort.InferenceSession;
}
let runtime: Promise<Runtime> | undefined;

async function download(url: string, onBytes: (received: number) => void): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error("Could not load the background remover. Check the connection and try again.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onBytes(received);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Loads the runtime and the model once per page; `onProgress` gets the megabytes downloaded so far. */
function loadRuntime(onProgress: (megabytes: number) => void): Promise<Runtime> {
  runtime ??= (async () => {
    // Sizes aren't known up front: the files are usually served compressed, without a Content-Length.
    const got = [0, 0];
    const progress = (i: number) => (received: number) => {
      got[i] = received;
      onProgress((got[0] + got[1]) / 1e6);
    };
    const [ort, wasm, model] = await Promise.all([
      // Served from public/, outside the app bundle: the runtime is large and only this form needs it. The URL is
      // built at run time so no bundler (Turbopack, or OpenNext's esbuild pass over the server chunks) resolves it.
      import(/* webpackIgnore: true */ new URL(ORT_PATH, location.href).href) as Promise<typeof Ort>,
      download(WASM_URL, progress(0)),
      download(MODEL_URL, progress(1)),
    ]);
    ort.env.wasm.wasmBinary = wasm;
    ort.env.wasm.numThreads = 1; // threads need a cross-origin isolated page
    const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
    return { ort, session };
  })();
  runtime.catch(() => {
    runtime = undefined; // let the next photo try again
  });
  return runtime;
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  const ctx = el.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser can't process images.");
  ctx.imageSmoothingQuality = "high";
  return [el, ctx];
}

/**
 * The photo with its background made transparent (the person kept). `onStatus` reports the first-use download
 * ("download", with the megabytes received) and the cut-out itself ("remove").
 */
export async function removeBackground(image: ImageBitmap, onStatus: (stage: "download" | "remove", megabytes?: number) => void): Promise<HTMLCanvasElement> {
  onStatus("download");
  const { ort, session } = await loadRuntime((megabytes) => onStatus("download", megabytes));
  onStatus("remove");
  // Let the status paint: the model runs on this thread for a second or two.
  await new Promise((resolve) => setTimeout(resolve, 30));

  const scale = MODEL_SIDE / Math.min(image.width, image.height);
  const step = (v: number) => Math.max(32, Math.round((v * scale) / 32) * 32);
  const [w, h] = [step(image.width), step(image.height)];
  const [, small] = canvas(w, h);
  small.drawImage(image, 0, 0, w, h);
  const px = small.getImageData(0, 0, w, h).data;
  const input = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) input[c * w * h + i] = px[i * 4 + c] / 127.5 - 1;
  }
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, h, w]) });
  const matte = result[session.outputNames[0]].data as Float32Array;

  const [maskCanvas, mask] = canvas(w, h);
  const alpha = mask.createImageData(w, h);
  for (let i = 0; i < w * h; i++) alpha.data[i * 4 + 3] = matte[i] * 255;
  mask.putImageData(alpha, 0, 0);

  const fit = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const [out, ctx] = canvas(Math.round(image.width * fit), Math.round(image.height * fit));
  ctx.drawImage(image, 0, 0, out.width, out.height);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(maskCanvas, 0, 0, out.width, out.height);
  return out;
}
