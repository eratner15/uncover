// Standalone breathe page (web/public/breathe.html, served at /breathe): /breathe?p=coherent&trigger=manual&start=1&back=/
// Lets any screen (or a web push link) open a protocol by URL. In-app screens can import
// openProtocol from ../calm instead.
import { openProtocol } from "../calm";
import { isTrigger } from "../../../src/shared/breath";

const q = new URLSearchParams(location.search);
const name = q.get("p") ?? "coherent";
const trigger = q.get("trigger");
const back = q.get("back");
// Only same-origin paths, so the page cannot be used to bounce to another site.
const backPath = back && back.startsWith("/") && !back.startsWith("//") ? back : "/";

const theme = q.get("theme");
if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;

openProtocol(name, {
  trigger: isTrigger(trigger) ? trigger : "manual",
  autoStart: q.get("start") === "1",
})
  .catch(() => openProtocol("coherent"))
  .then(() => {
    location.assign(backPath);
  });
