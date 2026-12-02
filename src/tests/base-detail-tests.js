"use strict";

// Cantilever base connection details (owner, 27 Nov 2026): elevation + plan
// of each connection type as the owner's U-F / U-G / L-A details, on the office
// layers, every dimension a true DXF dimension, no figure touching a line or
// another figure.

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ console, window: {} });
context.window.window = context.window;
["js/data/windpost-parameters.js", "js/config.js", "js/data/u-section-database.js",
 "js/data/l-section-database.js", "js/data/connections-database.js", "js/services/base-connection-detail.js"]
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), context, { filename: f }));
const W = context.window.Windpost, D = W.baseConnectionDetail;
const plate = (code) => W.connectionsDatabase.basePlates.find((p) => p.code === code);
const sec = (name) => W.uSectionDatabase.sections.concat(W.lSectionDatabase.sections).find((s) => s.name === name);

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${passed}: ${name}`); }

const figures = (m) => m.dims.map((d) => d.g.text.s);
const count = (list, v) => list.filter((x) => x === v).length;

check("U-F with UP 95x60x6 carries every dimension of the owner's U-F detail", () => {
  const m = D.detail(plate("U-F"), sec("UP 95x60x6"));
  const f = figures(m);
  // elevation: 95, 6 (flange), 50, 128, 6 (rear), 10 (plate), 78 132 132 65, 107 407, 514
  // plan: 220 x2, 80 x2, 95, 6 x2, 60 (post), 60/45 bolt columns, 10 stiffener,
  //       132 132 65, 107 78 210 342 407 514
  ["95", "50", "128", "10", "78", "107", "407", "514", "220", "80", "210", "342", "65", "45"].forEach((v) => assert(f.includes(v), `figure ${v}`));
  assert.strictEqual(count(f, "132"), 4, "132 twice in each view");
  assert.strictEqual(count(f, "514"), 2);
  assert.strictEqual(count(f, "220"), 2, "220 on both sides of the plan");
  assert(count(f, "6") >= 4, "6: flange and rear in the elevation, rear and clearance in the plan");
  assert.strictEqual(JSON.stringify(m.meta.rows), "[78,210,342]");
  assert.strictEqual(m.meta.L0, 107, "6 + 95 + 6 left of the INSIDE LEAF line");
  assert.strictEqual(m.meta.Yb, 50, "bolts 60 from the long edges (45 from the stiffener face)");
});

check("U-G with UP 115x60x6 is the owner's U-G: 240 wide, bolts 40 from the edges, two stiffeners full length", () => {
  const m = D.detail(plate("U-G"), sec("UP 115x60x6"));
  const f = figures(m);
  ["115", "240", "90", "125", "563", "690", "218", "358", "498", "65"].forEach((v) => assert(f.includes(v), `figure ${v}`));
  assert.strictEqual(count(f, "140"), 6, "140 three times in each view");
  assert(count(f, "40") >= 6, "40: edge to bolt and bolt to stiffener at both columns");
  assert.strictEqual(m.meta.Yb, 80);
  assert(m.meta.two);
  // the two stiffeners in plan run from the post's rear face to the plate end
  const y0 = m.meta.planOrigin.y, xRear = -(6 + 115);
  const long = m.ents.filter((e) => e.t === "line" && e.layer === "STEEL" && Math.abs(e.y1 - e.y2) < 1e-9 &&
    Math.abs(e.x1 - xRear) < 1e-9 && Math.abs(e.x2 - 563) < 1e-9).map((e) => Math.round(e.y1 - y0));
  assert.strictEqual(JSON.stringify(long.sort((a, b) => a - b)), "[-40,40]", "stiffener faces at Y = +-40 (web back + 10, tips - 10)");
  // elevation: the post behind the near stiffener is hidden
  assert(m.ents.some((e) => e.t === "line" && e.lt === "HIDDEN"));
});

check("every U and L type with every post of its family: no figure touches a line or another figure", () => {
  let n = 0;
  W.connectionsDatabase.basePlates.filter((p) => Number.isFinite(p.capacity_kNm)).forEach((p) => {
    (p.family === "L" ? W.lSectionDatabase : W.uSectionDatabase).sections.forEach((s) => {
      const o = D.overlaps(D.detail(p, s));
      assert.strictEqual(o.length, 0, `${p.code} ${s.name}: ${o.join("; ")}`);
      n += 1;
    });
  });
  assert.strictEqual(n, 7 * 40 + 6 * 52, "7 U types x 40 U posts, 6 L types x 52 L posts (L-A removed, 2 Dec 2026)");
});

check("the overlap check catches a figure laid on a line", () => {
  const m = D.detail(plate("U-F"), sec("UP 95x60x6"));
  const post60 = m.dims.find((d) => d.vertical && d.g.text.s === "60" && Math.abs(d.at - 23) < 1e-9);
  post60.g = D.dimGeom(post60, m.meta.planOrigin.y);   // centred on the stiffener
  assert(D.overlaps(m).some((s) => s.includes("dimension 60")), "moved back onto the stiffener it is caught");
});

check("the DXF is AC1015 on the office layers, the dimensions are true dimensions in the details' style", () => {
  const m = D.detail(plate("U-F"), sec("UP 95x60x6"));
  const dxf = D.toDxf(m);
  assert(dxf.includes("\r\nAC1015\r\n"));
  ["STEEL", "5 FB", "DR-SEC", "Text", "TEXT2", "HATCH", "grid line", "Defpoints"].forEach((l) => assert(dxf.includes(`\r\n2\r\n${l}\r\n`), `layer ${l}`));
  assert.strictEqual((dxf.match(/\r\n0\r\nDIMENSION\r\n/g) || []).length, m.dims.length);
  assert(dxf.includes("\r\n2\r\nBASEPLATE\r\n") && dxf.includes("\r\n2\r\nSALEEM\r\n"), "both dimension styles");
  assert(dxf.includes("\r\n2\r\nDASHED\r\n") && dxf.includes("\r\n6\r\nDASHED\r\n"), "the INSIDE LEAF line is dashed");
  assert(dxf.includes("arial.ttf"));
  assert(dxf.trim().endsWith("EOF"));
  // every handle unique
  const handles = [];
  const lines = dxf.split("\r\n");
  for (let i = 0; i + 1 < lines.length; i += 2) if (lines[i] === "5" || lines[i] === "105") handles.push(lines[i + 1]);
  assert.strictEqual(new Set(handles).size, handles.length, "unique handles");
});

// The owner's L drawing was of the type then called L-A (LP 125x70x6). The
// type was removed on 2 Dec 2026 (L-B..L-G renamed L-A..L-F); its row is kept
// here so the drawing rules stay checked against the owner's own figures.
const OWNER_L_DRAWING = { family: "L", code: "L-A", capacity_kNm: 2.7, bolts: 4, anchor: "KM12RES  RG M12 x 160 mm", plateLen_mm: 233, plateThk_mm: 8, plateWid_mm: 200, stiffH1_mm: 75, stiffL1_mm: 50, stiffH2_mm: 75, stiffL2_mm: 143, stiffThk_mm: 8, firstRow_mm: 78, rowPitches_mm: [100], endEdge_mm: 55, stiffeners: 1, boltEdge_mm: 52 };
check("the owner's L drawing (old L-A, LP 125x70x6) is reproduced dimension for dimension", () => {
  const m = D.detail(OWNER_L_DRAWING, sec("LP 125x70x6"));
  const f = figures(m);
  // elevation: 125, 6 (leg), 50, 75, 6 (rear), 8 x2 (plate), 41 78 100 55
  // plan: 200 / 90 70 40 left, 6 6 under the leg, 50, 8 (stiffener), 52 44 52
  //       and 44 44 bolt columns, 96 96 / 200 right, 100 55, 41 78 178 233 274
  ["125", "75", "90", "70", "40", "178", "233", "274"].forEach((v) => assert(f.includes(v), `figure ${v}`));
  [["41", 2], ["78", 2], ["100", 2], ["55", 2], ["50", 2], ["200", 2], ["96", 2], ["52", 2], ["44", 3], ["8", 3], ["6", 4]]
    .forEach(([v, k]) => assert.strictEqual(count(f, v), k, `${v} x${k}`));
  assert.strictEqual(m.meta.L0, 41, "6 behind the short leg + 35 of the leg in the cavity");
  assert.strictEqual(m.meta.Yb, 48, "bolts 52 from the long edges (44 from the 8 stiffener)");
  assert.strictEqual(m.meta.embedment, 90, "the leg ends 90 inside the inner leaf");
  // plan: the stiffener's top face is the leg's inner face; it starts 50 short of the leg's end
  const y0 = m.meta.planOrigin.y;
  const st = m.ents.filter((e) => e.t === "line" && e.layer === "STEEL" && Math.abs(e.y1 - e.y2) < 1e-9 && Math.abs(e.x2 - 233) < 1e-9)
    .map((e) => [Math.round(e.x1), Math.round(e.y1 - y0)]);
  assert.strictEqual(JSON.stringify(st.sort((a, b) => a[1] - b[1])), "[[40,-4],[90,4]]");
  assert.throws(() => D.detail(plate("L-A"), sec("UP 95x60x6")), /for L posts/, "an L type is not drawn on a U post");
});

check("the page draws the connection the selection chose: U and L types, not special design", () => {
  const conn = (type, sectionName, code, special) => ({
    supportCondition: "cantilever", type, loadType: "udl",
    base: { moment_kNm: 1, plate: special ? null : { ...plate(code) } }
  });
  // the selection engine is not loaded in this harness: stand in for its summary
  W.connectionSelectionEngine = { baseTypeSummary: (c) => (c.base.plate ? { name: c.base.plate.code, code: c.base.plate.code, special: false } : { name: "Special design", special: true }) };
  const u = D.forSelection(conn("U", "UP 95x60x6", "U-F"), sec("UP 95x60x6"));
  assert(u.ok && u.base.code === "U-F" && u.model.dims.length > 30);
  assert.strictEqual(D.forSelection(conn("U", "UP 95x60x6", "U-F"), sec("UP 95x60x6")).model, u.model, "the page and its record share one drawing");
  const l = D.forSelection(conn("L", "LP 150x70x6", "L-B"), sec("LP 150x70x6"));
  assert(l.ok && l.base.code === "L-B" && l.model.meta.family === "L");
  assert.strictEqual(D.forSelection(conn("U", "UP 95x60x6", null, true), sec("UP 95x60x6")).reason, "special");
  const svg = D.toSvg(u.model, { page: true });
  assert(svg.includes('width="100%"') && svg.includes("non-scaling-stroke") && !/ height="\d/.test(svg), "fills its container, lines stay crisp");
  const app = fs.readFileSync(path.join(root, "js/ui/app.js"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert(app.includes("renderConnectionView(design, connections)") && index.includes('id="connection-view"') &&
    index.indexOf("base-connection-detail.js") > index.indexOf("connection-selection-engine.js"), "wired into the page");
});

check("bolt positions across the width are the owner's: edge / stiffener face", () => {
  // owner, 27 Nov 2026: U-A..U-D 51 (200 wide), U-E 61 / 45 (220), U-F 60, U-G 40,
  // L-A..L-C 52 / 44 (200), L-D..L-F 60 / 45 (220, 10 stiffener) - the L types
  // renamed 2 Dec 2026 (old L-A removed), each keeping its own figures
  const want = { "U-A": 51, "U-D": 51, "U-E": 61, "U-F": 60, "U-G": 40, "L-A": 52, "L-C": 52, "L-D": 60, "L-E": 60, "L-F": 60 };
  Object.entries(want).forEach(([code, edge]) => assert.strictEqual(plate(code).boltEdge_mm, edge, code));
  const ue = D.detail(plate("U-E"), sec("UP 95x60x6"));
  assert.strictEqual(ue.meta.Yb, 49);
  assert(figures(ue).includes("61") && figures(ue).includes("45"), "U-E: 61 from the edge, 45 from the stiffener");
  const le = D.detail(plate("L-D"), sec("LP 125x70x6"));
  assert.strictEqual(le.meta.Yb, 50);
  assert(figures(le).includes("60") && figures(le).includes("45"), "L-D: 60 from the edge, 45 from the stiffener");
});

console.log(`\n${passed} base-detail checks passed.`);
