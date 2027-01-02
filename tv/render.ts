/** Draws the page. Everything from the server goes in as text, never as HTML. */
import type { BoardMatch, BoardTeam } from "../convex/invLib/board";
import type { View } from "./app";
import { byPlace, clockText, delayText, matchTitle, pageAt, paginate, shiftAt } from "./logic";

export function createRenderer(doc: Document, host: string): (view: View) => void {
  const at = (id: string) => doc.getElementById(id)!;
  const setText = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
  const show = (el: HTMLElement, on: boolean) => {
    const display = on ? "" : "none";
    if (el.style.display !== display) el.style.display = display;
  };
  const add = (parent: Element, className: string, text = "") => {
    const el = doc.createElement("span");
    el.className = className;
    el.textContent = text;
    parent.appendChild(el);
    return el;
  };

  function teams(id: string, list: BoardTeam[]) {
    const places = byPlace(list);
    show(at(id + "-row"), list.length > 0);
    for (let i = 0; i < 3; i++) {
      const team = places[i];
      setText(at(id + i + "n"), team ? String(team.n) : "");
      setText(at(id + i + "t"), team ? team.name : "");
    }
  }

  let nextKey = "", nextSince = 0, starts = [0];
  /** As many of the next matches as fit. The rest take turns, a page at a time. */
  function nextLine(next: BoardMatch[], now: number) {
    const line = at("next-items");
    const numbers = (list: BoardTeam[]) => list.map((team) => team.n).join(" ");
    const key = JSON.stringify([line.clientWidth, next.map((m) => [m.label, numbers(m.red), numbers(m.blue)])]);
    if (key !== nextKey) {
      nextKey = key;
      nextSince = now;
      line.textContent = "";
      const widths = next.map((match) => {
        const item = add(line, "item");
        add(item, "item-match", matchTitle(match.label));
        if (match.red.length) { add(item, "red", "Red"); add(item, "nums", numbers(match.red)); }
        if (match.blue.length) { add(item, "blue", "Blue"); add(item, "nums", numbers(match.blue)); }
        return item.offsetWidth;
      });
      starts = paginate(widths, line.clientWidth);
    }
    const page = pageAt(now - nextSince, starts.length);
    const from = starts[page]!, to = page + 1 < starts.length ? starts[page + 1]! : next.length;
    for (let i = 0; i < line.children.length; i++) show(line.children[i] as HTMLElement, i >= from && i < to);
  }

  return (view) => {
    show(at("starting"), false);
    at("pairing").className = ""; // "off" until the first drawing
    show(at("pairing"), view.kind === "pairing");
    show(at("board"), view.kind === "board");
    if (view.kind === "pairing") {
      setText(at("code"), view.code || "");
      show(at("code-help"), view.code !== null);
      setText(at("host"), host);
      setText(at("pair-note"), view.offline ? "No connection. Trying again…" : view.code ? "" : "Getting a code…");
      return;
    }

    const b = view.board;
    const shift = shiftAt(view.now);
    at("board").style.left = shift.x + "px";
    at("board").style.top = shift.y + "px";

    const field = b.onField ? matchTitle(b.onField.label) : "No match";
    setText(at("field"), field);
    at("field").className = field.length > 14 ? "long" : "";
    setText(at("delay"), b.phase !== "finished" ? delayText(b.delayMin) : "");
    setText(at("clock"), view.serverNow === null ? "" : clockText(view.serverNow, b.utcOffsetMin));
    show(at("stale"), view.staleSince !== null);
    if (view.staleSince !== null) setText(at("stale"), "Not updating since " + clockText(view.staleSince, b.utcOffsetMin));

    const queuing = b.phase === "finished" ? null : b.queuing;
    show(at("queuing"), queuing !== null);
    show(at("message"), queuing === null);
    if (queuing) {
      const title = matchTitle(queuing.label);
      setText(at("match"), title);
      at("match").className = title.length > 24 ? "long" : title.length > 14 ? "medium" : "";
    } else {
      setText(at("event-name"), b.eventName);
      setText(at("message-text"), b.phase === "finished" ? "All matches are done. Thank you for coming."
        : b.phase === "waiting" ? "Queuing hasn't started yet."
          : b.next.length ? "The next match queues soon." : "No more matches to queue.");
    }
    const red = queuing ? queuing.red : [], blue = queuing ? queuing.blue : [];
    teams("red", red);
    teams("blue", blue);
    at("queuing").className = red.length && blue.length ? "" : "one";

    at("board").className = b.announcement ? "has-alert" : "";
    const alert = b.announcement || "";
    setText(at("alert-text"), alert.length > 260 ? alert.slice(0, 259) + "…" : alert);
    at("alert-text").className = alert.length > 120 ? "long" : alert.length > 50 ? "medium" : "";

    const next = b.phase === "finished" ? [] : b.next;
    at("next").style.visibility = next.length ? "" : "hidden";
    nextLine(next, view.now);
  };
}
