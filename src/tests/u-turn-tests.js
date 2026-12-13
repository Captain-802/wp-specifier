"use strict";

// The U post turned 180 degrees (owner, 13 Dec 2026: "a tick option so it will export
// it facing the other way ... it shall not change any geometry as will purely rotate
// 180 (mirror)"). For every U type and every U post: the plan shows the post (and,
// for the type with two stiffeners, the lines at the post) mirrored across the
// plate's centre line, nothing else changes; the STEP model turns the post the same
// way; L connections are not touched.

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
const W = context.window.Windpost, D = W.baseConnectionDetail, S = W.baseConnectionStep;
const plates = W.connectionsDatabase.basePlates.filter((p) => p.capacity_kNm != null);
const sections = (f) => (f === "L" ? W.lSectionDatabase : W.uSectionDatabase).sections;
const U = plates.filter((p) => p.family === "U"), Lp = plates.filter((p) => p.family === "L");
const json = (v) => JSON.stringify(v);

let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${passed}: ${name}`); }

// an entity mirrored across y = y0 (the same rule as the drawing service)
function mirrored(e, y0) {
  const f = (y) => 2 * y0 - y;
  const c = JSON.parse(json(e));
  if (c.t === "line") { c.y1 = f(c.y1); c.y2 = f(c.y2); }
  else if (c.t === "poly") c.pts = c.pts.map((q) => (q.b ? { ...q, y: f(q.y), b: -q.b } : { ...q, y: f(q.y) }));
  else if (c.t === "circle") c.y = f(c.y);
  else if (c.t === "text") { c.y = f(c.y); c.auto = null; }
  return c;
}
const strip = (e) => { const c = JSON.parse(json(e)); if (c.t === "text") c.auto = null; return c; };

let turnedCount = 0, changedEnts = 0;
check("every U type and post: only the post (and the lines at it) mirror, every dimension and the elevation stay", () => {
  U.forEach((p) => sections("U").forEach((s) => {
    const n = D.detail(p, s), t = D.detail(p, s, { turned: true });
    const what = `${p.code} ${s.name}`;
    assert.strictEqual(n.meta.turned, false, what);
    assert.strictEqual(t.meta.turned, true, what);
    // every dimension: same points, line, figure and figure place
    assert.strictEqual(json(t.dims), json(n.dims), `${what}: dimensions`);
    assert.strictEqual(t.ents.length, n.ents.length, what);
    const y0 = n.meta.planOrigin.y, half = Number(s.b_mm) / 2 + Number(p.stiffThk_mm);
    let changed = 0;
    n.ents.forEach((e, i) => {
      const f = t.ents[i];
      if (json(strip(e)) === json(strip(f))) return;
      changed += 1;
      // a changed entity is the normal one mirrored, and lies at the post in the plan
      assert.strictEqual(json(strip(f)), json(mirrored(e, y0)), `${what}: entity ${i} is not a mirror`);
      const ys = e.t === "line" ? [e.y1, e.y2] : e.t === "poly" ? e.pts.map((q) => q.y) : [e.y];
      ys.forEach((y) => assert.ok(Math.abs(y - y0) <= half + 1e-9, `${what}: entity ${i} away from the post`));
    });
    assert.ok(changed >= 1, `${what}: nothing turned`);
    changedEnts += changed;
    // the post outline: the web (the longest straight run across X) moves from the top
    // long edge side to the bottom one
    const webY = (m) => {
      const post = m.ents.find((e) => e.t === "poly" && e.pts.length === 12);
      let best = null;
      post.pts.forEach((q, i) => { const r = post.pts[(i + 1) % 12]; const len = Math.abs(r.x - q.x);
        if (Math.abs(r.y - q.y) < 1e-9 && (!best || len > best.len)) best = { len, y: q.y }; });
      return best.y - y0;
    };
    assert.ok(Math.abs(webY(n) - Number(s.b_mm) / 2) < 1e-9, `${what}: normal web`);
    assert.ok(Math.abs(webY(t) + Number(s.b_mm) / 2) < 1e-9, `${what}: turned web`);
    // no text or dimension figure touches anything more than in the normal drawing
    assert.deepStrictEqual(D.overlaps(t), D.overlaps(n), `${what}: overlaps`);
    turnedCount += 1;
  }));
  assert.strictEqual(turnedCount, U.length * sections("U").length);
});

check("L connections: the tick changes nothing", () => {
  Lp.forEach((p) => sections("L").forEach((s) => {
    assert.strictEqual(json(D.detail(p, s, { turned: true }).ents), json(D.detail(p, s).ents), `${p.code} ${s.name}`);
  }));
  D.setUTurned(true);
  try {
    const p = Lp[0], s = sections("L")[0];
    assert.strictEqual(json(D.detail(p, s).ents), json(D.detail(p, s, { turned: false }).ents));
    assert.strictEqual(S.forConnection(p, s).name, S.forConnection(p, s, { turned: false }).name);
  } finally { D.setUTurned(false); }
});

check("the page setting: drawings and STEP follow it, and it goes back", () => {
  const p = U[0], s = sections("U")[5];
  assert.strictEqual(D.uTurned(), false);
  D.setUTurned(true);
  try {
    assert.strictEqual(D.uTurned(), true);
    assert.strictEqual(json(D.detail(p, s).ents), json(D.detail(p, s, { turned: true }).ents));
    assert.ok(/turned\.step$/.test(S.forConnection(p, s).name), S.forConnection(p, s).name);
  } finally { D.setUTurned(false); }
  assert.strictEqual(json(D.detail(p, s).ents), json(D.detail(p, s, { turned: false }).ents));
  assert.ok(!/turned/.test(S.forConnection(p, s).name));
});

check("DXF: the turned drawing writes, and differs from the normal one only at the post", () => {
  U.forEach((p) => {
    const s = sections("U").find((q) => q.name === (p.code === "U-G" ? "UP 115x60x6" : "UP 95x60x6"));
    const a = D.toDxf(D.detail(p, s)), b = D.toDxf(D.detail(p, s, { turned: true }));
    assert.ok(b.includes("EOF"));
    assert.notStrictEqual(a, b, p.code);
    assert.strictEqual(a.split("\n").length, b.split("\n").length, `${p.code}: same entities`);
  });
});

let stepFiles = 0;
check("STEP, every U type and post: the post solid mirrored, the same volume and box, closed solids", () => {
  U.forEach((p) => sections("U").forEach((s) => {
    const n = S.forConnection(p, s), t = S.forConnection(p, s, { turned: true });
    const what = `${p.code} ${s.name}`;
    assert.ok(/turned\.step$/.test(t.name), what);
    const st = t.stats;
    assert.strictEqual(st.vertices - st.edges + st.faces - (st.loops - st.faces), 2 * (st.solids - st.genus), what);
    const vn = S.check(n.parts), vt = S.check(t.parts);
    vn.forEach((part, k) => part.solids.forEach((q, j) => assert.ok(Math.abs(q.volume - vt[k].solids[j].volume) < 1e-6 * q.volume, `${what} part ${k}`)));
    // only the post differs: its loop is the normal one mirrored (y -> -y)
    n.parts.forEach((part, k) => {
      if (part.role === "post") return;
      assert.strictEqual(json(t.parts[k].prisms), json(part.prisms), `${what} ${part.role}`);
    });
    const pts = (part) => part.prisms[0].outer.map((g) => g.a);
    const key = (q) => `${q[0].toFixed(6)},${q[1].toFixed(6)}`;
    const want = new Set(pts(n.parts[0]).map((q) => key([q[0], -q[1]])));
    const have = new Set(pts(t.parts[0]).map(key));
    assert.deepStrictEqual([...have].sort(), [...want].sort(), `${what}: post corners`);
    // the web is at -b/2 (plan) once turned
    const web = t.parts[0].prisms[0].outer.filter((g) => !g.arc && Math.abs(g.a[1] - g.b[1]) < 1e-9)
      .sort((x, y) => Math.abs(y.b[0] - y.a[0]) - Math.abs(x.b[0] - x.a[0]))[0];
    assert.ok(Math.abs(web.a[1] + Number(s.b_mm) / 2) < 1e-9, `${what}: web side`);
    stepFiles += 1;
  }));
});

// version 2: the export of every type for every post follows the tick
if (D.sheetSteps) {
  check("export of all U details follows the tick: the same entities and figures, the posts turned, the DXF writes", () => {
    const run = () => {
      const steps = D.sheetSteps([{ family: "U", title: "U POSTS", plates: U, sections: sections("U"), editedCodes: [] }]);
      let r = steps.next();
      while (!r.done) r = steps.next();
      return r.value;
    };
    const n = run();
    D.setUTurned(true);
    let t;
    try { t = run(); } finally { D.setUTurned(false); }
    assert.strictEqual(t.meta.count, U.length * sections("U").length);
    assert.strictEqual(t.ents.length, n.ents.length);
    assert.strictEqual(json(t.dims.map((d) => d.g && d.g.text && d.g.text.s)), json(n.dims.map((d) => d.g && d.g.text && d.g.text.s)));
    assert.notStrictEqual(json(t.ents), json(n.ents));
    assert.ok(D.toDxf(t).includes("EOF"));
  });
}

console.log(`${passed} U turn checks passed (${turnedCount} drawings, ${changedEnts} entities turned, ${stepFiles} STEP models).`);
