/** The page around the map. Its arrangement, colors and corners are those of OceanMeshStudio. */

export const STYLE = `
:root { --bg:#f5f5f7; --panel:#fafafb; --field:#fff; --band:#f0f0f3; --hover:#eef3f8; --pick:#dde9f4; --ink:#1d1d1f; --muted:#5f5f64;
  --accent:#1f5f8b; --line:#e2e2e6; --hair:#ebebee; --edge:#cfcfd5; --err:#b3261e; --errbg:#fbe9e7; --warn:#8a5a00; --warnbg:#fdf1dc;
  --ok:#1a7f37; --okbg:#e4f2e7; --before:#c8641b; --after:#1f6fb2; --r1:8px; --r2:12px; --r3:16px;
  --top:42px; --left:262px; --right:336px; --status:22px; }
* { box-sizing:border-box; }
html, body { margin:0; height:100%; font:13px/1.35 Arial, Helvetica, sans-serif; color:var(--ink); background:var(--bg); overflow:hidden; -webkit-text-size-adjust:100%; }
button, select, input { font:inherit; color:inherit; }
button { padding:3px 8px; border:1px solid var(--edge); background:var(--field); border-radius:var(--r1); cursor:pointer; white-space:nowrap; }
button:hover { background:var(--hover); } button:disabled { opacity:.5; cursor:default; }
button.primary { background:var(--accent); border-color:var(--accent); color:#fff; font-weight:bold; }
button:focus-visible, input:focus-visible, select:focus-visible, [tabindex]:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
select { border:1px solid var(--edge); border-radius:var(--r1); background:var(--field); padding:3px 5px; max-width:100%; }
.small { font-size:11.5px; color:var(--muted); } .grow { flex:1; min-width:0; } .row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.glass { background:rgba(250,250,252,.92); border:1px solid rgba(30,40,55,.16); border-radius:var(--r3); box-shadow:0 10px 30px rgba(20,30,45,.16), 0 1px 3px rgba(20,30,45,.12); -webkit-backdrop-filter:blur(14px); backdrop-filter:blur(14px); }
#top { position:absolute; inset:0 0 auto 0; height:var(--top); display:flex; align-items:center; gap:10px; padding:0 10px; border-bottom:1px solid var(--line); background:var(--field); white-space:nowrap; z-index:20; }
#brand { display:flex; align-items:center; gap:6px; } #logo svg { width:34px; height:34px; display:block; } #brand b { display:block; font-size:14px; line-height:1.05; } #brand small { font-size:10px; color:var(--muted); }
.seg { display:inline-flex; background:var(--band); border:1px solid var(--line); border-radius:10px; padding:2px; }
.seg button { border:1px solid transparent; background:none; color:var(--muted); padding:3px 9px; } .seg button.on { color:var(--accent); background:var(--field); box-shadow:0 1px 3px rgba(20,30,45,.18); font-weight:bold; }
#left, #right { position:absolute; top:var(--top); bottom:var(--status); overflow-y:auto; background:var(--panel); z-index:15; }
#left { left:0; width:var(--left); border-right:1px solid var(--line); } #right { right:0; width:var(--right); border-left:1px solid var(--line); padding-bottom:24px; }
#map { position:absolute; left:var(--left); right:var(--right); top:var(--top); bottom:var(--status); background:#ededeb; overflow:hidden; }
#map > canvas { position:absolute; inset:0; width:100%; height:100%; touch-action:none; cursor:grab; } #map > canvas:active { cursor:grabbing; }
body.noleft { --left:0px; } body.noleft #left { display:none; } body.noright { --right:0px; } body.noright #right { display:none; }
#status { position:absolute; inset:auto 0 0 0; height:var(--status); border-top:1px solid var(--line); background:var(--field); padding:3px 10px; color:var(--muted); font-size:12px; display:flex; gap:16px; white-space:nowrap; overflow:hidden; }
#status #message { margin-left:auto; color:var(--ink); overflow:hidden; text-overflow:ellipsis; }
.head { padding:12px 12px 6px; font-size:11.5px; font-weight:bold; letter-spacing:.04em; color:var(--muted); display:flex; align-items:center; }
.grp { border-top:1px solid var(--line); } .gh { display:flex; align-items:center; gap:6px; padding:8px 8px; cursor:pointer; user-select:none; }
.gh .tw { width:14px; text-align:center; color:var(--muted); transition:transform .15s; } .grp.shut .tw { transform:rotate(-90deg); } .grp.shut .gb { display:none; }
.gh .gd { color:var(--muted); font-size:11.5px; margin-left:auto; overflow:hidden; text-overflow:ellipsis; }
.lyr { display:flex; align-items:center; gap:6px; padding:5px 8px 5px 26px; border-top:1px solid var(--hair); min-height:28px; } .lyr .ln { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .lyr b.ln { cursor:pointer; }
.lyr.off .ln { color:var(--muted); text-decoration:line-through; } .lyr.cur { background:var(--pick); } .lyr input[type=range] { width:80px; }
.chip { width:12px; height:12px; border-radius:3px; border:1px solid rgba(0,0,0,.35); flex:none; } .dot { width:10px; height:10px; border-radius:50%; flex:none; border:1px solid rgba(0,0,0,.45); }
.good { background:#8fd19e; } .look { background:#f3c14b; } .doubtful { background:#d8483a; } .gone { background:#c9c9ce; }
.pad { padding:8px 12px; } .pad p { margin:0 0 8px; }
.trow { display:grid; grid-template-columns:18px 12px 1fr auto; gap:7px; align-items:start; padding:7px 10px; cursor:pointer; border-top:1px solid var(--hair); } .trow:hover { background:var(--hover); } .trow.cur { background:var(--pick); } .trow .dot { margin-top:3px; } .trow input { margin:2px 0 0; } .trow.off b { color:var(--muted); text-decoration:line-through; }
.trow .n { text-align:right; font-variant-numeric:tabular-nums; color:var(--muted); font-size:11.5px; }
table { border-collapse:collapse; width:100%; font-size:12px; font-variant-numeric:tabular-nums; } td, th { padding:3px 5px; text-align:right; border-top:1px solid var(--hair); font-weight:normal; } th { color:var(--muted); border-top:0; } td:first-child, th:first-child { text-align:left; }
.b { color:var(--before); } .a { color:var(--after); font-weight:bold; }
.box { border-radius:var(--r2); padding:8px 10px; margin:0 0 8px; } .box.ok { background:var(--okbg); color:var(--ok); } .box.no { background:var(--errbg); color:var(--err); } .box.mid { background:var(--warnbg); color:var(--warn); }
#time { position:absolute; left:12px; right:12px; bottom:10px; display:flex; align-items:center; gap:8px; padding:6px 10px; z-index:6; } #time input { flex:1; min-width:60px; accent-color:var(--accent); } #clock { font-variant-numeric:tabular-nums; font-weight:bold; white-space:nowrap; }
#plot { position:absolute; left:12px; right:12px; bottom:58px; height:min(330px, 56%); display:none; flex-direction:column; gap:4px; padding:8px 10px; z-index:7; } #plot.open { display:flex; } #plot.short { height:auto; max-height:min(330px, 56%); }
#plot .ph { display:flex; align-items:center; gap:8px; flex-wrap:wrap; } #plot .ph b { font-size:14px; } #plot canvas { flex:1; min-height:0; width:100%; background:var(--field); border-radius:var(--r2); cursor:pointer; } #plot .scroll { overflow:auto; }
#legend { position:absolute; left:12px; top:10px; padding:6px 10px; z-index:5; border-radius:var(--r2); font-size:11.5px; max-width:calc(100% - 24px); pointer-events:none; } #legend .sw { display:flex; } #legend .sw span { min-width:30px; padding-top:13px; font-size:10.5px; text-align:left; background:linear-gradient(var(--c),var(--c)) top/100% 11px no-repeat; }
#empty { position:absolute; inset:0; display:none; align-items:center; justify-content:center; z-index:8; pointer-events:none;  align-items:flex-end !important; padding-bottom:40px; } #empty > div { pointer-events:auto; max-width:360px; padding:18px 22px; text-align:center; } #empty.open { display:flex; }
#drop { position:fixed; inset:0; z-index:70; background:rgba(31,95,139,.28); display:none; align-items:center; justify-content:center; } #drop.open { display:flex; } #drop div { background:var(--field); border:2px dashed var(--accent); border-radius:var(--r3); padding:16px 26px; font-weight:bold; }
.narrowonly { display:none; }
@media (max-width:1180px) { :root { --left:226px; --right:290px; } #brand small { display:none; } }
@media (max-width:900px) {
  :root { --left:0px; --right:0px; } .narrowonly { display:inline-block; } .wideonly { display:none; }
  #top { gap:6px; padding:0 6px; } #brand b { display:none; } .seg button { padding:4px 6px; font-size:12px; } #logo svg { width:28px; height:28px; } #top > button { padding:5px 7px; font-size:12px; }
  #left, #right { width:min(320px, 88vw); box-shadow:0 0 30px rgba(20,30,45,.3); transition:transform .2s; z-index:30; } #left { transform:translateX(-110%); } #right { transform:translateX(110%); }
  body.showleft #left, body.showright #right { transform:none; } #status .wide { display:none; }
  button { padding:5px 9px; } #time { left:6px; right:6px; bottom:6px; } #plot { left:6px; right:6px; bottom:54px; height:min(320px, 62%); } #legend { left:6px; top:6px; }
}
@media (prefers-reduced-motion:reduce) { * { transition:none !important; } }
`;

export const BODY = `
<div id="top">
  <button id="menu" title="Show or hide the layers" aria-label="Show or hide the layers">&#9776;</button>
  <div id="brand"><span id="logo">LOGO</span><span><b>Cyclone Viewer</b><small>VERSION</small></span></div>
  <div class="seg" id="show" role="group" aria-label="Which wind field"><button data-v="before">Before</button><button data-v="after">After</button><button data-v="change" title="After less before">Change</button><button data-v="both" class="wideonly" title="Side by side">Both</button></div>
  <span class="grow"></span>
  <button id="open">Open&hellip;</button><input type="file" id="file" multiple hidden>
  <button id="panel" class="narrowonly" title="Observations and adjustment">Check</button>
</div>
<div id="left" aria-label="Layers"><div class="head">LAYERS</div><div id="layers"></div></div>
<div id="map"><canvas id="canvas" tabindex="0" aria-label="Map of the storm. Drag to turn the earth, scroll or pinch to zoom, click an observation for its time series"></canvas>
  <div id="legend" class="glass"></div>
  <div id="empty"><div class="glass"><p><b>No storm yet.</b></p><p><button id="openfirst" class="primary">Open files&hellip;</button></p><p class="small">A track, and with it buoys, airport reports, satellite winds and infrared images. Choose or drop several at once. Nothing leaves this computer.</p></div></div>
  <div id="plot" class="glass" role="region" aria-label="Time series"></div>
  <div id="time" class="glass"><button id="play" aria-label="Play">&#9654;</button><input type="range" id="slider" min="0" max="1" step="any" aria-label="Time"><select id="speed" aria-label="Speed" class="wideonly"><option>0.5</option><option selected>1</option><option>2</option><option>4</option></select><span id="clock"></span></div>
</div>
<div id="right"><div class="pad"><div class="seg" id="tabs" style="display:flex"><button data-v="check" style="flex:1">1&ensp;Check observations</button><button data-v="adjust" style="flex:1">2&ensp;Adjust track</button></div></div><div id="panelbody"></div></div>
<div id="status"><span id="where"></span><span id="here" class="wide"></span><span id="message" role="status"></span></div>
<div id="drop"><div>Drop to open</div></div>
`;
