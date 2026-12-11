// Care card for the crisis protocol (MASTER_PROMPT.md section 3, rule 3). Shared by every screen.
import { h } from "./dom";
import { CRISIS_MESSAGE } from "../../src/shared/crisis";

export type Care = { title: string; body: string; call: string; text: string };

export function careCard(c: Care = CRISIS_MESSAGE): HTMLElement {
  return h("div", { class: "note care fade", role: "alert", style: "display:flex;flex-direction:column;gap:10px" },
    h("p", { class: "serif", style: "font-size:20px;color:var(--ink)" }, c.title),
    h("p", {}, c.body),
    h("p", { class: "row", style: "gap:18px" }, h("a", { href: c.call }, "Call 988"), h("a", { href: c.text }, "Text 988")));
}
