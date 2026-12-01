// Native WebKit test page: bundle the real renderer and styles with synthetic IPC.
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {build} from "vite";
import {fixture} from "./ui-harness.mjs";

const bridge = `
const config = ${JSON.stringify(fixture())};
const status = {state: "idle", error: null};
const snapshot = {revision: 0, dictation_state: "idle", delivery_busy: false, partial_text: "", held: null,
  enhancement: {phase: "none", dictation_id: null, suggestion_id: null, original_text: null,
    proposed_text: null, acceptance_mode: "unavailable", message: null, expires_at: null}};
const listeners = new Map(), requests = [];
window.testOverlay = {config, snapshot, requests, emit(name, data) {
  for (const callback of listeners.get(name) ?? []) callback(data);
}};
export async function on(name, callback) {
  const handlers = listeners.get(name) ?? new Set();
  handlers.add(callback); listeners.set(name, handlers);
  return () => handlers.delete(callback);
}
export async function call(name, args) {
  if (name === "get_config") return config;
  if (name === "get_status") return status;
  if (name === "get_overlay_snapshot") return snapshot;
  if (name === "qa_overlay_drag_probe") return false;
  if (name === "set_overlay_size") {
    requests.push(args);
    window.webkit.messageHandlers.resize.postMessage(JSON.stringify(args));
    return;
  }
  throw new Error("Unexpected IPC: " + name);
}
export async function startOverlayDrag() {}
`;

const suite = `
import {mountOverlay} from ${JSON.stringify(resolve("src/overlay/overlay.ts"))};
const root = document.querySelector("#app"), results = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const clear = color => color === "transparent" || /rgba\\([^)]*,\\s*0\\)$/.test(color);
let revision = 0;
async function inspect(name, buttons = false, scrollSelector) {
  await pause(120);
  for (const selector of [".pill", ".suggestion-text", ".held-text"]) {
    const element = root.querySelector(selector), style = getComputedStyle(element);
    assert(clear(style.backgroundColor), name + ": painted background on " + selector);
    assert(style.backgroundImage === "none" && style.boxShadow === "none", name + ": painted surface on " + selector);
    assert([style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].every(n => parseFloat(n) === 0), name + ": panel border");
    assert(!style.backdropFilter || style.backdropFilter === "none", name + ": backdrop filter");
    assert(!style.webkitBackdropFilter || style.webkitBackdropFilter === "none", name + ": WebKit backdrop filter");
  }
  if (scrollSelector) {
    const element = root.querySelector(scrollSelector), style = getComputedStyle(element);
    assert(element.scrollHeight > element.clientHeight, name + ": transcript did not overflow");
    element.scrollTop = element.scrollHeight;
    assert(element.scrollTop > 0, name + ": transcript cannot scroll");
    if (CSS.supports("scrollbar-color", "red transparent")) {
      assert(clear(style.scrollbarColor), name + ": opaque scrollbar track");
    }
    assert(clear(getComputedStyle(element, "::-webkit-scrollbar-track").backgroundColor), name + ": opaque WebKit scrollbar track");
  }
  if (buttons) {
    const visible = [...root.querySelectorAll("button")].filter(b => b.getBoundingClientRect().width > 0);
    assert(visible.length > 0, name + ": no visible action button");
    for (const button of visible) {
      const style = getComputedStyle(button);
      assert(!clear(style.backgroundColor) && parseFloat(style.borderTopWidth) > 0, name + ": button chrome missing");
    }
  }
  let size;
  for (let i = 0; i < 100; i++) {
    size = window.testOverlay.requests.at(-1);
    if (size && Math.abs(innerWidth - Math.max(40, size.width)) <= 1 && Math.abs(innerHeight - Math.max(40, size.height)) <= 1) break;
    await pause(20);
  }
  assert(size && Math.abs(innerWidth - Math.max(40, size.width)) <= 1 && Math.abs(innerHeight - Math.max(40, size.height)) <= 1, name + ": native viewport did not converge");
  const box = root.querySelector(".pill").getBoundingClientRect();
  assert(box.width <= innerWidth + 1 && box.height <= innerHeight + 1, name + ": content clipped");
  results.push({name, width: innerWidth, height: innerHeight});
}
(async () => {
  await mountOverlay(root);
  const {config, snapshot, emit} = window.testOverlay;
  const update = extra => emit("overlay-update", {...snapshot, ...extra, revision: ++revision});
  const longText = "A long synthetic transcript that should scroll without an opaque track. ".repeat(40);
  for (const theme of ["light", "dark"]) for (const scale of [0.9, 1, 1.5]) {
    config.general.theme = theme; config.overlay.scale = scale;
    emit("config", structuredClone(config)); update({dictation_state: "idle"}); await pause(1600);
    const prefix = theme + "/" + scale + "/";
    await inspect(prefix + "icon"); assert(innerWidth < 100 && innerHeight < 100, prefix + "oversized idle window");
    update({dictation_state: "listening", partial_text: "A synthetic two-line transcription preview that wraps onto another line for layout verification."});
    await inspect(prefix + "listening");
    update({dictation_state: "transcribing"}); await inspect(prefix + "transcribing");
    update({dictation_state: "done"}); await inspect(prefix + "done");
    update({dictation_state: "error"}); await inspect(prefix + "error");
    const rewrite = {...snapshot.enhancement, phase: "ready", dictation_id: "test", suggestion_id: "suggestion", original_text: "Synthetic text", proposed_text: "Synthetic rewritten text", acceptance_mode: "clipboard"};
    update({dictation_state: "idle", enhancement: rewrite});
    await inspect(prefix + "rewrite", true);
    update({dictation_state: "idle", enhancement: {...rewrite, proposed_text: longText}});
    await inspect(prefix + "rewrite-overflow", true, ".suggestion-text");
    const held = {kind: "held", id: "held", text: "Synthetic held transcript", origin_app: "Test editor", message: null, expires_at: null};
    update({dictation_state: "idle", held});
    await inspect(prefix + "held", true);
    update({dictation_state: "idle", held: {...held, text: longText}});
    await inspect(prefix + "held-overflow", true, ".held-text");
    update({dictation_state: "idle"}); await pause(1600); await inspect(prefix + "idle-again");
  }
  window.webkit.messageHandlers.result.postMessage(JSON.stringify({devicePixelRatio, passed: results}));
})().catch(error => window.webkit.messageHandlers.result.postMessage(JSON.stringify({error: String(error), passed: results})));
`;
const entry = "virtual:murmur-overlay-surface";
const output = await build({
  configFile: false, logLevel: "error",
  build: {write: false, minify: false, rollupOptions: {input: entry, output: {format: "iife", inlineDynamicImports: true}}},
  plugins: [{name: "synthetic-ipc",
    resolveId(id) { if (id === entry) return entry; },
    load(id) {
      if (id === entry) return suite;
      if (/[\\/]src[\\/]bridge\.ts$/.test(id)) return bridge;
    },
  }],
});
const styles = await Promise.all(["tokens", "settings", "overlay"].map(name => readFile(`src/styles/${name}.css`, "utf8")));
const script = output.output.find(file => file.type === "chunk").code;
process.stdout.write(`<!doctype html><meta charset="utf-8"><style>${styles.join("\n")}</style><body data-window="overlay"><div id="app"></div><script>${script}</script>`);
