"use strict";

// The connection as a STEP (3D) model (owner, 11 Dec 2026): an AP214 assembly
// of closed solids - post, base plate with holes, stiffener(s), concrete -
// with the 2D details' geometry. The files were also opened in a CAD program
// (sizes, positions and volumes checked there, 11 Dec 2026).

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ console, window: {} });
context.window.window = context.window;
["js/data/windpost-parameters.js", "js/config.js", "js/data/u-section-database.js", "js/data/l-section-database.js",
 "js/data/connections-database.js", "js/services/base-connection-detail.js", "js/services/base-connection-step.js"]
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), context, { filename: f }));
const W = context.window.Windpost, S = W.baseConnectionStep;
const plates = W.connectionsDatabase.basePlates.filter((p) => p.capacity_kNm != null);
const sections = (f) => (f === "L" ? W.lSectionDatabase : W.uSectionDatabase).sections;
const near = (a, b, tol) => Math.abs(a - b) <= tol;

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${passed}: ${name}`); }

check("every type and post: four parts, closed solids, every edge shared by exactly two faces", () => {
  let files = 0;
  plates.forEach((p) => sections(p.family).forEach((s) => {
    const out = S.forConnection(p, s);
    const st = out.stats;
    assert.strictEqual(out.parts.length, 4);
    assert.deepStrictEqual(out.parts.map((q) => q.role).join(), "post,plate,stiffener,concrete");
    // Euler-Poincare for closed manifold shells: V - E + F - (L - F) = 2 (S - G)
    assert.strictEqual(st.vertices - st.edges + st.faces - (st.loops - st.faces), 2 * (st.solids - st.genus), `${p.code} ${s.name}`);
    const t = out.text;
    assert.strictEqual((t.match(/=EDGE_CURVE\(/g) || []).length, st.edges);
    assert.strictEqual((t.match(/=ORIENTED_EDGE\(/g) || []).length, 2 * st.edges, "each edge used by two faces");
    assert.strictEqual((t.match(/=MANIFOLD_SOLID_BREP\(/g) || []).length, st.solids);
    files += 1;
  }));
  assert.strictEqual(files, 7 * 40 + 6 * 52);
});

check("volumes as the hand formulas: plate less its holes, stiffener, post section, concrete", () => {
  const ug = plates.find((p) => p.code === "U-G"), lc = plates.find((p) => p.code === "L-C");
  const up = sections("U").find((s) => s.name === "UP 115x60x6"), lp = sections("L").find((s) => s.name === "LP 145x70x6");
  [[ug, up], [lc, lp]].forEach(([p, s]) => {
    const parts = S.parts(p, s);
    const vol = S.check(parts);
    const byRole = (r) => vol[parts.findIndex((q) => q.role === r)].solids;
    const B = p.plateWid_mm, R = p.plateLen_mm, tp = p.plateThk_mm, h = p.stiffH1_mm, ts = p.stiffThk_mm, a = s.a_mm;
    const x0 = p.family === "L" ? 90 - a - 6 : -(6 + a + 6);
    const holes = 2 * S.rowsOf(p).length;
    assert(near(byRole("plate")[0].volume, (R - x0) * B * tp - holes * Math.PI * 49 * tp, 1e-6), `${p.code} plate`);
    // stiffener: square end + flat + taper (trapezium), as the elevation
    const flat = p.stiffL1_mm || 50;
    const xs0 = p.family === "L" ? 90 - flat : (p.stiffeners === 2 ? -(6 + a) : -6);
    const xEnd = p.family === "L" ? 90 : -6 + flat;
    const area = (xEnd - xs0) * h + (R - xEnd) * h / 2;
    const st = byRole("stiffener");
    assert.strictEqual(st.length, p.stiffeners === 2 ? 2 : 1);
    st.forEach((q) => assert(near(q.volume, area * ts, 1e-6), `${p.code} stiffener`));
    // the post's section with its bend radii against the catalogue area
    const post = byRole("post")[0];
    assert(near(post.outerArea, s.crossSectionalArea_mm2, 0.01 * s.crossSectionalArea_mm2), `${s.name}: ${post.outerArea} vs ${s.crossSectionalArea_mm2}`);
    assert(near(post.volume, post.outerArea * 500, 1e-6));
    const beyond = p.family === "L" ? 180 : 15;
    assert(near(byRole("concrete")[0].volume, (R + beyond) * 150 * (B + 200), 1e-6));
  });
});

check("the file: ISO 10303-21, AP214 assembly, every reference defined, names and colours", () => {
  const p = plates.find((q) => q.code === "U-F"), s = sections("U").find((q) => q.name === "UP 95x60x6");
  const out = S.forConnection(p, s);
  const t = out.text;
  assert(t.startsWith("ISO-10303-21;\r\nHEADER;") && t.trimEnd().endsWith("END-ISO-10303-21;"));
  assert(t.includes("FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'))"));
  // every entity its own record: an entity written inline (LINE(..., VECTOR(...)))
  // made the CAD import drop every edge (found in the import check)
  assert(!/[(,](VECTOR|LINE|DIRECTION|CARTESIAN_POINT|AXIS2_PLACEMENT_3D|CIRCLE|PLANE)\(/.test(t), "no inline entity instances");
  const defined = new Set((t.match(/^#\d+=/gm) || []).map((x) => x.slice(0, -1)));
  const used = new Set(t.match(/#\d+/g));
  used.forEach((r) => assert(defined.has(r), `${r} referenced but not defined`));
  assert.strictEqual(out.name, "U-F-UP-95x60x6-base-connection.step");
  ["U-F post UP 95x60x6", "U-F plate", "U-F stiffener", "U-F concrete"].forEach((n) => assert(t.includes(`PRODUCT('${n}','${n}'`), n));
  assert.strictEqual((t.match(/=NEXT_ASSEMBLY_USAGE_OCCURRENCE\(/g) || []).length, 4);
  assert.strictEqual((t.match(/=STYLED_ITEM\(/g) || []).length, 4);
  assert(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/.test(t), "millimetres");
  // a renamed type (version 2) carries its name
  const renamed = S.forConnection({ ...p, name: "UF-10" }, s);
  assert(renamed.name.startsWith("UF-10-") && renamed.text.includes("PRODUCT('UF-10 plate'"));
});

console.log(`\n${passed} STEP checks passed.`);
