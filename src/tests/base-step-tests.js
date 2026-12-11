"use strict";

// The connection as a STEP (3D) model (owner, 11 Dec 2026): an AP214 assembly
// of closed solids - post, base plate with holes, stiffener(s), anchors (stud,
// washer, nut in every hole), concrete - with the 2D details' geometry. The files were also opened in a CAD program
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

check("every type and post: five parts, closed solids, every edge shared by exactly two faces", () => {
  let files = 0;
  plates.forEach((p) => sections(p.family).forEach((s) => {
    const out = S.forConnection(p, s);
    const st = out.stats;
    assert.strictEqual(out.parts.length, 5);
    assert.deepStrictEqual(out.parts.map((q) => q.role).join(), "post,plate,stiffener,anchors,concrete");
    // three solids (stud, washer, nut) in every hole
    assert.strictEqual(out.parts[3].prisms.length, 3 * 2 * S.rowsOf(p).length, `${p.code} anchors`);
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
    // anchors: stud pi d^2/4 x 160, washer annulus 24/12 x 2.5, hex nut 20 across flats
    // (area sqrt(3)/2 x 20^2) less the 12 bore, x 10: 21 277 mm3 a set
    const set = Math.PI * 36 * 160 + Math.PI * (144 - 36) * 2.5 + (Math.sqrt(3) / 2 * 400 - Math.PI * 36) * 10;
    const an = byRole("anchors");
    assert(near(set, 21277, 1));
    assert(near(an.reduce((t, q) => t + q.volume, 0), holes * set, 1e-6), `${p.code} anchors`);
  });
});

check("anchors where the holes are: centred on every hole, stud 160 long with 10 above the nut", () => {
  plates.forEach((p) => {
    const s = sections(p.family)[0];
    const an = S.parts(p, s).find((q) => q.role === "anchors");
    const Yb = p.plateWid_mm / 2 - p.boltEdge_mm;
    const want = [];
    S.rowsOf(p).forEach((x) => [Yb, -Yb].forEach((y) => want.push([x, y])));
    want.forEach(([x, y], i) => {
      const [stud, washer, nut] = an.prisms.slice(3 * i, 3 * i + 3);
      assert.strictEqual(stud.label, `stud ${i + 1}`);
      // every loop of the set centred on the hole
      [stud, washer, nut].forEach((q) => {
        const pts = q.outer.map((g) => g.a);
        const cx = pts.reduce((t, v) => t + v[0], 0) / pts.length, cy = pts.reduce((t, v) => t + v[1], 0) / pts.length;
        assert(near(cx, x, 1e-9) && near(cy, y, 1e-9), `${p.code} anchor ${i + 1}`);
      });
      // heights along Y (the plate top is 0): stud -137.5 .. 22.5, washer 0 .. 2.5, nut 2.5 .. 12.5
      assert.deepStrictEqual([stud.origin[1], stud.origin[1] + stud.depth], [22.5 - 160, 22.5]);
      assert.deepStrictEqual([washer.origin[1], washer.origin[1] + washer.depth], [0, 2.5]);
      assert.deepStrictEqual([nut.origin[1], nut.origin[1] + nut.depth], [2.5, 12.5]);
    });
  });
});

check("anchors clear of the post and the stiffener(s) on every type and post; the stud passes the hole", () => {
  const D = W.baseConnectionDetail, A = D.STD.anchor;
  assert(A.d < D.STD.hole && A.washerD > D.STD.hole + 4, "stud through the 14 hole, washer bearing round it");
  // the post's outline in plan as points (arcs sampled), and the distance from a point to it
  const outline = (q) => q.outer.flatMap((g) => {
    if (!g.arc) return [g.a];
    const r = Math.hypot(g.a[0] - g.c[0], g.a[1] - g.c[1]), a0 = Math.atan2(g.a[1] - g.c[1], g.a[0] - g.c[0]);
    let a1 = Math.atan2(g.b[1] - g.c[1], g.b[0] - g.c[0]);
    if (g.ccw) { while (a1 <= a0) a1 += 2 * Math.PI; } else { while (a1 >= a0) a1 -= 2 * Math.PI; }
    return Array.from({ length: 16 }, (_, k) => [g.c[0] + r * Math.cos(a0 + (a1 - a0) * k / 16), g.c[1] + r * Math.sin(a0 + (a1 - a0) * k / 16)]);
  });
  const segDist = (P, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(P[0] - a[0] - t * dx, P[1] - a[1] - t * dy);
  };
  const inside = (P, pts) => { let c = false; for (let k = 0, m = pts.length - 1; k < pts.length; m = k++) { const [xi, yi] = pts[k], [xj, yj] = pts[m]; if ((yi > P[1]) !== (yj > P[1]) && P[0] < (xj - xi) * (P[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  const reach = Math.max(A.washerD / 2, A.nutW / Math.sqrt(3));      // washer edge or nut corner
  let n = 0, least = Infinity;
  plates.forEach((p) => sections(p.family).forEach((s) => {
    const parts = S.parts(p, s);
    const pts = outline(parts[0].prisms[0]);
    // the stiffeners in plan: bands across plan y (= -Z)
    const bands = parts[2].prisms.map((q) => [-(q.origin[2] + q.depth), -q.origin[2]]);
    const Yb = p.plateWid_mm / 2 - p.boltEdge_mm;
    S.rowsOf(p).forEach((x) => [Yb, -Yb].forEach((y) => {
      const P = [x, y];
      assert(!inside(P, pts), `${p.code} ${s.name} anchor inside the post`);
      const d = Math.min(...pts.map((a, k) => segDist(P, a, pts[(k + 1) % pts.length])));
      least = Math.min(least, d);
      assert(d > reach, `${p.code} ${s.name} anchor at ${x}, ${y} on the post (${d.toFixed(1)})`);
      bands.forEach(([y0, y1]) => assert(y - reach >= y1 || y + reach <= y0, `${p.code} ${s.name} anchor on a stiffener`));
      n += 1;
    }));
  }));
  assert(n > 2000);
  console.log(`   ${n} anchors, nearest washer edge to a post ${(least - reach).toFixed(1)} mm`);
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
  ["U-F post UP 95x60x6", "U-F plate", "U-F stiffener", "U-F anchors", "U-F concrete"].forEach((n) => assert(t.includes(`PRODUCT('${n}','${n}'`), n));
  assert.strictEqual((t.match(/=NEXT_ASSEMBLY_USAGE_OCCURRENCE\(/g) || []).length, 5);
  // one colour per solid: post, plate, stiffener, 6 anchors x 3, concrete
  assert.strictEqual((t.match(/=STYLED_ITEM\(/g) || []).length, 4 + 18);
  ["U-F anchors stud 1", "U-F anchors washer 6", "U-F anchors nut 6"].forEach((n) => assert(t.includes(`MANIFOLD_SOLID_BREP('${n}'`), n));
  assert(/SI_UNIT\(\.MILLI\.,\.METRE\.\)/.test(t), "millimetres");
  // a renamed type (version 2) carries its name
  const renamed = S.forConnection({ ...p, name: "UF-10" }, s);
  assert(renamed.name.startsWith("UF-10-") && renamed.text.includes("PRODUCT('UF-10 plate'") && renamed.text.includes("PRODUCT('UF-10 anchors'"));
});

console.log(`\n${passed} STEP checks passed.`);
