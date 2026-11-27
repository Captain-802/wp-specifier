"use strict";

// Cantilever base connection details (owner, 27 Nov 2026): elevation + plan
// of each U connection type as the owner's U-F / U-G details, on the office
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
 "js/data/connections-database.js", "js/services/base-connection-detail.js"]
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), context, { filename: f }));
const W = context.window.Windpost, D = W.baseConnectionDetail;
const plate = (code) => W.connectionsDatabase.basePlates.find((p) => p.code === code);
const sec = (name) => W.uSectionDatabase.sections.find((s) => s.name === name);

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

check("every U type, small and large posts: no figure touches a line or another figure", () => {
  const cases = [["U-A", "UP 55x60x4"], ["U-A", "UP 95x60x6"], ["U-B", "UP 95x60x6"], ["U-C", "UP 95x60x6"], ["U-C", "UP 120x80x8"],
    ["U-D", "UP 95x60x6"], ["U-E", "UP 95x60x6"], ["U-F", "UP 95x60x6"], ["U-G", "UP 115x60x6"], ["U-G", "UP 120x80x8"]];
  cases.forEach(([code, name]) => {
    const o = D.overlaps(D.detail(plate(code), sec(name)));
    assert.strictEqual(o.length, 0, `${code} ${name}: ${o.join("; ")}`);
  });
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

check("L connections are not drawn yet (the owner's L detail is awaited)", () => {
  assert.throws(() => D.detail(plate("L-B"), W.uSectionDatabase.sections[0]), /only the U connections/);
});

check("the page draws the connection the selection chose: U types, not L or special design", () => {
  const conn = (type, sectionName, code, special) => ({
    supportCondition: "cantilever", type, loadType: "udl",
    base: { moment_kNm: 1, plate: special ? null : { ...plate(code) } }
  });
  // the selection engine is not loaded in this harness: stand in for its summary
  W.connectionSelectionEngine = { baseTypeSummary: (c) => (c.base.plate ? { name: c.base.plate.code, code: c.base.plate.code, special: false } : { name: "Special design", special: true }) };
  const u = D.forSelection(conn("U", "UP 95x60x6", "U-F"), sec("UP 95x60x6"));
  assert(u.ok && u.base.code === "U-F" && u.model.dims.length > 30);
  assert.strictEqual(D.forSelection(conn("U", "UP 95x60x6", "U-F"), sec("UP 95x60x6")).model, u.model, "the page and its record share one drawing");
  assert.strictEqual(D.forSelection(conn("L", "LP 150x70x6", "L-B"), W.lSectionDatabase ? W.lSectionDatabase.sections[0] : { type: "L", name: "LP" }).reason, "L");
  assert.strictEqual(D.forSelection(conn("U", "UP 95x60x6", null, true), sec("UP 95x60x6")).reason, "special");
  const svg = D.toSvg(u.model, { page: true });
  assert(svg.includes('width="100%"') && svg.includes("non-scaling-stroke") && !/ height="\d/.test(svg), "fills its container, lines stay crisp");
  const app = fs.readFileSync(path.join(root, "js/ui/app.js"), "utf8");
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert(app.includes("renderConnectionView(design, connections)") && index.includes('id="connection-view"') &&
    index.indexOf("base-connection-detail.js") > index.indexOf("connection-selection-engine.js"), "wired into the page");
});

console.log(`\n${passed} base-detail checks passed.`);
