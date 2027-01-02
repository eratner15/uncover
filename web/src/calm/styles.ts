// Styles for the calm overlay. Injected once, scoped to .uc-calm, so the calm layer does not need
// edits to a shared stylesheet. Tokens follow the prototype (navy #0E1626, sand #EDE3D1, amber #E2B25A).
// Dark by default. Light "morning" theme when <html data-theme="light">.

export const CALM_CSS = `
.uc-calm{
  --c-bg:#0E1626;--c-text:#EDE3D1;--c-muted:#A9A08F;--c-line:#2A3756;--c-chip:#3A4868;
  --c-accent:#E2B25A;--c-on-accent:#1A1408;
  --c-orb:radial-gradient(circle at 40% 35%,#B9D3C0,#6E9A7B 60%,#3E5E49);
  position:fixed;inset:0;z-index:1000;box-sizing:border-box;
  display:flex;flex-direction:column;align-items:center;gap:20px;
  padding:calc(20px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom));
  background:var(--c-bg);color:var(--c-text);
  font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;
  animation:uc-calm-in .5s ease-out both;overflow-y:auto;
}
:root[data-theme="light"] .uc-calm,.uc-calm[data-theme="light"]{
  --c-bg:#F5EFE4;--c-text:#1E2638;--c-link:var(--c-text);--c-muted:#5D5A52;--c-line:#D8CCB6;--c-chip:#BDB09A;
  --c-accent:#E2B25A;--c-on-accent:#1A1408;
  --c-orb:radial-gradient(circle at 40% 35%,#CFE2D4,#7FA98B 60%,#4F7559);
}
.uc-calm *{box-sizing:border-box}
.uc-calm button{font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.uc-calm button:focus-visible{outline:2px solid var(--c-accent);outline-offset:2px}
@keyframes uc-calm-in{from{opacity:0}to{opacity:1}}
.uc-calm__top{width:100%;display:flex;justify-content:flex-start}
.uc-calm__close{height:44px;min-width:56px;padding:0 12px;margin-left:-12px;border:0;background:transparent;color:var(--c-muted);font-size:15px}
.uc-calm__chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
.uc-calm__chip{height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--c-chip);background:transparent;color:var(--c-text);font-size:14px}
.uc-calm__chip[aria-checked="true"]{background:var(--c-accent);border-color:var(--c-accent);color:var(--c-on-accent)}
.uc-calm__stage{flex:1;min-height:300px;display:flex;align-items:center;justify-content:center}
.uc-calm__ring{position:relative;width:min(72vw,280px);aspect-ratio:1;border-radius:50%;border:1px solid var(--c-line);display:flex;align-items:center;justify-content:center}
.uc-calm__orb{position:absolute;inset:10px;border-radius:50%;background:var(--c-orb);opacity:.85;transform:scale(.55);will-change:transform}
.uc-calm__ring[data-idle="true"] .uc-calm__orb{animation:uc-calm-idle 16s ease-in-out infinite}
@keyframes uc-calm-idle{0%{transform:scale(.55)}25%,50%{transform:scale(.62)}88%,100%{transform:scale(.55)}}
.uc-calm__label{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;color:#0E1626;text-shadow:0 1px 8px rgba(255,255,255,.25)}
.uc-calm__tap span{display:inline-flex;align-items:center}
.uc-calm__tap span,.uc-calm__label:has(.uc-calm__phase:not(:empty)){min-width:80px;min-height:80px;justify-content:center;border-radius:50%;background:rgba(255,255,255,.64)}
.uc-calm__phase{font-family:Fraunces,Georgia,serif;font-size:24px;line-height:1.1}
.uc-calm__count{font-size:15px;font-variant-numeric:tabular-nums;min-height:1.2em}
.uc-calm__cue{margin:0;min-height:3em;max-width:320px;text-align:center;font-size:16px;line-height:1.5}
.uc-calm__meta{margin:0;color:var(--c-muted);font-size:14px;font-variant-numeric:tabular-nums;min-height:1.3em}
.uc-calm__mood{width:100%;display:flex;flex-direction:column;gap:10px;align-items:center}
.uc-calm__mood[hidden]{display:none}
.uc-calm__ask{margin:0;font-size:15px;color:var(--c-muted)}
.uc-calm__moods{width:100%;display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.uc-calm__moodbtn{min-height:56px;padding:4px 2px;border-radius:14px;border:1px solid var(--c-chip);background:transparent;color:var(--c-text);font-size:12.5px;line-height:1.2}
.uc-calm__moodbtn[aria-pressed="true"]{border-color:var(--c-accent);background:rgba(226,178,90,.16)}
.uc-calm__actions{width:100%;display:flex;flex-direction:column;gap:8px}
.uc-calm__primary{width:100%;height:56px;border:0;border-radius:16px;background:var(--c-accent);color:var(--c-on-accent);font-size:17px;font-weight:600}
.uc-calm__secondary{width:100%;height:48px;border:0;border-radius:16px;background:transparent;color:var(--c-muted);font-size:15px}
.uc-calm__secondary[hidden],.uc-calm__primary[hidden],.uc-calm__chips[hidden]{display:none}
.uc-calm__sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.uc-calm__more{width:100%;display:flex;flex-direction:column;gap:8px;align-items:center}
.uc-calm__more[hidden]{display:none}
.uc-calm__morerow{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
.uc-calm--tool{gap:16px}
.uc-calm__body{width:100%;max-width:420px;flex:1;display:flex;flex-direction:column;align-items:center;gap:16px}
.uc-calm__h{margin:0;font-family:Fraunces,Georgia,serif;font-weight:400;font-size:26px;line-height:1.2;text-align:center;outline:none}
.uc-calm__note{margin:0;color:var(--c-muted);font-size:14px;text-align:center}
.uc-calm__dots{display:flex;gap:12px;justify-content:center;min-height:18px}
.uc-calm__dot{width:16px;height:16px;border-radius:50%;border:1px solid var(--c-chip)}
.uc-calm__dot.is-on{background:var(--c-accent);border-color:var(--c-accent)}
.uc-calm__tap{width:min(60vw,220px);aspect-ratio:1;border-radius:50%;border:1px solid var(--c-line);background:var(--c-orb);color:#0E1626;font-family:Fraunces,Georgia,serif;font-size:28px;margin:8px 0}
.uc-calm__tap:disabled{opacity:.6}
.uc-calm__toggle{height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--c-chip);background:transparent;color:var(--c-text);font-size:14px}
.uc-calm__toggle[aria-pressed="true"]{border-color:var(--c-accent)}
.uc-calm__progress{width:100%;max-width:320px;height:4px;border-radius:2px;background:var(--c-line);overflow:hidden}
.uc-calm__progress>span{display:block;height:100%;width:0;background:var(--c-accent)}
.uc-calm__list{width:100%;display:flex;flex-direction:column;gap:10px}
.uc-calm__card{width:100%;min-height:56px;padding:12px 16px;border-radius:16px;border:1px solid var(--c-chip);background:transparent;color:var(--c-text);text-align:left;font-size:16px;display:flex;flex-direction:column;gap:4px}
.uc-calm__cardname{font-weight:600}
.uc-calm__cardwhen{color:var(--c-muted);font-size:14px}
.uc-calm__level{width:100%;display:flex;flex-direction:column;gap:6px}
.uc-calm__levelname{font-size:15px}
.uc-calm__levels{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.uc-calm__levelbtn{min-height:48px;border-radius:12px;border:1px solid var(--c-chip);background:transparent;color:var(--c-text);font-size:16px}
.uc-calm__levelbtn[aria-checked="true"]{background:var(--c-accent);border-color:var(--c-accent);color:var(--c-on-accent)}
.uc-calm__primary:disabled{opacity:.45;cursor:default}
.uc-calm__text{width:100%;padding:12px 14px;border-radius:14px;border:1px solid var(--c-chip);background:transparent;color:var(--c-text);font:inherit;font-size:16px;resize:vertical}
.uc-calm__text:focus-visible{outline:2px solid var(--c-accent);outline-offset:1px}
.uc-calm__quote{margin:0;padding:12px 16px;border-left:3px solid var(--c-accent);font-family:Fraunces,Georgia,serif;font-size:19px;line-height:1.4;width:100%}
.uc-calm__care{width:100%;padding:16px;border-radius:16px;border:1px solid var(--c-accent);display:flex;flex-direction:column;gap:10px}
.uc-calm__care p{margin:0;line-height:1.5}
.uc-calm__links{display:flex;gap:18px}
.uc-calm__links a{color:var(--c-link,var(--c-accent));font-weight:600;min-height:44px;display:inline-flex;align-items:center}
@media (prefers-reduced-motion: reduce){
  .uc-calm{animation:none}
  .uc-calm__ring[data-idle="true"] .uc-calm__orb{animation:none}
  .uc-calm__orb{will-change:auto}
}
`;

let injected = false;

export function injectCalmStyles(doc: Document = document): void {
  if (injected || doc.getElementById("uc-calm-styles")) {
    injected = true;
    return;
  }
  const style = doc.createElement("style");
  style.id = "uc-calm-styles";
  style.textContent = CALM_CSS;
  doc.head.appendChild(style);
  injected = true;
}
