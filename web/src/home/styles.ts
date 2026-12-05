// Home v1 styles. Injected once and scoped to .uc-home, so Home does not need edits to web/public/app.css.
// Uses the app tokens (--card, --amber, --alive ...) from app.css, so dark and light themes just work.

const CSS = `
.uc-home{gap:18px;padding-top:max(28px,env(safe-area-inset-top))}
.uc-home .one{font-size:16px;line-height:1.45;color:var(--ink-2)}
.uc-home .one b{font-weight:500;color:var(--amber)}
.uc-home .stepcard{flex-direction:row;align-items:center;gap:14px;padding:14px 14px 14px 16px;border-radius:22px}
.uc-home .stepcard .mini{width:52px;height:52px;flex:none}
.uc-home .stepcard .mini .breath-orb{width:44px;height:44px}
.uc-home .stepcard .mini::before{inset:-6px}.uc-home .stepcard .mini::after{display:none}
.uc-home .stepcard .txt{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.uc-home .stepcard .txt span:last-child{font-size:15px;line-height:1.4;color:var(--ink)}
.uc-home .start{min-height:48px;border-radius:14px;padding:0 14px;font-size:14px;font-weight:600;flex:none;color:var(--amber);border-color:color-mix(in oklab,var(--amber) 60%,transparent)}
.uc-home .tops{display:flex;flex-direction:column;gap:8px}
.uc-home .top3{display:flex;align-items:center;gap:12px;min-height:56px;padding:10px 14px;border-radius:16px;border:1px solid var(--line-2);
  background:linear-gradient(180deg,var(--card),var(--card-2));box-shadow:inset 0 1px 0 var(--hi);color:var(--ink);font-size:15px;line-height:1.35;text-align:left;width:100%}
.uc-home .top3 .ring{width:22px;height:22px;border-radius:50%;border:2px solid var(--btn-line);flex:none;display:flex;align-items:center;justify-content:center;transition:all .25s var(--ease)}
.uc-home .top3[aria-pressed="true"] .ring{border-color:var(--alive);background:var(--alive)}
.uc-home .top3[aria-pressed="true"] .ring::after{content:"";width:9px;height:5px;border:2px solid var(--bg);border-top:0;border-right:0;transform:translateY(-1px) rotate(-45deg)}
.uc-home .top3[aria-pressed="true"] .t{opacity:.55;text-decoration:line-through;text-decoration-color:color-mix(in oklab,var(--ink) 35%,transparent)}
.uc-home .tell{min-height:64px;border-radius:20px;display:flex;align-items:center;justify-content:center;gap:12px;font-size:17px}
.uc-home .ok{font-size:14px;line-height:1.45;color:var(--alive);text-align:center}
.uc-home .links .btn{min-height:56px;font-size:15px;padding:0 8px}
.uc-home .foot{margin-top:auto;display:flex;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid var(--line-2);padding-top:14px}
.uc-home .foot .btn.text{color:var(--amber);font-weight:600;font-size:14px;flex:none}
.uc-home .care{border-color:color-mix(in oklab,var(--amber) 45%,var(--line))}
.uc-home .care a{color:var(--amber);font-weight:600}
.uc-thinking{display:flex;align-items:center;gap:14px}
.uc-thinking .breath-ring{width:40px;height:40px;flex:none}
.uc-thinking .breath-ring::before,.uc-thinking .breath-ring::after{display:none}
.uc-thinking .breath-orb{width:36px;height:36px}
.uc-focus{align-items:center;justify-content:center;text-align:center;gap:26px}
.uc-focus .dial{position:relative;width:220px;height:220px}
.uc-focus .dial svg{position:absolute;inset:0;transform:rotate(-90deg)}
.uc-focus .dial .track{stroke:var(--line)}
.uc-focus .dial .fill{stroke:var(--amber);filter:drop-shadow(0 0 6px var(--glow));transition:stroke-dashoffset .3s linear}
.uc-focus .dial .time{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:Fraunces,Georgia,serif;font-size:56px;font-variant-numeric:tabular-nums}
.uc-focus .done{width:100%;border:0;background:var(--alive);color:var(--bg);font-weight:600;font-size:17px}
@media (prefers-reduced-motion:reduce){.uc-home .top3 .ring,.uc-focus .dial .fill{transition:none}}
`;

export function injectHomeStyles(): void {
  if (document.getElementById("uc-home-css")) return;
  const s = document.createElement("style");
  s.id = "uc-home-css";
  s.textContent = CSS;
  document.head.append(s);
}
