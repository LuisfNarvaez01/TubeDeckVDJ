/**
 * Guest page for song requests (phones). ONE source for both transports:
 *  - "Solo red del local": served by `LocalRequestServer` (API under `/api/`, access key `?k=`).
 *  - "Por internet": served by the Lantify Música Worker at musica.lantifypos.com/<venue>,
 *    which injects `window.API_BASE` (copy these three constants verbatim into
 *    pos-system `cloud/api-worker/src/musicPage.ts`).
 * Plain HTML/CSS/JS, no external resources, strict CSP; user text only via textContent.
 * Contract: docs/integraciones/lantify-musica.md.
 */

export const GUEST_HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#050507">
<title>Pide tu canción</title>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<nav class="pnav" aria-label="Proyecta">
  <div class="pnav-in">
    <span class="pnav-brand">
      <svg class="pnav-mark" viewBox="0 0 1024 1024" aria-hidden="true" focusable="false"><rect width="1024" height="1024" rx="232" fill="#111114"/><circle cx="630" cy="420" r="282" fill="#2A2A31"/><circle cx="630" cy="420" r="236" fill="none" stroke="#000" stroke-width="10"/><circle cx="630" cy="420" r="190" fill="none" stroke="#000" stroke-width="10"/><circle cx="630" cy="420" r="144" fill="none" stroke="#000" stroke-width="10"/><circle cx="630" cy="420" r="96" fill="#FF4FA8"/><circle cx="630" cy="420" r="16" fill="#000"/><rect x="120" y="520" width="520" height="320" rx="72" fill="#22E1F0" stroke="#000" stroke-width="28"/><g fill="#000"><rect x="232" y="640" width="40" height="80" rx="20"/><rect x="300" y="596" width="40" height="168" rx="20"/><rect x="368" y="620" width="40" height="120" rx="20"/><rect x="436" y="572" width="40" height="216" rx="20"/><rect x="504" y="628" width="40" height="104" rx="20"/></g></svg>
      <span class="pnav-word">Proyecta</span>
    </span>
    <!--nav-extra-->
    <span class="pnav-by">by Lantify</span>
  </div>
</nav>
<div class="app" id="app">
  <header class="top">
    <div class="brand">
      <img id="logo" class="logo" alt="" hidden>
      <div class="brand-text">
        <p id="venue" class="venue">Pide tu canción</p>
        <p id="dj-state" class="dj-state" aria-live="polite"></p>
      </div>
    </div>
    <div id="seat-bar" class="seat-bar" hidden>
      <div class="seat-fixed">
        <span id="seat-label" class="seat-label"></span>
        <span id="quota-pill" class="quota-pill" hidden></span>
      </div>
      <button id="rules-btn" class="rules-btn" type="button" aria-haspopup="dialog">Reglas</button>
    </div>
  </header>

  <section id="now" class="now" hidden aria-live="polite">
    <span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    <div class="now-text">
      <p class="eyebrow">Suena ahora</p>
      <p id="now-title" class="now-title"></p>
      <p id="now-artist" class="now-artist"></p>
    </div>
  </section>
  <p id="next" class="next" hidden aria-live="polite"><span class="next-label">Sigue:</span> <span id="next-text"></span></p>
  <section id="moment" class="moment" hidden aria-live="polite">
    <p id="moment-title" class="moment-title"></p>
    <p id="moment-body" class="moment-body"></p>
  </section>

  <section id="onboard" class="panel onboard" hidden>
    <h1>Antes de pedir</h1>
    <p class="muted">Tu mesa y nombre quedan fijados para esta sesión.</p>
    <form id="onboard-form" autocomplete="on">
      <label for="ob-table">¿En qué mesa estás? <span class="req">*</span></label>
      <input id="ob-table" maxlength="40" inputmode="text" placeholder="Ej. 7 o Terraza 2" autocomplete="off" required>
      <label for="ob-name">Tu nombre <span class="req">*</span></label>
      <input id="ob-name" maxlength="60" autocomplete="given-name" placeholder="Ej. Ana" required>
      <p id="ob-error" class="notice small" role="alert" hidden></p>
      <button class="primary" type="submit">Entrar a pedir música</button>
    </form>
  </section>

  <main id="main" hidden>
    <section id="karaoke" class="karaoke" hidden>
      <p id="k-now" class="k-now" aria-live="polite" hidden></p>
      <div id="k-vote" class="panel k-vote" hidden>
        <p id="k-vote-title" class="k-vote-title"></p>
        <div id="k-vote-opts" class="k-opts"></div>
        <p id="k-vote-done" class="muted small" aria-live="polite" hidden></p>
      </div>
      <button id="k-sing" class="ghost k-sing" type="button" hidden>Quiero cantar</button>
      <div id="k-sing-box" class="panel k-sing-box" hidden>
        <label for="k-name">Tu nombre en el escenario <span class="muted">(máximo 20)</span></label>
        <input id="k-name" maxlength="20" autocomplete="off" placeholder="Ej. Ana">
        <p class="muted small">Ahora busca la canción que quieres cantar y tócala.</p>
        <button id="k-sing-cancel" class="ghost" type="button">Cancelar</button>
      </div>
    </section>
    <form id="search-form" class="search" role="search">
      <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="q" type="search" maxlength="120" placeholder="Busca artista o canción" aria-label="Buscar canción" enterkeyhint="search" autocomplete="off">
      <button id="clear" class="clear" type="button" aria-label="Borrar búsqueda" hidden>&times;</button>
    </form>
    <div id="moment-chips" class="moment-chips" role="group" aria-label="Géneros sugeridos ahora" hidden></div>

    <p id="error" class="notice" role="alert" hidden></p>

    <section id="results-wrap" hidden>
      <p id="results-state" class="muted small" aria-live="polite"></p>
      <ul id="results" class="results" aria-label="Resultados"></ul>
      <button id="free" class="ghost free" type="button" hidden></button>
    </section>

    <section id="mine-wrap" hidden>
      <h2>Tus pedidos</h2>
      <ul id="mine" class="mine"></ul>
    </section>

    <section id="empty" class="hint">
      <p>Busca la versión exacta que quieres escuchar y tócala para pedirla. El DJ revisa cada pedido.</p>
    </section>
  </main>

  <p id="closed" class="panel closed" hidden></p>
</div>

<div id="sheet" class="sheet" hidden role="dialog" aria-modal="true" aria-labelledby="sheet-title">
  <div class="sheet-card">
    <div class="sheet-thumb"><img id="sheet-img" alt=""><span id="sheet-dur" class="dur"></span></div>
    <p id="sheet-title" class="sheet-title"></p>
    <p id="sheet-channel" class="muted"></p>
    <p id="sheet-dup" class="dup-warn" hidden></p>
    <p id="sheet-for" class="muted small"></p>
    <button id="sheet-send" class="primary" type="button">Pedir esta canción</button>
    <button id="sheet-cancel" class="ghost" type="button">Cancelar</button>
  </div>
</div>
<div id="rules-modal" class="promo" hidden role="dialog" aria-modal="true" aria-labelledby="rules-title">
  <div class="promo-card rules-card">
    <button id="rules-close" class="promo-close" type="button" aria-label="Cerrar reglas">&times;</button>
    <div class="promo-body">
      <span class="promo-badge">Reglas del local</span>
      <p id="rules-title" class="promo-title">¿Cómo funcionan los pedidos?</p>
      <ul id="rules-list" class="rules-list"></ul>
      <p class="muted small rules-note">Si cambiaste de mesa, pídele al DJ que desbloquee tu mesa desde cabina.</p>
    </div>
    <button id="rules-ok" class="ghost promo-ok" type="button">Entendido</button>
  </div>
</div>
<div id="k-react-dock" class="react-dock" hidden>
  <div id="k-react-tray" class="react-tray" role="group" aria-label="Reacciones" hidden></div>
  <button id="k-react-fab" class="react-fab" type="button" aria-expanded="false" aria-controls="k-react-tray" aria-label="Enviar reacción">
    <span aria-hidden="true">&#127881;</span>
  </button>
</div>
<p id="toast" class="toast" role="status" aria-live="polite" hidden></p>
<div id="promo" class="promo" hidden role="dialog" aria-modal="true" aria-label="Promoción del local">
  <div class="promo-card">
    <button id="promo-close" class="promo-close" type="button" aria-label="Cerrar promoción">&times;</button>
    <img id="promo-img" class="promo-img" alt="" hidden>
    <div id="promo-body" class="promo-body" hidden>
      <span id="promo-badge" class="promo-badge"></span>
      <p id="promo-title" class="promo-title"></p>
      <p id="promo-detail" class="promo-detail"></p>
      <p id="promo-code-wrap" class="promo-code-wrap" hidden><span class="promo-code-label">Código</span><span id="promo-code" class="promo-code"></span></p>
      <p id="promo-until" class="promo-until"></p>
    </div>
    <button id="promo-ok" class="ghost promo-ok" type="button">Entendido</button>
  </div>
</div>
<div id="grev" class="grev" hidden role="dialog" aria-modal="true" aria-labelledby="grev-title">
  <div class="grev-card">
    <button id="grev-close" class="promo-close" type="button" aria-label="Cerrar">&times;</button>
    <div class="grev-badge" aria-hidden="true">
      <svg viewBox="0 0 24 24" class="grev-star"><path d="M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14l-5-4.87 7.1-1.01z"/></svg>
    </div>
    <p id="grev-venue" class="grev-venue" hidden></p>
    <p id="grev-title" class="grev-title">¿Nos dejas tu opinión?</p>
    <p id="grev-msg" class="grev-msg"></p>
    <a id="grev-go" class="primary grev-go" target="_blank" rel="noopener noreferrer">Calificar en Google</a>
    <div class="grev-actions">
      <button id="grev-done" class="ghost" type="button">Ya califiqué</button>
      <button id="grev-later" class="ghost" type="button">Ahora no</button>
    </div>
  </div>
</div>
<script src="/app.js"></script>
</body>
</html>`;

export const GUEST_CSS = `
:root{
  --bg:#050507;--surface:#0e0e12;--raised:#16161b;--line:rgba(255,255,255,.08);
  --ink:#f5f5f6;--ink-2:#c9c9cf;--muted:#9c9ca6;--faint:#6f6f79;
  --accent:#22e1f0;--accent-2:#ff4fa8;--on-accent:#050507;--danger:#ffa39d;
  --radius:14px;color-scheme:dark
}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{background:var(--bg);color:var(--ink);font-family:"Segoe UI",system-ui,sans-serif;-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}
body{margin:0;min-height:100vh;background:radial-gradient(120% 60% at 50% -10%,color-mix(in srgb,var(--accent) 14%,transparent),transparent 60%),var(--bg)}
.app{max-width:560px;margin:0 auto;padding:max(16px,env(safe-area-inset-top)) 16px calc(40px + env(safe-area-inset-bottom))}
p{margin:0}
h1{font-size:24px;line-height:1.2;margin:0 0 6px;font-weight:700;letter-spacing:-.01em}
h2{font-size:15px;margin:28px 0 10px;font-weight:650}
.muted{color:var(--muted);font-weight:400}.small{font-size:13px}
.pnav{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 78%,transparent);-webkit-backdrop-filter:blur(14px) saturate(1.2);backdrop-filter:blur(14px) saturate(1.2);border-bottom:1px solid var(--line);padding-top:env(safe-area-inset-top)}
.pnav-in{max-width:560px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:10px}
.pnav-brand{display:inline-flex;align-items:center;gap:8px;min-width:0;margin-right:auto}
.pnav-mark{width:26px;height:26px;flex:none}
.pnav-word{font-size:16px;font-weight:800;letter-spacing:-.02em}
.pnav-by{font-size:11px;font-weight:600;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:4px 9px;white-space:nowrap}
.pnav + .app{padding-top:14px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 0 14px}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.logo{width:40px;height:40px;border-radius:10px;object-fit:cover;background:var(--raised)}
.brand-text{min-width:0}
.venue{font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dj-state{font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px}
.dj-state::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--faint)}
.dj-state[data-on="1"]::before{background:#3ddc97;box-shadow:0 0 0 3px rgba(61,220,151,.18)}
.seat-bar{display:flex;align-items:center;gap:8px;flex:none}
.seat-fixed{display:flex;flex-direction:column;align-items:flex-end;gap:2px;border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:6px 10px}
.seat-label{font-weight:700;font-size:13px;max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.quota-pill{font-size:11px;font-weight:600;color:var(--accent);font-variant-numeric:tabular-nums}
.rules-btn{border:1px solid var(--line);background:var(--raised);color:var(--ink-2);border-radius:10px;padding:7px 9px;font-size:11px;font-weight:600;min-height:36px}
.req{color:var(--accent-2)}
.moment{margin:0 0 14px;padding:11px 14px;border-radius:var(--radius);background:linear-gradient(135deg,color-mix(in srgb,var(--accent-2) 18%,var(--surface)),color-mix(in srgb,var(--accent) 12%,var(--surface)));border:1px solid color-mix(in srgb,var(--accent-2) 32%,var(--line))}
.moment-title{font-size:14px;font-weight:800;color:var(--ink)}
.moment-body{font-size:13px;color:var(--ink-2);margin-top:2px}
.moment-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.moment-chip{border:1px solid color-mix(in srgb,var(--accent) 35%,var(--line));background:var(--surface);color:var(--ink-2);border-radius:999px;padding:6px 12px;font-size:12px;font-weight:600;min-height:34px}
.moment-chip:active{background:color-mix(in srgb,var(--accent) 18%,var(--surface));color:var(--ink)}
.dup-badge{display:inline-flex;align-items:center;margin-top:5px;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--accent-2) 18%,var(--raised));color:var(--accent-2);font-size:11px;font-weight:700}
.dup-warn{padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--accent-2) 14%,var(--surface));color:var(--ink);font-size:12px;font-weight:600}
.m-actions{display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap}
.m-cancel{border:1px solid var(--line);background:transparent;color:var(--muted);border-radius:999px;padding:4px 10px;font-size:11px;font-weight:600;min-height:28px}
.m-cancel:hover{color:var(--danger);border-color:color-mix(in srgb,var(--danger) 45%,transparent)}
.rules-list{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:14px;color:var(--ink-2);line-height:1.4}
.rules-list li{padding:8px 10px;border-radius:10px;background:var(--raised);border:1px solid var(--line)}
.rules-note{margin-top:12px;line-height:1.4}
.react-dock{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:25;display:flex;flex-direction:column;align-items:flex-end;gap:10px}
.react-fab{width:54px;height:54px;border-radius:50%;border:1px solid color-mix(in srgb,var(--accent) 45%,var(--line));background:linear-gradient(135deg,var(--surface),var(--raised));color:var(--ink);font-size:24px;line-height:1;box-shadow:0 12px 28px -10px rgba(0,0,0,.9);display:flex;align-items:center;justify-content:center}
.react-fab[aria-expanded="true"]{border-color:var(--accent)}
.react-tray{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:8px;border-radius:16px;background:color-mix(in srgb,var(--surface) 95%,transparent);border:1px solid var(--line);box-shadow:0 18px 40px -12px rgba(0,0,0,.92);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.react-tray button{width:46px;height:46px;border:1px solid var(--line);border-radius:12px;background:var(--raised);font-size:22px;line-height:1}
.react-tray button:disabled{opacity:.42}
@media (prefers-reduced-motion:no-preference){
  .react-tray:not([hidden]){animation:tray-in .18s cubic-bezier(.16,1,.3,1)}
  @keyframes tray-in{from{opacity:0;transform:translateY(8px) scale(.94)}to{opacity:1;transform:none}}
  .react-tray button.pop{animation:emoji-pop .28s cubic-bezier(.16,1,.3,1)}
  @keyframes emoji-pop{0%{transform:scale(.82)}60%{transform:scale(1.18)}100%{transform:scale(1)}}
}
.toast{position:fixed;left:50%;bottom:calc(82px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:40;max-width:calc(100vw - 32px);padding:8px 14px;border-radius:999px;background:rgba(16,16,22,.95);border:1px solid var(--line);color:var(--ink);font-size:13px;font-weight:600;box-shadow:0 10px 24px -10px rgba(0,0,0,.9)}
.now{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:var(--radius);background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 16%,var(--surface)),color-mix(in srgb,var(--accent-2) 12%,var(--surface)));border:1px solid var(--line);margin-bottom:16px}
.now-text{min-width:0}
.eyebrow{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-2)}
.now-title{font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.now-artist{font-size:13px;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.next{margin:0 4px 16px;font-size:13px;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.now:not([hidden])+.next{margin-top:-8px}
.next-label{font-weight:650;color:var(--ink)}
.bars{display:flex;align-items:flex-end;gap:3px;height:22px;flex:none}
.bars i{width:4px;height:40%;border-radius:2px;background:var(--ink)}
@media (prefers-reduced-motion:no-preference){
  .bars i{animation:eq 1s ease-in-out infinite}
  .bars i:nth-child(2){animation-delay:-.4s}.bars i:nth-child(3){animation-delay:-.7s}.bars i:nth-child(4){animation-delay:-.2s}
  @keyframes eq{0%,100%{height:30%}50%{height:100%}}
  .result,.primary,.ghost,.seat{transition:transform .15s cubic-bezier(.16,1,.3,1),background-color .15s,border-color .15s}
  .result:active,.primary:active,.ghost:active{transform:scale(.98)}
  .sheet-card{animation:up .22s cubic-bezier(.16,1,.3,1)}
  @keyframes up{from{transform:translateY(24px);opacity:0}to{transform:none;opacity:1}}
}
.panel{padding:20px 16px;border-radius:var(--radius);background:var(--surface);border:1px solid var(--line)}
.onboard form{display:flex;flex-direction:column;gap:8px;margin-top:16px}
label{font-size:13px;font-weight:600;margin-top:6px}
input{font:inherit;font-size:17px;color:var(--ink);background:var(--raised);border:1px solid var(--line);border-radius:12px;padding:12px 14px;min-height:48px;width:100%;caret-color:var(--accent)}
input:focus{outline:none;border-color:color-mix(in srgb,var(--accent) 60%,transparent)}
button{font:inherit;cursor:pointer}
.primary{margin-top:10px;min-height:52px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--on-accent);font-size:17px;font-weight:700}
.primary:disabled{opacity:.5}
.ghost{min-height:46px;border:1px solid var(--line);border-radius:12px;background:transparent;color:var(--ink-2);font-size:15px;font-weight:600}
button:focus-visible,.result:focus-visible{outline:2px solid color-mix(in srgb,var(--accent) 70%,transparent);outline-offset:2px}
.search{position:sticky;top:8px;z-index:5;display:flex;align-items:center;gap:8px;background:var(--raised);border:1px solid var(--line);border-radius:999px;padding:4px 6px 4px 14px;box-shadow:0 12px 28px -18px rgba(0,0,0,.9)}
.search:focus-within{border-color:color-mix(in srgb,var(--accent) 60%,transparent)}
.search input{border:0;background:transparent;padding:10px 0;min-height:44px;border-radius:0}
.search input::-webkit-search-cancel-button{display:none}
.search-icon{width:20px;height:20px;flex:none;fill:none;stroke:var(--muted);stroke-width:2;stroke-linecap:round}
.clear{border:0;background:var(--surface);color:var(--ink-2);width:36px;height:36px;border-radius:50%;font-size:22px;line-height:1;flex:none}
.notice{margin-top:12px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--danger) 10%,var(--surface));color:var(--danger);font-size:14px}
#results-wrap{margin-top:14px}
.results,.mine{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}
.result{display:flex;gap:12px;width:100%;text-align:left;border:0;background:transparent;color:inherit;padding:8px;border-radius:12px;align-items:flex-start}
.result:hover{background:var(--surface)}
.thumb{position:relative;flex:none;width:136px;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:var(--raised)}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.dur{position:absolute;right:5px;bottom:5px;background:rgba(0,0,0,.82);color:#fff;font-size:12px;font-weight:600;padding:1px 5px;border-radius:5px;font-variant-numeric:tabular-nums}
.r-text{min-width:0;padding-top:2px}
.r-title{font-size:15px;font-weight:600;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.r-channel{font-size:13px;color:var(--muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.free{width:100%;margin-top:10px}
.mine li{display:flex;gap:12px;align-items:center;padding:10px;border-radius:var(--radius);background:var(--surface);border:1px solid var(--line)}
.mine .thumb{width:84px}
.m-text{min-width:0;flex:1}
.m-title{font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip{display:inline-flex;align-items:center;gap:6px;margin-top:5px;font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;background:var(--raised);color:var(--ink-2)}
.chip::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.8}
.mine li[data-state="queued"] .chip{color:var(--accent)}
.mine li[data-state="playing"]{border-color:color-mix(in srgb,var(--accent) 55%,transparent)}
.mine li[data-state="playing"] .chip{background:linear-gradient(135deg,var(--accent),var(--accent-2));color:var(--on-accent)}
.mine li[data-state="rejected"] .chip{color:var(--danger)}
.m-reason{font-size:12px;color:var(--muted);margin-top:4px}
.hint{margin-top:22px;color:var(--muted);font-size:14px;line-height:1.5}
.closed{text-align:center;color:var(--ink-2);margin-top:30px}
.karaoke{display:flex;flex-direction:column;gap:10px;margin-bottom:14px}
.k-now{padding:10px 14px;border-radius:var(--radius);background:linear-gradient(135deg,color-mix(in srgb,var(--accent-2) 22%,var(--surface)),var(--surface));border:1px solid var(--line);font-weight:650}
.k-sing{width:100%}
.k-sing-box{display:flex;flex-direction:column;gap:8px}
.k-vote-title{font-weight:650;margin-bottom:10px}
.k-opts{display:flex;gap:8px}
.k-opts button{flex:1;min-height:52px;border:1px solid var(--line);border-radius:12px;background:var(--raised);color:var(--ink);font-size:17px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 6px}
.k-opts button:disabled{opacity:.5}
.k-react{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.k-react button{min-height:52px;border:1px solid var(--line);border-radius:12px;background:var(--surface);font-size:26px;line-height:1}
.k-react button:disabled{opacity:.45}
@media (prefers-reduced-motion:no-preference){.k-react button:active:not(:disabled){transform:scale(.92)}}
.sheet{position:fixed;inset:0;z-index:20;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.7);padding:12px}
.sheet[hidden]{display:none}
.sheet-card{width:100%;max-width:520px;background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:16px;display:flex;flex-direction:column;gap:6px;margin-bottom:env(safe-area-inset-bottom)}
.sheet-thumb{position:relative;width:100%;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:var(--raised);margin-bottom:6px}
.sheet-thumb img{width:100%;height:100%;object-fit:cover}
.sheet-title{font-size:17px;font-weight:700;line-height:1.3}
.promo{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom));background:rgba(3,3,6,.76);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.promo-card{--promo-accent:var(--accent);position:relative;width:100%;max-width:400px;max-height:100%;overflow:auto;display:flex;flex-direction:column;border-radius:22px;background:var(--surface);border:1px solid var(--line);box-shadow:0 30px 80px -20px rgba(0,0,0,.85)}
.promo-card::before{content:"";position:absolute;inset:0 0 auto 0;height:4px;background:linear-gradient(90deg,var(--promo-accent),var(--accent-2));z-index:1}
.promo-close{position:absolute;top:10px;right:10px;z-index:2;width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:rgba(5,5,7,.72);color:var(--ink);font-size:26px;line-height:1;display:flex;align-items:center;justify-content:center}
.promo-img{display:block;width:100%;max-height:68vh;object-fit:contain;background:var(--raised)}
.promo-body{padding:34px 22px 8px}
.promo-badge{display:inline-block;font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--on-accent);background:var(--promo-accent);border-radius:999px;padding:5px 12px}
.promo-title{margin-top:14px;font-size:28px;line-height:1.15;font-weight:800;letter-spacing:-.02em;overflow-wrap:anywhere}
.promo-detail{margin-top:10px;font-size:16px;line-height:1.5;color:var(--ink-2);overflow-wrap:anywhere}
.promo-code-wrap{margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-radius:14px;border:1.5px dashed color-mix(in srgb,var(--promo-accent) 70%,transparent);background:color-mix(in srgb,var(--promo-accent) 8%,transparent)}
.promo-code-label{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.promo-code{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:22px;font-weight:700;letter-spacing:.08em;user-select:all;overflow-wrap:anywhere;text-align:right}
.promo-until{margin-top:12px;font-size:13px;color:var(--muted)}
.promo-until:empty{display:none}
.promo-ok{margin:16px 22px 22px}
.promo-img:not([hidden])~.promo-ok{margin-top:14px}
@media (prefers-reduced-motion:no-preference){
  .promo:not([hidden]),.grev:not([hidden]){animation:promo-fade .2s ease-out}
  .promo:not([hidden]) .promo-card,.grev:not([hidden]) .grev-card{animation:promo-pop .32s cubic-bezier(.16,1,.3,1)}
  @keyframes promo-fade{from{opacity:0}to{opacity:1}}
  @keyframes promo-pop{from{transform:translateY(18px) scale(.96);opacity:0}to{transform:none;opacity:1}}
}
.grev{position:fixed;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom));background:rgba(3,3,6,.76);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.grev-card{position:relative;width:100%;max-width:390px;max-height:100%;overflow:auto;display:flex;flex-direction:column;align-items:center;text-align:center;border-radius:22px;background:var(--surface);border:1px solid var(--line);padding:30px 22px 22px;box-shadow:0 30px 80px -20px rgba(0,0,0,.85)}
.grev-card::before{content:"";position:absolute;inset:0 0 auto 0;height:4px;background:linear-gradient(90deg,var(--accent),var(--accent-2))}
.grev-badge{width:52px;height:52px;border-radius:16px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--accent) 16%,var(--raised));border:1px solid color-mix(in srgb,var(--accent) 40%,transparent);margin-bottom:14px}
.grev-star{width:26px;height:26px;fill:var(--accent)}
.grev-venue{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:6px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.grev-title{font-size:22px;line-height:1.2;font-weight:800;letter-spacing:-.02em}
.grev-msg{margin-top:8px;font-size:15px;line-height:1.45;color:var(--ink-2);overflow-wrap:anywhere}
.grev-go{display:flex;align-items:center;justify-content:center;width:100%;margin-top:18px;text-decoration:none;padding:0 16px}
.grev-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%;margin-top:10px}
.grev-actions .ghost{min-height:44px;font-size:14px;padding:0 10px}
`;

export const GUEST_JS = `(function () {
  'use strict';
  var API = (window.API_BASE || '/api/').replace(/\\/?$/, '/');
  var params = new URLSearchParams(location.search);
  var key = params.get('k') || '';
  var venueKey = 'proyecta.' + (location.pathname.replace(/[^a-z0-9]/gi, '') || 'local') + '.' + key.slice(0, 6);
  var $ = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(venueKey + '.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(venueKey + '.' + k, JSON.stringify(v)); } catch (e) {} }
  };

  var client = store.get('client', '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(client)) {
    var bytes = new Uint8Array(16);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(bytes) : bytes.forEach(function (_, i) { bytes[i] = Math.random() * 256; });
    client = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    store.set('client', client);
  }

  // Table and name: mandatory on first entry and locked for this session.
  var seat = store.get('seat', null);
  if (seat && (!seat.table || !seat.name)) seat = null;
  if (params.get('mesa') && !seat) {
    $('ob-table').value = params.get('mesa').slice(0, 40);
  }
  var mine = store.get('mine', []);
  if (!Array.isArray(mine)) mine = [];

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (key) headers['X-Proyecta-Key'] = key;
    return fetch(API + path, { method: opts.method || 'GET', body: opts.body, headers: headers, cache: 'no-store' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          if (!r.ok) { var err = new Error(body.error || 'No se pudo conectar con el DJ.'); err.status = r.status; throw err; }
          return body;
        });
      });
  }

  function show(el, on) { el.hidden = !on; }
  function tableLabel(t) { return !t ? '' : /^\\d+$/.test(t) ? 'Mesa ' + t : t; }
  function fmt(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function thumb(url, dur, cls) {
    var box = document.createElement('div'); box.className = 'thumb' + (cls ? ' ' + cls : '');
    if (url && /^https:\\/\\/i\\.ytimg\\.com\\//.test(url)) {
      var img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.src = url; box.appendChild(img);
    }
    if (dur) { var d = document.createElement('span'); d.className = 'dur'; d.textContent = fmt(dur); box.appendChild(d); }
    return box;
  }
  function text(tag, cls, value) { var el = document.createElement(tag); el.className = cls; el.textContent = value; return el; }
  function setError(msg) { var e = $('error'); e.textContent = msg || ''; show(e, Boolean(msg)); }

  var toastTimer = null;
  function showToast(msg) {
    var el = $('toast');
    if (!el || !msg) return;
    el.textContent = msg; show(el, true);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { show(el, false); }, 2800);
  }

  // ---- cooldown countdown
  var cooldownUntil = 0, cooldownTimer = null;
  function cooldownLeft() { return Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000)); }
  function updateCooldownUi() {
    var left = cooldownLeft();
    var sendBtn = $('sheet-send');
    var freeBtn = $('free');
    if (left > 0) {
      if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Espera ' + left + ' s…'; }
      if (freeBtn) freeBtn.disabled = true;
    } else {
      if (sendBtn && !$('sheet').hidden) {
        sendBtn.disabled = false;
        sendBtn.textContent = singing ? 'Quiero cantar esta' : 'Pedir esta canción';
      }
      if (freeBtn) freeBtn.disabled = false;
      if (cooldownTimer) { clearInterval(cooldownTimer); cooldownTimer = null; }
    }
  }
  function startCooldown(sec) {
    if (!sec || sec <= 0) return;
    cooldownUntil = Date.now() + sec * 1000;
    if (cooldownTimer) clearInterval(cooldownTimer);
    cooldownTimer = setInterval(updateCooldownUi, 1000);
    updateCooldownUi();
  }

  // ---- seat / onboarding (locked after first registration)
  function renderSeat() {
    var has = Boolean(seat && seat.table && seat.name);
    show($('onboard'), !has);
    show($('main'), has);
    show($('seat-bar'), has);
    if (has) {
      $('seat-label').textContent = tableLabel(seat.table) + ' · ' + seat.name;
    }
  }
  $('onboard-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('ob-table').value.trim().slice(0, 40);
    var n = $('ob-name').value.trim().slice(0, 60);
    var obErr = $('ob-error');
    if (t.length < 1 || n.length < 2) {
      obErr.textContent = 'Escribe tu mesa y tu nombre para continuar.';
      show(obErr, true);
      return;
    }
    show(obErr, false);
    seat = { table: t, name: n };
    store.set('seat', seat); renderSeat(); $('q').focus();
  });

  // ---- rules modal
  var rulesEl = $('rules-modal');
  function openRules() {
    var list = $('rules-list'); list.textContent = '';
    var lim = (latestInfo && latestInfo.limits) || {};
    var maxOpen = typeof lim.maxOpenPerClient === 'number' ? lim.maxOpenPerClient : 3;
    var maxTable = typeof lim.maxPerTable === 'number' ? lim.maxPerTable : 3;
    var cd = typeof lim.cooldownSec === 'number' ? lim.cooldownSec : 30;
    var lines = [
      'Puedes tener hasta ' + maxOpen + ' canciones pedidas al mismo tiempo.',
      'Límite automático de ' + maxTable + ' canciones por hora por mesa. Si te pasas, el DJ la revisa manualmente.',
      'Debes esperar ' + cd + ' segundos entre un pedido y otro.',
      lim.autoApprove ? 'Las canciones que pasan los filtros entran automático a la cola.' : 'El DJ revisa y aprueba cada canción antes de sonar.',
      'Tu mesa y nombre quedan fijados para cuidar los turnos del local.'
    ];
    lines.forEach(function (txt) {
      var li = document.createElement('li'); li.textContent = txt; list.appendChild(li);
    });
    show(rulesEl, true); $('rules-close').focus();
  }
  function closeRules() { show(rulesEl, false); }
  $('rules-btn').addEventListener('click', openRules);
  $('rules-close').addEventListener('click', closeRules);
  $('rules-ok').addEventListener('click', closeRules);
  rulesEl.addEventListener('click', function (e) { if (e.target === rulesEl) closeRules(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !rulesEl.hidden) closeRules(); });

  // ---- venue info and now playing
  var closedMsg = '', latestInfo = null, queuedSet = {};
  function renderMoment(m) {
    var box = $('moment'), chips = $('moment-chips');
    var valid = Boolean(m && typeof m === 'object' && typeof m.title === 'string' && m.title);
    show(box, valid);
    if (!valid) { show(chips, false); chips.textContent = ''; return; }
    $('moment-title').textContent = m.title;
    $('moment-body').textContent = typeof m.body === 'string' ? m.body : '';
    show($('moment-body'), Boolean(m.body));
    chips.textContent = '';
    var genres = Array.isArray(m.genres) ? m.genres.slice(0, 6) : [];
    genres.forEach(function (g) {
      if (typeof g !== 'string' || !g) return;
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'moment-chip'; btn.textContent = g;
      btn.addEventListener('click', function () {
        $('q').value = g;
        search(g);
        $('q').focus();
      });
      chips.appendChild(btn);
    });
    show(chips, genres.length > 0);
  }
  function renderLimits(lim) {
    var pill = $('quota-pill');
    if (!lim || typeof lim !== 'object') { show(pill, false); return; }
    if (lim.lockedSeat && lim.lockedSeat.table && lim.lockedSeat.guest) {
      seat = { table: lim.lockedSeat.table, name: lim.lockedSeat.guest };
      store.set('seat', seat);
      renderSeat();
    }
    var maxOpen = typeof lim.maxOpenPerClient === 'number' ? lim.maxOpenPerClient : 3;
    var openNow = typeof lim.openByClient === 'number' ? lim.openByClient : mine.filter(function (r) { return r.state !== 'played' && r.state !== 'rejected'; }).length;
    var maxTable = typeof lim.maxPerTable === 'number' ? lim.maxPerTable : 0;
    var hasTableUsage = typeof lim.tableUsedLastHour === 'number';
    pill.textContent = maxTable > 0
      ? hasTableUsage
        ? openNow + '/' + maxOpen + ' pedidos · ' + lim.tableUsedLastHour + '/' + maxTable + '/h'
        : openNow + '/' + maxOpen + ' pedidos · máx ' + maxTable + '/h'
      : openNow + '/' + maxOpen + ' pedidos';
    show(pill, true);
    if (typeof lim.cooldownLeftSec === 'number' && lim.cooldownLeftSec > 0 && lim.cooldownLeftSec > cooldownLeft()) {
      startCooldown(lim.cooldownLeftSec);
    }
  }
  function loadInfo() {
    api('info').then(function (info) {
      closedMsg = '';
      latestInfo = info;
      queuedSet = {};
      if (Array.isArray(info.queuedVideoIds)) {
        info.queuedVideoIds.forEach(function (id) { if (typeof id === 'string') queuedSet[id] = true; });
      }
      if (info.nowPlaying && typeof info.nowPlaying.videoId === 'string') queuedSet[info.nowPlaying.videoId] = true;
      $('venue').textContent = info.venueName || 'Pide tu canción';
      document.title = (info.venueName ? info.venueName + ' · ' : '') + 'Pide tu canción';
      var dj = $('dj-state');
      dj.textContent = info.online === false ? 'El DJ no está conectado' : info.accepting === false ? 'Pedidos cerrados' : 'El DJ recibe pedidos';
      dj.setAttribute('data-on', info.online !== false && info.accepting !== false ? '1' : '0');
      var np = info.nowPlaying;
      show($('now'), Boolean(np));
      if (np) { $('now-title').textContent = np.title; $('now-artist').textContent = np.artist || ''; }
      var nx = info.upNext;
      show($('next'), Boolean(nx && nx.title));
      if (nx && nx.title) $('next-text').textContent = nx.title + (nx.artist ? ' · ' + nx.artist : '');
      renderMoment(info.moment);
      renderLimits(info.limits);
      renderKaraoke(info.karaoke);
      if (info.theme) applyTheme(info.theme);
      show($('closed'), false);
      setTimeout(function () { maybePromo(info.promo); }, 700);
      maybePendingGrev();
    }).catch(function (err) {
      if (err.status === 403 || err.status === 404) {
        closedMsg = err.message; $('closed').textContent = err.message;
        show($('closed'), true); show($('main'), false); show($('onboard'), false);
      }
    });
  }
  function validColor(c) { return typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c); }
  function applyTheme(t) {
    var root = document.documentElement.style;
    if (validColor(t.accent)) root.setProperty('--accent', t.accent);
    if (validColor(t.primary)) root.setProperty('--accent-2', t.primary);
    if (typeof t.logoUrl === 'string' && /^https:\\/\\//.test(t.logoUrl)) { var l = $('logo'); l.src = t.logoUrl; show(l, true); }
  }

  // ---- search
  var timer = null, lastQ = '', seq = 0;
  function search(q) {
    q = q.trim(); lastQ = q; setError('');
    show($('clear'), q.length > 0);
    if (q.length < 2) { show($('results-wrap'), false); show($('empty'), mine.length === 0); return; }
    var my = ++seq;
    show($('results-wrap'), true); show($('empty'), false);
    $('results-state').textContent = 'Buscando…';
    api('search?q=' + encodeURIComponent(singing && !/karaoke/i.test(q) ? q + ' karaoke' : q) + '&client=' + client).then(function (res) {
      if (my !== seq) return;
      var list = $('results'); list.textContent = '';
      var items = Array.isArray(res.items) ? res.items : [];
      $('results-state').textContent = items.length ? '' : 'Sin resultados para esa búsqueda.';
      items.forEach(function (t) {
        var li = document.createElement('li');
        var b = document.createElement('button'); b.type = 'button'; b.className = 'result';
        b.setAttribute('aria-label', 'Pedir ' + t.title);
        b.appendChild(thumb(t.thumbnailUrl, t.durationSec));
        var tx = document.createElement('div'); tx.className = 'r-text';
        tx.appendChild(text('p', 'r-title', t.title));
        tx.appendChild(text('p', 'r-channel', t.channel));
        if (queuedSet[t.videoId]) {
          var isNow = latestInfo && latestInfo.nowPlaying && latestInfo.nowPlaying.videoId === t.videoId;
          tx.appendChild(text('span', 'dup-badge', isNow ? 'Sonando ahora' : 'Ya está en la cola'));
        }
        b.appendChild(tx);
        b.addEventListener('click', function () { openSheet(t); });
        li.appendChild(b); list.appendChild(li);
      });
      var free = $('free');
      free.textContent = '¿No aparece? Pedir «' + q.slice(0, 40) + '» al DJ';
      show(free, true);
    }).catch(function (err) {
      if (my !== seq) return;
      $('results-state').textContent = '';
      setError(err.message);
    });
  }
  $('q').addEventListener('input', function (e) {
    clearTimeout(timer); var v = e.target.value;
    timer = setTimeout(function () { search(v); }, 450);
  });
  $('search-form').addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(timer); search($('q').value); $('q').blur(); });
  $('clear').addEventListener('click', function () { $('q').value = ''; search(''); $('q').focus(); });
  $('free').addEventListener('click', function () { send({ query: lastQ }); });

  // ---- confirm sheet
  var picked = null;
  function openSheet(t) {
    picked = t;
    var img = $('sheet-img');
    if (/^https:\\/\\/i\\.ytimg\\.com\\//.test(t.thumbnailUrl)) img.src = t.thumbnailUrl; else img.removeAttribute('src');
    $('sheet-dur').textContent = fmt(t.durationSec);
    $('sheet-title').textContent = t.title;
    $('sheet-channel').textContent = t.channel;
    var dup = $('sheet-dup');
    var inQueue = Boolean(queuedSet[t.videoId]);
    var isNow = Boolean(latestInfo && latestInfo.nowPlaying && latestInfo.nowPlaying.videoId === t.videoId);
    dup.textContent = isNow ? 'Esta canción está sonando ahora mismo.' : 'Esta canción ya está en la cola.';
    show(dup, inQueue);
    $('sheet-for').textContent = seat && (seat.table || seat.name)
      ? 'Para ' + [tableLabel(seat.table), seat.name].filter(Boolean).join(' · ') : '';
    show($('sheet'), true);
    updateCooldownUi();
    if (cooldownLeft() === 0) {
      $('sheet-send').textContent = singing ? 'Quiero cantar esta' : 'Pedir esta canción';
      $('sheet-send').focus();
    }
  }
  function closeSheet() { show($('sheet'), false); picked = null; }
  $('sheet-cancel').addEventListener('click', closeSheet);
  $('sheet').addEventListener('click', function (e) { if (e.target === $('sheet')) closeSheet(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });
  $('sheet-send').addEventListener('click', function () { if (picked) send({ videoId: picked.videoId, query: '' }, picked); });

  function sendBody(what) {
    var b = { client: client, table: seat ? seat.table : '', guest: seat ? seat.name : '', videoId: what.videoId, query: what.query || '' };
    if (singing) b.singer = { name: $('k-name').value.trim().slice(0, 20), table: seat ? seat.table : '' };
    return b;
  }
  function send(what, track) {
    if (singing && !$('k-name').value.trim()) { closeSheet(); setError('Escribe tu nombre para cantar.'); $('k-name').focus(); return; }
    var wasSinging = singing;
    var btn = $('sheet-send'); btn.disabled = true; setError('');
    api('requests', {
      method: 'POST',
      body: JSON.stringify(sendBody(what))
    }).then(function (v) {
      if (track && !v.thumbnailUrl) { v.thumbnailUrl = track.thumbnailUrl; v.title = v.title || track.title; }
      if (wasSinging) { v.singer = true; singing = false; renderKaraoke(kInfo); }
      mine.push(v); mine = mine.slice(-6); store.set('mine', mine);
      var cdSec = latestInfo && latestInfo.limits && typeof latestInfo.limits.cooldownSec === 'number' ? latestInfo.limits.cooldownSec : 30;
      startCooldown(cdSec);
      loadInfo();
      closeSheet(); renderMine();
      $('q').value = ''; search('');
      $('mine-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function (err) {
      closeSheet(); setError(err.message);
    }).then(function () { if (cooldownLeft() === 0) btn.disabled = false; });
  }

  // ---- my requests
  var LABEL = {
    searching: 'Buscando la canción…', pending: 'Esperando al DJ', queued: 'En la lista: sonará pronto',
    playing: '¡Está sonando!', played: 'Ya sonó', rejected: 'No se pudo poner'
  };
  function chipText(r) {
    if (r.state === 'pending' && r.pendingReason === 'limit_table') {
      return 'Límite de tu mesa alcanzado · en revisión por el DJ';
    }
    if (r.state === 'pending' && r.pendingReason === 'limit_hour') {
      return 'Cola llena · en revisión por el DJ';
    }
    if (r.state === 'queued' && typeof r.position === 'number' && r.position > 0) {
      return r.position === 1 ? '¡Es la siguiente!' : 'Tu canción va de ' + r.position + 'ª en la cola';
    }
    return LABEL[r.state] || '';
  }
  function singerLabel(r) {
    if (!r.singer || r.state === 'rejected' || r.state === 'played' || typeof r.position !== 'number') return '';
    if (r.position === 0) return '\u00a1Te toca cantar!';
    if (r.position === 1) return 'Eres el siguiente en cantar';
    return 'Faltan ' + r.ahead + ' cantantes antes de ti';
  }
  function renderMine() {
    var list = $('mine'); list.textContent = '';
    show($('mine-wrap'), mine.length > 0);
    show($('empty'), mine.length === 0 && !lastQ);
    mine.slice().reverse().forEach(function (r) {
      var li = document.createElement('li'); li.setAttribute('data-state', r.state);
      li.appendChild(thumb(r.thumbnailUrl, 0));
      var tx = document.createElement('div'); tx.className = 'm-text';
      tx.appendChild(text('p', 'm-title', r.title || r.query));
      var actions = document.createElement('div'); actions.className = 'm-actions';
      actions.appendChild(text('span', 'chip', singerLabel(r) || chipText(r)));
      if (r.state === 'pending' || r.state === 'searching') {
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button'; cancelBtn.className = 'm-cancel'; cancelBtn.textContent = 'Cancelar';
        cancelBtn.addEventListener('click', function () {
          cancelBtn.disabled = true;
          api('requests/' + r.id + '?client=' + encodeURIComponent(client), { method: 'DELETE' }).then(function (updated) {
            for (var i = 0; i < mine.length; i++) if (mine[i].id === r.id) {
              mine[i] = Object.assign({}, mine[i], updated, { state: 'rejected', reason: 'Cancelado por ti.' });
            }
            store.set('mine', mine); renderMine(); loadInfo();
            showToast('Pedido cancelado. Recuperaste tu cupo.');
          }).catch(function (err) {
            cancelBtn.disabled = false;
            showToast(err.message || 'No se pudo cancelar.');
          });
        });
        actions.appendChild(cancelBtn);
      }
      tx.appendChild(actions);
      if (r.state === 'rejected' && r.reason) tx.appendChild(text('p', 'm-reason', r.reason));
      li.appendChild(tx); list.appendChild(li);
      if ((r.state === 'queued' || r.state === 'playing') && !grevSeen[r.id]) {
        grevSeen[r.id] = true;
        onTrackAccepted();
      }
    });
  }
  function refreshMine() {
    mine.filter(function (r) { return r.state !== 'played' && r.state !== 'rejected'; }).forEach(function (r) {
      api('requests/' + r.id + '?client=' + client).then(function (v) {
        for (var i = 0; i < mine.length; i++) if (mine[i].id === v.id) {
          mine[i] = Object.assign({}, mine[i], v, { position: typeof v.position === 'number' ? v.position : null, ahead: typeof v.ahead === 'number' ? v.ahead : null, thumbnailUrl: v.thumbnailUrl || mine[i].thumbnailUrl, title: v.title || mine[i].title });
        }
        store.set('mine', mine); renderMine();
      }).catch(function (err) {
        if (err.status === 404) { mine = mine.filter(function (x) { return x.id !== r.id; }); store.set('mine', mine); renderMine(); }
      });
    });
  }

  // ---- promo popup: the venue's flyer or promo card, once per browser session
  var promoEl = $('promo'), promoFrom = null;
  var PROMO_BADGE = { '2x1': '2x1', percent: 'Descuento', coupon: 'Cupón', happyhour: 'Happy hour', text: 'Promo' };
  function sessionGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionSet(k) { try { sessionStorage.setItem(k, '1'); } catch (e) {} }
  function openPromo(seenKey, label) {
    sessionSet(seenKey);
    promoFrom = document.activeElement;
    promoEl.setAttribute('aria-label', label || 'Promoción del local');
    show(promoEl, true);
    $('promo-close').focus();
  }
  function closePromo() {
    if (promoEl.hidden) return;
    show(promoEl, false);
    if (promoFrom && promoFrom.focus) { try { promoFrom.focus(); } catch (e) {} }
    promoFrom = null;
    if (grevWaitingPromo) {
      grevWaitingPromo = false;
      if (grevTimer) clearTimeout(grevTimer);
      grevTimer = setTimeout(tryOpenGrev, 300);
    }
  }
  function maybePromo(p) {
    if (!p || typeof p !== 'object' || !promoEl.hidden || !grevEl.hidden) return;
    if (p.kind === 'flyer') {
      if (typeof p.id !== 'string' || !/^[a-z0-9]{6,24}$/.test(p.id)) return;
      var fk = 'proyecta.promo.' + p.id;
      if (sessionGet(fk)) return;
      var img = $('promo-img');
      img.onload = function () {
        img.onload = null; show($('promo-body'), false); show(img, true);
        openPromo(fk, typeof p.title === 'string' && p.title ? p.title : 'Promoción del local');
      };
      img.onerror = function () { img.onerror = null; };
      img.alt = typeof p.title === 'string' ? p.title.slice(0, 60) : 'Promoción del local';
      img.src = API + 'promo/' + p.id + '.jpg' + (key ? '?k=' + encodeURIComponent(key) : '');
    } else if (p.kind === 'card' && typeof p.title === 'string' && p.title) {
      var ck = 'proyecta.promo.' + p.title + '|' + (p.detail || '');
      if (sessionGet(ck)) return;
      var card = promoEl.querySelector('.promo-card');
      if (validColor(p.accent)) card.style.setProperty('--promo-accent', p.accent); else card.style.removeProperty('--promo-accent');
      $('promo-badge').textContent = PROMO_BADGE[p.type] || 'Promo';
      $('promo-title').textContent = p.title;
      $('promo-detail').textContent = typeof p.detail === 'string' ? p.detail : '';
      show($('promo-detail'), Boolean(p.detail));
      $('promo-code').textContent = typeof p.code === 'string' ? p.code : '';
      show($('promo-code-wrap'), Boolean(p.code));
      var until = '';
      if (typeof p.until === 'string' && !isNaN(Date.parse(p.until))) {
        until = 'Válida hasta el ' + new Date(p.until).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' });
      }
      $('promo-until').textContent = until;
      show($('promo-img'), false); show($('promo-body'), true);
      openPromo(ck, p.title);
    }
  }
  $('promo-close').addEventListener('click', closePromo);
  $('promo-ok').addEventListener('click', closePromo);
  promoEl.addEventListener('click', function (e) { if (e.target === promoEl) closePromo(); });
  document.addEventListener('keydown', function (e) {
    if (promoEl.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closePromo(); return; }
    if (e.key === 'Tab') {
      var items = [$('promo-close'), $('promo-ok')];
      var i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
    }
  });
  // ---- Google review popup: shown 1.5s after a request becomes queued/playing, with 30d/180d cooldown
  var grevEl = $('grev'), grevFrom = null, grevTimer = null, grevAccepted = false, grevWaitingPromo = false, grevShown = false, grevSeen = {};
  var GREV_DAY_MS = 86400000;
  var GREV_GOOGLE_DOMAIN = /^(?:[a-z0-9-]+\.)?google\.(?:com|net|org|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;
  function validGrevUrl(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim();
    if (!s || s.length > 500) return null;
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
      var h = u.hostname.toLowerCase();
      if (h === 'g.page' || h === 'search.google.com' || h === 'maps.app.goo.gl') return u.toString();
      if (!GREV_GOOGLE_DOMAIN.test(h)) return null;
      if (u.pathname.indexOf('/maps') === 0 || u.pathname.indexOf('/search') === 0 || (h.indexOf('maps.google.') === 0 && u.pathname === '/')) return u.toString();
      return null;
    } catch (e) { return null; }
  }
  function onTrackAccepted() {
    if (grevShown || grevAccepted) return;
    grevAccepted = true;
    if (grevTimer) clearTimeout(grevTimer);
    grevTimer = setTimeout(tryOpenGrev, 1500);
  }
  function maybePendingGrev() {
    if (grevAccepted && !grevShown && !grevTimer && grevEl.hidden) tryOpenGrev();
  }
  function tryOpenGrev() {
    grevTimer = null;
    if (grevShown || !grevEl.hidden) return;
    var until = store.get('grevUntil', 0);
    if (typeof until === 'number' && until > Date.now()) return;
    if (!latestInfo) return;
    var gr = latestInfo.googleReview;
    if (!gr || typeof gr !== 'object') return;
    var safeUrl = validGrevUrl(gr.url);
    if (!safeUrl) return;
    if (!promoEl.hidden) { grevWaitingPromo = true; return; }
    grevShown = true; grevWaitingPromo = false;
    var vname = (typeof gr.venueName === 'string' && gr.venueName) || (typeof latestInfo.venueName === 'string' ? latestInfo.venueName : '');
    var vEl = $('grev-venue'); vEl.textContent = vname; show(vEl, Boolean(vname));
    $('grev-msg').textContent = (typeof gr.message === 'string' && gr.message) || '\\u00bfLa est\\u00e1s pasando bien? D\\u00e9janos 5 estrellas en Google.';
    $('grev-go').setAttribute('href', safeUrl);
    grevFrom = document.activeElement;
    show(grevEl, true);
    $('grev-go').focus();
  }
  function closeGrev(days) {
    if (days) store.set('grevUntil', Date.now() + days * GREV_DAY_MS);
    if (grevEl.hidden) return;
    show(grevEl, false);
    if (grevFrom && grevFrom.focus) { try { grevFrom.focus(); } catch (e) {} }
    grevFrom = null;
  }
  $('grev-go').addEventListener('click', function () { closeGrev(180); });
  $('grev-done').addEventListener('click', function () { closeGrev(180); });
  $('grev-later').addEventListener('click', function () { closeGrev(30); });
  $('grev-close').addEventListener('click', function () { closeGrev(30); });
  grevEl.addEventListener('click', function (e) { if (e.target === grevEl) closeGrev(30); });
  document.addEventListener('keydown', function (e) {
    if (grevEl.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeGrev(30); return; }
    if (e.key === 'Tab') {
      var items = [$('grev-close'), $('grev-go'), $('grev-done'), $('grev-later')];
      var i = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
    }
  });
  // ---- karaoke (turnos, reacciones y votos; todo opcional según info.karaoke)
  var kInfo = null, singing = false, kVoteKey = '', kReactBuilt = false;
  var REACTIONS = [
    ['clap', '\\uD83D\\uDC4F', 'Aplauso'], ['fire', '\\uD83D\\uDD25', 'Fuego'], ['heart', '\\u2764\\uFE0F', 'Coraz\\u00f3n'], ['mic', '\\uD83C\\uDFA4', 'Micr\\u00f3fono'],
    ['hands', '\\uD83D\\uDE4C', 'Manos arriba'], ['star', '\\u2B50', 'Estrella'], ['party', '\\uD83C\\uDF89', 'Fiesta'], ['love', '\\uD83D\\uDE0D', 'Me encanta']
  ];
  function renderKaraoke(k) {
    kInfo = k && typeof k === 'object' ? k : null;
    show($('karaoke'), Boolean(kInfo));
    if (!kInfo) { singing = false; return; }
    if (kInfo.signup !== true) singing = false;
    show($('k-sing'), kInfo.signup === true && !singing);
    show($('k-sing-box'), singing);
    var now = $('k-now');
    var s = kInfo.singer;
    now.textContent = s && s.name ? 'Ahora canta: ' + s.name + (s.table ? ' \\u00b7 ' + tableLabel(s.table) : '') : '';
    show(now, Boolean(s && s.name));
    var reactDock = $('k-react-dock'), reactTray = $('k-react-tray'), reactFab = $('k-react-fab');
    if (kInfo.reactions === true && !kReactBuilt) {
      kReactBuilt = true;
      REACTIONS.forEach(function (r) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = r[1]; b.setAttribute('aria-label', r[2]);
        b.addEventListener('click', function () {
          b.disabled = true;
          b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
          setTimeout(function () { b.disabled = false; }, 2000);
          api('react', { method: 'POST', body: JSON.stringify({ client: client, id: r[0] }) })
            .catch(function (err) { showToast(err.message || 'No se pudo enviar la reacción.'); });
        });
        reactTray.appendChild(b);
      });
      reactFab.addEventListener('click', function () {
        var opening = reactTray.hidden;
        show(reactTray, opening);
        reactFab.setAttribute('aria-expanded', opening ? 'true' : 'false');
      });
      document.addEventListener('click', function (e) {
        if (!reactTray.hidden && !reactDock.contains(e.target)) {
          show(reactTray, false); reactFab.setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !reactTray.hidden) {
          show(reactTray, false); reactFab.setAttribute('aria-expanded', 'false'); reactFab.focus();
        }
      });
    }
    show(reactDock, kInfo.reactions === true);
    if (kInfo.reactions !== true) { show(reactTray, false); reactFab.setAttribute('aria-expanded', 'false'); }
    renderVote(kInfo.voting);
  }
  function renderVote(v) {
    var box = $('k-vote');
    if (!v || typeof v !== 'object' || (v.kind !== 'stars' && v.kind !== 'duel')) { show(box, false); return; }
    var id = v.kind + ':' + v.endsAt;
    show(box, true);
    if (box.getAttribute('data-id') === id) return;
    box.setAttribute('data-id', id);
    var done = $('k-vote-done'); done.textContent = ''; show(done, false);
    var opts = $('k-vote-opts'); opts.textContent = '';
    $('k-vote-title').textContent = v.kind === 'stars' ? '\\u00bfQu\\u00e9 tal estuvo? Punt\\u00faa de 1 a 5' : '\\u00bfQui\\u00e9n gana el duelo?';
    var already = store.get('voted', '') === id;
    var choices = v.kind === 'stars' ? [1, 2, 3, 4, 5] : ['a', 'b'];
    choices.forEach(function (c) {
      var b = document.createElement('button'); b.type = 'button';
      b.textContent = v.kind === 'stars' ? c + '\\u2605' : (c === 'a' ? v.a : v.b) || c.toUpperCase();
      b.disabled = already;
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(opts.children, function (x) { x.disabled = true; });
        api('vote', { method: 'POST', body: JSON.stringify({ client: client, kind: v.kind, value: c }) })
          .then(function () { store.set('voted', id); done.textContent = 'Gracias, tu voto qued\\u00f3.'; show(done, true); })
          .catch(function (err) { if (err.status === 409) { store.set('voted', id); done.textContent = 'Tu voto ya estaba registrado.'; show(done, true); } else { done.textContent = err.message; show(done, true); Array.prototype.forEach.call(opts.children, function (x) { x.disabled = false; }); } });
      });
      opts.appendChild(b);
    });
    if (already) { done.textContent = 'Tu voto ya estaba registrado.'; show(done, true); }
  }
  $('k-sing').addEventListener('click', function () {
    singing = true; $('k-name').value = (seat && seat.name ? seat.name : '').slice(0, 20);
    renderKaraoke(kInfo); $('k-name').focus();
  });
  $('k-sing-cancel').addEventListener('click', function () { singing = false; renderKaraoke(kInfo); });

  renderSeat();
  renderMine();
  loadInfo();
  refreshMine();
  setInterval(refreshMine, 6000);
  setInterval(loadInfo, 20000);
  setInterval(function () { if (kInfo) loadInfo(); }, 4000);
})();`;
