"use strict";
// Writes the cantilever base connection details (elevation + plan) as DXF and
// SVG, and reports any figure that touches a line or another figure.
//   node tools/make-base-details.js <out folder> [CODE=SECTION ...]
// Without pairs: U-F with UP 95x60x6 and U-G with UP 115x60x6 (the owner's
// two worked details), then every U type with its band's lightest post.
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
global.window = global;
["js/data/windpost-parameters.js", "js/config.js", "js/data/u-section-database.js", "js/data/l-section-database.js",
 "js/data/connections-database.js", "js/services/base-connection-detail.js"].forEach((f) => require(path.join(root, f)));
const W = global.Windpost, D = W.baseConnectionDetail;
const out = process.argv[2] || path.join(root, "..", "_details");
fs.mkdirSync(out, { recursive: true });
const plates = W.connectionsDatabase.basePlates;
const sec = (name) => W.uSectionDatabase.sections.concat(W.lSectionDatabase.sections).find((s) => s.name === name);
let pairs = process.argv.slice(3).map((a) => a.split("="));
if (!pairs.length) pairs = [["U-F", "UP 95x60x6"], ["U-G", "UP 115x60x6"]];
let bad = 0;
pairs.forEach(([code, name]) => {
  const p = plates.find((q) => q.code === code), s = sec(name);
  if (!p || !s) { console.log(`skip ${code} ${name}`); return; }
  const m = D.detail(p, s);
  const file = `${code}_${name.replace(/[^A-Za-z0-9]+/g, "-")}`;
  fs.writeFileSync(path.join(out, file + ".dxf"), D.toDxf(m));
  fs.writeFileSync(path.join(out, file + ".svg"), D.toSvg(m));
  const o = D.overlaps(m);
  bad += o.length;
  console.log(`${file}: ${m.ents.length} entities, ${m.dims.length} dimensions, overlaps ${o.length}${o.length ? "\n   " + o.join("\n   ") : ""}`);
});
process.exitCode = bad ? 1 : 0;
