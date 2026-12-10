// Standalone breathe page (web/public/breathe.html, served at /breathe): /breathe?p=coherent&trigger=manual&start=1&back=/
// Also the v2 tools: /breathe?p=ground, ?p=settle (reset, winddown), ?p=cards, ?p=whys.
// Lets any screen (or a web push link) open a protocol by URL. In-app screens can import
// openProtocol from ../calm instead.
import { openProtocol, openToolByName } from "../calm";
import { isTrigger } from "../../../src/shared/breath";

const q = new URLSearchParams(location.search);
const name = q.get("p") ?? "coherent";
const trigger = q.get("trigger");
const back = q.get("back");
// Only same-origin paths, so the page cannot be used to bounce to another site.
const backPath = back && back.startsWith("/") && !back.startsWith("//") ? back : "/";

const theme = q.get("theme");
if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;

const opts = { trigger: isTrigger(trigger) ? trigger : "manual", autoStart: q.get("start") === "1" } as const;
// Calm layer v2: ?p=ground, ?p=reset|settle|winddown, ?p=cards, ?p=whys open those tools.
(openToolByName(name, opts) ?? openProtocol(name, opts))
  .catch(() => openProtocol("coherent"))
  .then(() => {
    location.assign(backPath);
  });
