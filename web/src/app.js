import { detectLanguage, t } from "./i18n.js";
import { outputName } from "./names.js";
import { zipStore } from "./zip.js";

const state = {
  language: detectLanguage(),
  level: "balanced",
  running: false,
  cancelling: false,
  drop: false,
  files: [],
  results: [],
  cancelledCount: 0,
  worker: null,
  usedNames: new Set(),
  installEvent: null,
};

const els = {
  html: document.documentElement,
  language: document.querySelector("#language"),
  welcome: document.querySelector("#welcome"),
  batch: document.querySelector("#batch"),
  title: document.querySelector("#title"),
  subtitle: document.querySelector("#subtitle"),
  choose: document.querySelector("#choose"),
  more: document.querySelector("#more"),
  input: document.querySelector("#file-input"),
  detail: document.querySelector("#level-detail"),
  batchTitle: document.querySelector("#batch-title"),
  summary: document.querySelector("#summary"),
  progress: document.querySelector("#progress"),
  progressWrap: document.querySelector("#progress-wrap"),
  current: document.querySelector("#current-file"),
  results: document.querySelector("#results"),
  cancel: document.querySelector("#cancel"),
  downloadAll: document.querySelector("#download-all"),
  live: document.querySelector("#live"),
  install: document.querySelector("#install"),
  installDialog: document.querySelector("#install-dialog"),
  about: document.querySelector("#about"),
  aboutDialog: document.querySelector("#about-dialog"),
};

function applyLanguage() {
  els.html.lang = state.language;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = t(state.language, node.dataset.i18n);
  });
  els.language.textContent = t(state.language, "action.language");
  els.input.setAttribute("aria-label", t(state.language, "file.input"));
  syncInstallGuide();
  render();
}

function render() {
  const batch = state.running || state.results.length > 0 || state.cancelledCount > 0;
  els.welcome.hidden = batch;
  els.batch.hidden = !batch;
  els.title.textContent = t(state.language, state.drop ? "home.dropNow" : "home.title");
  els.detail.textContent = t(state.language, `level.detail.${state.level}`);
  document.querySelectorAll("[data-level]").forEach((button) => {
    const selected = button.dataset.level === state.level;
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    button.disabled = state.running;
  });
  if (!batch) return;
  els.batchTitle.textContent = t(state.language, state.running ? "batch.processing" : "batch.done");
  if (state.running) {
    els.summary.textContent = t(state.language, "batch.progress", { done: state.results.length, total: state.files.length });
  } else if (state.cancelledCount > 0) {
    els.summary.textContent = t(state.language, "batch.cancelled", { count: state.cancelledCount });
  } else {
    els.summary.textContent = t(state.language, "batch.review");
  }
  els.progressWrap.hidden = !state.running;
  els.progress.max = Math.max(state.files.length, 1);
  els.progress.value = state.results.length;
  els.progress.setAttribute("aria-label", els.summary.textContent);
  const current = state.files[state.results.length];
  els.current.textContent = state.running && current ? current.name : "";
  els.cancel.hidden = !state.running;
  els.cancel.disabled = state.cancelling;
  els.cancel.textContent = t(state.language, state.cancelling ? "action.cancelling" : "action.cancel");
  els.more.hidden = state.running;
  els.downloadAll.hidden = state.running || savedResults().length < 2;
  els.results.replaceChildren(...state.results.map(resultRow));
}

function resultRow(result) {
  const row = document.createElement("article");
  row.className = "result";
  const text = document.createElement("div");
  const name = document.createElement("h3");
  name.textContent = result.name;
  const detail = document.createElement("p");
  detail.textContent = detailFor(result);
  text.append(name, detail);
  row.append(text);
  if (result.outcome.status === "saved") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = t(state.language, "action.download");
    button.addEventListener("click", () => downloadBytes(result.outcome.bytes, result.outcome.name));
    row.append(button);
  }
  return row;
}

function detailFor(result) {
  const outcome = result.outcome;
  if (outcome.status === "saved") {
    return t(state.language, "result.saved", {
      before: formatBytes(outcome.originalBytes),
      after: formatBytes(outcome.compressedBytes),
      saved: formatPercent(outcome.savingsPercent),
    });
  }
  if (outcome.status === "noReduction") {
    return t(state.language, "result.unchanged", { size: formatBytes(outcome.originalBytes) });
  }
  const key = {
    unreadable: "error.read",
    invalidPDF: "error.invalid",
    encryptedPDF: "error.encrypted",
    cannotSave: "error.save",
    cannotPreservePages: "error.preserve",
    tooLarge: "error.tooLarge",
  }[outcome.code] || "error.save";
  return t(state.language, key, { limit: formatBytes(fileLimit()) });
}

function savedResults() {
  return state.results.filter((result) => result.outcome.status === "saved");
}

async function start(fileList) {
  if (state.running) return;
  const files = [...fileList].filter((file) => file && file.size >= 0);
  if (!files.length) return;
  state.running = true;
  state.cancelling = false;
  state.files = files.map((file, index) => ({ id: `${index}-${file.name}`, name: file.name, file }));
  state.results = [];
  state.cancelledCount = 0;
  state.usedNames = new Set();
  render();
  announce(els.summary.textContent);
  state.worker = new Worker("./compress-worker.js", { type: "module" });
  for (const item of state.files) {
    if (state.cancelling) break;
    if (item.file.size > fileLimit()) {
      state.results.push({ name: item.name, outcome: { status: "error", code: "tooLarge" } });
      render();
      continue;
    }
    let bytes;
    try {
      bytes = new Uint8Array(await item.file.arrayBuffer());
    } catch {
      state.results.push({ name: item.name, outcome: { status: "error", code: "unreadable" } });
      render();
      continue;
    }
    if (state.cancelling) break;
    const outcome = await compressOne(item.id, bytes);
    if (!outcome || state.cancelling) break;
    if (outcome.status === "saved") outcome.name = outputName(item.name, state.usedNames);
    state.results.push({ name: item.name, outcome });
    render();
  }
  if (state.cancelling) state.cancelledCount = state.files.length - state.results.length;
  finishWorker();
  state.running = false;
  state.cancelling = false;
  render();
  announce(els.summary.textContent);
}

let settleCurrent = null;

function compressOne(id, bytes) {
  return new Promise((resolve) => {
    const worker = state.worker;
    settleCurrent = resolve;
    const onMessage = (event) => {
      if (event.data?.type !== "result" || event.data?.id !== id) return;
      worker.removeEventListener("message", onMessage);
      settleCurrent = null;
      resolve(event.data.outcome);
    };
    worker.addEventListener("message", onMessage);
    worker.postMessage({ type: "compress", id, bytes, level: state.level }, [bytes.buffer]);
  });
}

function cancel() {
  if (!state.running || state.cancelling) return;
  state.cancelling = true;
  finishWorker();
  render();
}

function finishWorker() {
  state.worker?.terminate();
  state.worker = null;
  settleCurrent?.(null);
  settleCurrent = null;
}

function downloadBytes(bytes, name) {
  const blob = new Blob([bytes], { type: name.endsWith(".zip") ? "application/zip" : "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadAll() {
  const files = savedResults().map((result) => ({ name: result.outcome.name, bytes: result.outcome.bytes }));
  if (!files.length) return;
  downloadBytes(zipStore(files), "pluma-lote.zip");
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPercent(value) {
  return new Intl.NumberFormat(state.language, { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
}

function announce(message) {
  els.live.textContent = message;
}

function fileLimit() {
  return isMobileDevice() ? 160 * 1024 * 1024 : 320 * 1024 * 1024;
}

function isMobileDevice() {
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  if (navigator.userAgentData?.mobile) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function installPathKey() {
  const ua = navigator.userAgent;
  const iPad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPad) return "install.ios";
  if (/Android/.test(ua)) return "install.android";
  if (/Firefox\//.test(ua)) return "install.firefox";
  if (/Macintosh|Mac OS X/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox/.test(ua)) return "install.safari";
  return "install.desktop";
}

function syncInstallGuide() {
  const key = installPathKey();
  const path = document.querySelector("#install-path");
  path.dataset.i18n = key;
  path.textContent = t(state.language, key);
  document.querySelector("#install-visual").hidden = key !== "install.desktop";
  document.querySelector("#install-ready").hidden = !state.installEvent;
  document.querySelector("#install-confirm").hidden = !state.installEvent;
  els.install.hidden = isStandalone();
}

async function promptInstall() {
  if (!state.installEvent) return false;
  const promptEvent = state.installEvent;
  state.installEvent = null;
  syncInstallGuide();
  promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  return choice?.outcome === "accepted";
}

function showInstallGuide() {
  syncInstallGuide();
  els.installDialog.showModal();
}

function bindDrop() {
  const stop = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("dragenter", (event) => {
    stop(event);
    if (!state.running) {
      state.drop = true;
      document.body.classList.add("dropping");
      render();
    }
  });
  window.addEventListener("dragover", stop);
  window.addEventListener("dragleave", (event) => {
    if (event.target === document.documentElement || event.relatedTarget === null) {
      state.drop = false;
      document.body.classList.remove("dropping");
      render();
    }
  });
  window.addEventListener("drop", (event) => {
    stop(event);
    state.drop = false;
    document.body.classList.remove("dropping");
    const files = [...event.dataTransfer.files].filter((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
    start(files);
  });
}

document.querySelectorAll("[data-level]").forEach((button) => {
  button.addEventListener("click", () => {
    if (state.running) return;
    state.level = button.dataset.level;
    render();
  });
});

els.language.addEventListener("click", () => {
  state.language = state.language === "es" ? "en" : "es";
  localStorage.setItem("pluma-lang", state.language);
  applyLanguage();
});
els.choose.addEventListener("click", () => els.input.click());
els.more.addEventListener("click", () => els.input.click());
els.input.addEventListener("change", () => {
  start(els.input.files);
  els.input.value = "";
});
els.cancel.addEventListener("click", cancel);
els.downloadAll.addEventListener("click", downloadAll);
els.about.addEventListener("click", () => els.aboutDialog.showModal());
els.install.addEventListener("click", async () => {
  if (await promptInstall()) return;
  showInstallGuide();
});
document.querySelector("#install-confirm").addEventListener("click", async () => {
  const accepted = await promptInstall();
  if (accepted) els.installDialog.close();
  else syncInstallGuide();
});
document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.installEvent = event;
  syncInstallGuide();
});
window.addEventListener("appinstalled", () => {
  state.installEvent = null;
  els.install.hidden = true;
  if (els.installDialog.open) els.installDialog.close();
});

bindDrop();
applyLanguage();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
