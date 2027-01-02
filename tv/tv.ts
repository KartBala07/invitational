/** Connects the TV page to the browser. */
import { startApp, type Env } from "./app";
import { siteAddress } from "./logic";
import { createRenderer } from "./render";

type WakeLock = { request(type: "screen"): Promise<unknown> };

/** Storage that is missing, full or blocked must never stop the board. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const env: Env = {
  now: () => performance.now(),
  later: (work, ms) => window.setTimeout(work, ms),
  cancel: (timer) => window.clearTimeout(timer),
  random: Math.random,
  send({ method, path, token, body }, done) {
    const xhr = new XMLHttpRequest();
    xhr.onload = () => done(xhr.status, xhr.responseText);
    xhr.onerror = xhr.onabort = () => done(0, "");
    try {
      xhr.open(method, path, true);
      if (token) xhr.setRequestHeader("X-TV-Token", token);
      if (body) xhr.setRequestHeader("Content-Type", "application/json");
      xhr.send(body);
    } catch {
      done(0, "");
    }
    return () => xhr.abort();
  },
  load(key) {
    try {
      const store = storage();
      return store && store.getItem(key);
    } catch {
      return null;
    }
  },
  save(key, value) {
    try {
      const store = storage();
      if (!store) return;
      if (value === null) store.removeItem(key);
      else store.setItem(key, value);
    } catch { /* works without storage */ }
  },
  page: location.pathname,
  files: [].slice.call(document.querySelectorAll("script[src], link[rel=stylesheet]"))
    .map((el: Element) => el.getAttribute("src") || el.getAttribute("href") || ""),
  go: (path) => location.replace(path),
  show: createRenderer(document, siteAddress(location.host, location.pathname)),
};

/** Ask the TV not to go to sleep. Browsers drop this whenever the page is hidden. */
function stayAwake() {
  const lock = (navigator as unknown as { wakeLock?: WakeLock }).wakeLock;
  if (!lock || document.hidden) return;
  try {
    lock.request("screen").then(() => undefined, () => undefined);
  } catch { /* not allowed here */ }
}

const app = startApp(env);
stayAwake();
document.addEventListener("visibilitychange", () => {
  stayAwake();
  if (!document.hidden) app.kick();
});
window.addEventListener("online", () => app.kick());
