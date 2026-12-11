/* Shared map view of the hive and banner-network pages: isometric map (game / KSMapper orientation),
   themes, the fixed map painted once per theme, zone and no-build lines, view transforms, labels,
   zoom controls. A plain script sharing the page's global scope: load it before page.js.
   The page assigns world (Hive.buildWorld) and smap (static_map.json), and defines draw(). */
"use strict";
const M = 1200;
let world = null, base = null, smap = null;
const view = { cu: 600, cv: 600, s: 0.6 };   // centre in game coordinates, CSS px per tile
const cv = document.getElementById("map"), g = cv.getContext("2d");
const C45 = Math.SQRT1_2;

// game zones, outermost first (game coordinates, inclusive)
// zone names and squares from hive.js (Hive.ZONES), drawn in this order (inner ones over outer)
const ZONES = [["Plains", "plains"], ["Fertile", "fertile"], ["Ruins", "ruins"], ["Forbidden", "forbidden"]].map(([name, k]) => ({ name, r: Hive.ZONES[k] }));
const zoneAt = (x, y) => { let z = "Badlands"; for (const q of ZONES) if (x >= q.r[0] && x <= q.r[2] && y >= q.r[1] && y <= q.r[3]) z = q.name; return z; };
// map themes: mid-tone ground, or a dark one (KSMapper-like); the choice is kept in this browser
const THEMES = {
  light: {
    zone: { Badlands: [181, 182, 156], Plains: [158, 174, 134], Fertile: [134, 160, 114], Ruins: [172, 152, 124], Forbidden: [160, 128, 128] },
    terrain: { 1: [112, 102, 90], 2: [96, 132, 170], 3: [96, 132, 170], 4: [110, 140, 96] },
    node: { bread: [222, 186, 70], wood: [52, 110, 48], stone: [204, 204, 204], iron: [150, 80, 50] },
    zoneLine: { Plains: "rgba(25,55,20,.75)", Fertile: "rgba(15,45,12,.85)", Ruins: "rgba(90,55,20,.85)", Forbidden: "rgba(110,20,30,.9)" },
    text: "rgba(22,26,30,.92)", soft: "rgba(20,25,30,.85)", grid: "rgba(0,0,0,.12)", void: "#0b0d10",
  },
  dark: {
    zone: { Badlands: [44, 56, 40], Plains: [36, 64, 34], Fertile: [26, 58, 28], Ruins: [72, 52, 32], Forbidden: [74, 26, 34] },
    terrain: { 1: [86, 78, 70], 2: [38, 70, 108], 3: [38, 70, 108], 4: [40, 72, 40] },
    node: { bread: [206, 168, 56], wood: [96, 168, 84], stone: [168, 168, 168], iron: [176, 98, 62] },
    zoneLine: { Plains: "rgba(170,215,150,.55)", Fertile: "rgba(150,220,140,.6)", Ruins: "rgba(220,170,110,.7)", Forbidden: "rgba(230,110,120,.8)" },
    text: "rgba(222,226,230,.9)", soft: "rgba(214,220,226,.85)", grid: "rgba(255,255,255,.07)", void: "#07080a",
  },
};
// structures coloured by family, as in KSMapper (both levels of an outpost share the colour)
const STRUCT_COL = { "Builder's Guild": "#a04000", Armory: "#9a7d0a", "Scholar's": "#1a5276", Arsenal: "#880e4f", Forager: "#1e8449", Harvest: "#117a65", "Drill Camp": "#5d6d7e", Frontier: "#6e2c0c", Fortress: "#922b21", Sanctuary: "#6c3483" };
const structCol = (name) => STRUCT_COL[String(name || "").replace(/ \d+$/, "")] || "#922b21";
let theme = (() => { try { const t = localStorage.getItem("ksplanner-map-theme"); if (t === "light" || t === "dark") return t; } catch (e) {} return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; })();
const TH = () => THEMES[theme];
/* The fixed map (ground, lakes, mountains, nodes, structures) painted once per theme. */
function paintBase(sm) {
  const T = TH();
  base = base || document.createElement("canvas");
  base.width = M; base.height = M;
  const bg = base.getContext("2d");
  const img = bg.createImageData(M, M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    const t = world.terrain[y * M + x];
    const z = zoneAt(x, y);
    // 5 and up are structures' footprints and no-build zones (drawn with their own tint and outline)
    const c0 = t === 0 || t >= 5 ? T.zone[z] : (T.terrain[t] || T.zone[z]);
    let c = c0;
    // the castle (Ruins and the centre) is empty ground in the game: the decor and rocks in the data are left out
    if (z === "Ruins" || z === "Forbidden") c = T.zone[z];
    const o = (y * M + x) * 4;
    img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
  }
  for (const n of sm.nodes) {
    const c = T.node[n.type] || [90, 60, 40];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const o = ((n.y + dy) * M + n.x + dx) * 4;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2];
    }
  }
  bg.putImageData(img, 0, 0);
  for (const s of sm.structures) {
    const col = structCol(s.name);
    bg.fillStyle = col;
    bg.fillRect(s.x, s.y, s.size, s.size);
    const fx = Math.round(s.x + s.size / 2 - s.forbidden_zone / 2), fy = Math.round(s.y + s.size / 2 - s.forbidden_zone / 2);
    bg.fillStyle = col + (s.city_exempt ? "18" : "30");
    bg.fillRect(fx, fy, s.forbidden_zone, s.forbidden_zone);
  }
}
/* Zone borders and no-build zone outlines: thin lines on the tile edges, drawn each frame (world mode),
   so no row of tiles changes colour and it is clear which zone a tile is in. */
function drawMapLines() {
  const T = TH();
  for (const z of ZONES) rect(z.r[0], z.r[1], z.r[2] - z.r[0] + 1, z.r[3] - z.r[1] + 1, null, T.zoneLine[z.name], 1.5);
  if (!smap) return;
  for (const s of smap.structures) {
    const fx = Math.round(s.x + s.size / 2 - s.forbidden_zone / 2), fy = Math.round(s.y + s.size / 2 - s.forbidden_zone / 2);
    rect(fx, fy, s.forbidden_zone, s.forbidden_zone, null, structCol(s.name) + (s.city_exempt ? "90" : "e0"), 1.2);
  }
}
function setTheme(t) {
  theme = t;
  try { localStorage.setItem("ksplanner-map-theme", t); } catch (e) {}
  const b = document.getElementById("theme");
  if (b) b.textContent = t === "dark" ? "Light" : "Dark";
  if (world && smap) { paintBase(smap); draw(); }
}

// ---------------------------------------------------------------- view (isometric: +x up-right, +y up-left)
const dpr = () => window.devicePixelRatio || 1;
function mat() {
  const k = view.s * dpr();
  const a = k * C45, b = -k * C45, c = -k * C45, d = -k * C45;
  const e = cv.width / 2 - (a * view.cu + c * view.cv), f = cv.height / 2 - (b * view.cu + d * view.cv);
  return { a, b, c, d, e, f };
}
function toScreen(u, v) { const m = mat(); return [m.a * u + m.c * v + m.e, m.b * u + m.d * v + m.f]; }   // device px
function toWorld(px, py) {   // CSS px -> game coords
  const m = mat(), X = px * dpr() - m.e, Y = py * dpr() - m.f, det = m.a * m.d - m.b * m.c;
  return [(m.d * X - m.c * Y) / det, (-m.b * X + m.a * Y) / det];
}
function tileAt(px, py) { const [u, v] = toWorld(px, py); return [Math.floor(u), Math.floor(v)]; }
function worldMode() { const m = mat(); g.setTransform(m.a, m.b, m.c, m.d, m.e, m.f); }
function screenMode() { g.setTransform(1, 0, 0, 1, 0, 0); }
function rect(x, y, w, h, fill, stroke, lw) {
  if (fill) { g.fillStyle = fill; g.fillRect(x, y, w, h); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = (lw || 1.2) / view.s; g.strokeRect(x, y, w, h); }
}
function resize() {
  const r = cv.getBoundingClientRect();
  cv.width = Math.round(r.width * dpr()); cv.height = Math.round(r.height * dpr());
  draw();
}

// ---------------------------------------------------------------- labels (screen mode)
/* A tile's coordinates under it, from 8 px a tile; col overrides the theme's text colour. */
function coordAt(x, y, px, col) {
  if (px < 8 * dpr()) return;
  const [a, b] = toScreen(x, y);
  g.font = Math.round(Math.min(11 * dpr(), Math.max(8 * dpr(), px * 0.32))) + "px system-ui";
  g.textAlign = "center"; g.textBaseline = "top";
  g.fillStyle = col || TH().text;
  g.fillText(x + "," + y, a, b + 1 * dpr());
}
/* A name centred on a point: white with a shadow (on colour), or the theme's soft text colour. */
function nameAt(u, v, t, size, onColour = true) {
  const [a, b] = toScreen(u, v);
  g.font = "600 " + Math.round(size) + "px system-ui";
  g.textAlign = "center"; g.textBaseline = "middle";
  if (onColour) { g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 3 * dpr(); g.fillStyle = "#fff"; }
  else g.fillStyle = TH().soft;
  g.fillText(t, a, b);
  g.shadowBlur = 0; g.shadowColor = "transparent";
}

// ---------------------------------------------------------------- zoom and theme controls
function zoomAt(px, py, f) {
  const [u, v] = toWorld(px, py);
  view.s = Math.max(0.3, Math.min(40, view.s * f));
  const [u2, v2] = toWorld(px, py);
  view.cu += u - u2; view.cv += v - v2; draw();
}
cv.addEventListener("wheel", (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
document.getElementById("zin").onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.5); };
document.getElementById("zout").onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1 / 1.5); };
document.getElementById("theme").onclick = () => setTheme(theme === "dark" ? "light" : "dark");
document.getElementById("theme").textContent = theme === "dark" ? "Light" : "Dark";
