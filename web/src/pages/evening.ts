// Evening review and Wins Wall entry (web/public/evening.html at /evening, web/public/wins.html at /wins).
import { start } from "../pwa";
import { mountEvening, mountWins } from "../evening";

start();

// Theme: dark by default. "?theme=light" or the saved choice switches to the light morning theme (same rule as the app shell).
const q = new URLSearchParams(location.search);
const themeParam = q.get("theme");
try {
  if (themeParam === "light" || themeParam === "dark") localStorage.setItem("theme", themeParam);
  document.documentElement.dataset.theme = localStorage.getItem("theme") ?? "dark";
} catch {
  document.documentElement.dataset.theme = themeParam === "light" ? "light" : "dark";
}

const root = document.getElementById("app")!;
if (document.body.dataset.view === "wins") mountWins(root);
else mountEvening(root, { mic: q.get("mic") === "1" });

// The service worker may ask to open /evening while this page is open: take it without a reload.
addEventListener("uncover:open", (e) => {
  const url = (e as CustomEvent<{ url: string }>).detail.url;
  if (url.startsWith("/evening") && document.body.dataset.view !== "wins") e.preventDefault();
});
