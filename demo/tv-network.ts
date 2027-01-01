/** Loaded before the TV's own script: sends its /api requests to the backend in this browser. */
import { connect } from "./connect";

const link = connect();
const Real = window.XMLHttpRequest;
const waiting = new Map<number, (status: number, text: string) => void>();
let next = 1;
link.listen((message) => {
  if (message.type === "reload") return window.location.reload();
  if (message.type !== "http") return;
  waiting.get(message.id)?.(message.status, message.text);
  waiting.delete(message.id);
});

window.XMLHttpRequest = class extends Real {
  private to: { method: string; path: string; headers: Record<string, string> } | null = null;
  private answer: { status: number; text: string } | null = null;
  override open(method: string, url: string | URL) {
    if (String(url).startsWith("/api/")) this.to = { method, path: String(url), headers: {} };
    else super.open(method, url, true);
  }
  override setRequestHeader(name: string, value: string) {
    if (this.to) this.to.headers[name] = value; else super.setRequestHeader(name, value);
  }
  override get readyState() { return this.to ? (this.answer ? 4 : 1) : super.readyState; }
  override get status() { return this.to ? (this.answer?.status ?? 0) : super.status; }
  override get responseText() { return this.to ? (this.answer?.text ?? "") : super.responseText; }
  override abort() { if (this.to) this.to.path = ""; else super.abort(); }
  override send(body?: Document | XMLHttpRequestBodyInit | null) {
    if (!this.to) return super.send(body);
    const id = next++;
    waiting.set(id, (status, text) => {
      if (!this.to?.path) return;
      this.answer = { status, text };
      this.dispatchEvent(new Event("readystatechange"));
      this.dispatchEvent(new ProgressEvent("load"));
      this.dispatchEvent(new ProgressEvent("loadend"));
    });
    link.send({ type: "http", id, ...this.to, body: typeof body === "string" ? body : null });
  }
};
