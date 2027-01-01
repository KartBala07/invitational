import type { ToBackend, ToTab } from "./protocol";

export type Link = { send(message: ToBackend): void; listen(heard: (message: ToTab) => void): void };

/** One backend for every tab of this browser. Browsers without shared workers get one per tab. */
export function connect(): Link {
  if (typeof SharedWorker === "function") {
    const { port } = new SharedWorker(new URL("./backend.ts", import.meta.url), { type: "module", name: "invitational-demo" });
    return {
      send: (message) => port.postMessage(message),
      listen: (heard) => { port.addEventListener("message", (e: MessageEvent<ToTab>) => heard(e.data)); port.start(); },
    };
  }
  const worker = new Worker(new URL("./backend.ts", import.meta.url), { type: "module" });
  return {
    send: (message) => worker.postMessage(message),
    listen: (heard) => worker.addEventListener("message", (e: MessageEvent<ToTab>) => heard(e.data)),
  };
}
