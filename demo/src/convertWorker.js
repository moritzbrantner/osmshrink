import init, { convert_pbf } from "./wasm/pkg/osmshrink_wasm.js";

self.onmessage = async (event) => {
  if (event.data?.type !== "convert") {
    return;
  }

  const { buffer, spec } = event.data;
  try {
    await init({ module_or_path: new URL("./wasm/pkg/osmshrink_wasm_bg.wasm", import.meta.url) });
  } catch (error) {
    self.postMessage({ type: "load-error", error: errorText(error) });
    return;
  }

  try {
    self.postMessage({ type: "done", result: convert_pbf(new Uint8Array(buffer), spec) });
  } catch (error) {
    self.postMessage({ type: "error", error: errorText(error) });
  }
};

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}
