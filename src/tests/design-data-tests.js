"use strict";

// Editable design data (13 Sep 2026): one capacity per tie product as in the
// workbook's Ties sheet (level = weaker of inner and outer tie), editable
// design constants, anchors, bolt SKUs / quantities and the bolt each
// connection uses; edits persist, travel in the project JSON and are
// reported. The U blank is drawn on the workbook basis (2a + b).

const assert = require("assert");
const fs = require("fs");
const path = require("path");

globalThis.window = globalThis;
const root = path.resolve(__dirname, "..");
[
  "js/data/windpost-parameters.js",
  "js/data/tie-capacities.js",
  "js/config.js",
  "js/engines/fold-width-engine.js",
  "js/utils.js",
  "js/data/standard-section-heights.js",
  "js/data/u-section-database.js",
  "js/data/l-section-database.js",
  "js/data/du-section-database.js",
  "js/data/i-section-database.js",
  "js/data/connections-database.js",
  "js/data/standard-base-plate-types.js",
  "js/data/section-profiles.js",
  "js/engines/secant-modulus-engine.js",
  "js/engines/load-case-engine.js",
  "js/engines/tie-capacity-engine.js",
  "js/engines/result-selection-engine.js",
  "js/engines/windpost-calculation-engine.js",
  "js/engines/outer-tie-selection-engine.js",
  "js/engines/design-data-engine.js",
  "js/engines/automatic-selection-engine.js",
  "js/engines/connection-selection-engine.js",
  "js/services/design-report-service.js",
  "parked/js/services/cavity-wall-3d-engine.js",
  "parked/js/services/windpost-scene-mesh-engine.js",
  "parked/js/services/u-section-orthographic-service.js"
].forEach(file => require(path.join(root, file)));

const W = globalThis.Windpost;
const D = W.designData;
let passed = 0;
function check(name, fn) {
  D.reset();
  fn();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}
const WALL = { innerLeafThickness_mm: 100, cavityWidth_mm: 150, outerLeafThickness_mm: 100 };
const run = (type, extra) => W.automaticSelectionEngine.runDesign({
  type, supportCondition: "simplySupported", loadType: "udl", mode: "automatic",
  length_mm: 2670, requiredLoad_kN: 13, wall: WALL, ...extra
});
const conn = (type, section, headFixing, baseFixing, extra) => W.connectionSelectionEngine.select({
  type, supportCondition: "simplySupported", loadType: "udl", length_mm: 2670, section,
  finalCapacity_kN: 5, numberOfTies: 8, headFixing, baseFixing, ...extra
});
const u = name => W.uSectionDatabase.sections.find(s => s.name === name);

check("the U tie is one product: one name, one length, either leaf", () => {
  D.reset();
  const row = () => D.tieRows().find(t => t.name === "EDC25-U Tie-WP");
  assert(row(), "the U tie is in the tie table");
  assert.strictEqual(row().kind, "both", "it serves the inner leaf and, in a tight cavity, the outer");
  assert(!D.outerTieSizes().some(t => t.name === "EDC25-U Tie-WP"),
    "it is not one of the standard outer sizes: the engine offers it only where no EDC fits");

  // Its length is the design constant, so the two views cannot disagree.
  const constant = () => D.designSpec().find(d => d.key === "uTieActualLength_mm").current;
  assert.strictEqual(row().actual_mm, constant());
  assert(D.setDesign("uTieActualLength_mm", 90));
  assert.strictEqual(row().actual_mm, 90, "editing the constant moves the tie table");
  assert(D.setTieField("EDC25-U Tie-WP", "actual_mm", 88));
  assert.strictEqual(constant(), 88, "editing the tie table moves the constant");
  D.reset();
  assert.strictEqual(row().actual_mm, 84);

  // Nothing is lost from a project saved before the tie was renamed.
  D.restore({ tieCases: { "U tie": { L_SS: 1.4 } }, tieFields: { "U tie": { width_mm: 19 } } });
  assert.strictEqual(D.tieCase("EDC25-U Tie-WP", "L_SS"), 1.4, "an edit saved under the old name still applies");
  assert.strictEqual(row().width_mm, 19);
  // ... nor from one saved before the owner's "-WP" names (27 Nov 2026).
  D.restore({ tieCases: { "EDC25-U tie": { U_SS: 1.5 }, "EDC25-150": { L_SS: 2.1 } },
    tieFields: { "EDC25-200": { width_mm: 22 } }, tiesRemoved: ["EDC25-375"] });
  assert.strictEqual(D.tieCase("EDC25-U Tie-WP", "U_SS"), 1.5, "EDC25-U tie -> EDC25-U Tie-WP");
  assert.strictEqual(D.tieCase("EDC25-150-WP", "L_SS"), 2.1, "EDC25-150 -> EDC25-150-WP");
  assert.strictEqual(D.tieRows().find(t => t.name === "EDC25-200-WP").width_mm, 22);
  assert(!D.outerTieSizes().some(t => t.name === "EDC25-375-WP"), "a removal saved under the old name still applies");
  assert(D.tieRows().every(t => !/^EDC25-\d+$/.test(t.name) && t.name !== "EDC25-U tie"), "no old name is left");
  D.reset();
});

check("the minimum clear gap to the outer leaf is 15 mm", () => {
  assert.strictEqual(D.designSpec().find(d => d.key === "minimumOuterGap_mm").current, 15);
  const engine = W.outerTieSelectionEngine;
  const wall = n => ({ innerLeafThickness_mm: 100, cavityWidth_mm: n, outerLeafThickness_mm: 100 });
  // UP 85x60x4 sits 6 mm clear of the inner leaf, so a 106 mm cavity leaves
  // exactly 15 mm and a 105 mm cavity leaves 14.
  assert(engine.calculateWallAndTie(u("UP 85x60x4"), wall(106)).suitable);
  assert(!engine.calculateWallAndTie(u("UP 85x60x4"), wall(105)).suitable);
});

check("the Ties table is the owner's tie table: a level capacity per outer tie, post and case", () => {
  D.reset();
  const rows = D.tieRows();
  const outer = rows.filter(t => t.kind === "outer");
  assert.strictEqual(outer.length, 12);
  assert.deepStrictEqual(outer.map(t => t.name).slice(0, 3), ["EDC25-100-WP", "EDC25-125-WP", "EDC25-150-WP"]);
  const e150 = outer.find(t => t.name === "EDC25-150-WP");
  assert(e150.nominal_mm === 150 && e150.actual_mm === 158 && e150.width_mm === 21 && e150.thickness_mm === 1.2);
  assert(outer.find(t => t.name === "EDC25-350-WP").thickness_mm === 1.5);
  const uTie = rows.find(t => t.name === "EDC25-U Tie-WP");
  assert(uTie && uTie.kind === "both" && uTie.actual_mm === 84 && uTie.nominal_mm === 74,
    "the U tie is listed once, 74 nominal / 84 actual, serving either leaf");
  assert(rows.some(t => t.name === "Shear tie" && t.label === "Shear Tie"));

  // The photographed table (owner, 27 Nov 2026), every cell.
  const short = { U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427 };
  const long = { ...short, L_SS: 1.713, L_Cant: 1.713 };
  ["EDC25-U Tie-WP", "EDC25-100-WP", "EDC25-125-WP", "EDC25-150-WP", "EDC25-175-WP", "EDC25-200-WP", "EDC25-225-WP"].forEach(name =>
    Object.keys(short).forEach(k => assert.strictEqual(D.tieCase(name, k), short[k], `${name} ${k}`)));
  ["EDC25-250-WP", "EDC25-275-WP", "EDC25-300-WP", "EDC25-325-WP", "EDC25-350-WP", "EDC25-375-WP"].forEach(name =>
    Object.keys(long).forEach(k => assert.strictEqual(D.tieCase(name, k), long[k], `${name} ${k}`)));

  // The selected outer tie picks the row; the post and case pick the column.
  assert.strictEqual(D.levelCapacity("U", "EDC25-150-WP", "simplySupported", "udl"), 1.713);
  assert.strictEqual(D.levelCapacity("U", "EDC25-150-WP", "cantilever", "tipPointLoad"), 100, "a point load is not carried by the ties");
  assert.strictEqual(D.levelCapacity("L", "EDC25-225-WP", "simplySupported", "udl"), 2.42667, "a short tie on an L post");
  assert.strictEqual(D.levelCapacity("L", "EDC25-250-WP", "simplySupported", "udl"), 1.713, "a long tie on an L post is weaker");
  assert.strictEqual(D.levelCapacity("L", "EDC25-125-WP", "cantilever", "udl"), 2.427);
  assert.strictEqual(D.levelCapacity("L", "EDC25-U Tie-WP", "simplySupported", "udl"), 2.42667, "the U tie outside an L post");
  assert.strictEqual(D.levelCapacity("DU", "EDC25-200-WP", "simplySupported", "udl"), 3.427, "a DU level, two ties on each face");
  assert.strictEqual(D.levelCapacity("I", "None", "simplySupported", "udl"), 2.25, "an I post takes the shear tie");
  // No outer tie known (the wall does not fit): the lowest figure for the case.
  assert.strictEqual(D.levelCapacity("L", null, "simplySupported", "udl"), 1.713);
  assert.strictEqual(D.familyCapacity("DU", "simplySupported", "udl"), 3.427);
  assert.strictEqual(D.caseKey("L", "cantilever", "tipPointLoad"), "L_Point");
  assert(rows.every(t => !t.edited) && D.edits().count === 0);
});

check("with catalogue values the lightest suitable section is chosen (UP 110x60x4, 8.63 kg/m) and the calculation reports the tie strength it used", () => {
  const design = run("U");
  // 2670 mm, 13 kN, wall 100/150/100: UP 95x60x6 (11.07 kg/m) is the first
  // suitable row, UP 110x60x4 (8.63 kg/m, 14.09 kN) the lightest (owner,
  // 27 Nov 2026: pick the lightest).
  assert(design.valid && design.selected.section.name === "UP 110x60x4", design.message);
  assert.strictEqual(design.selectionRule, "lightest");
  assert.strictEqual(design.selected.weightPerMetre_kg.toFixed(2), "8.63");
  assert.strictEqual(design.selected.finalCapacity_kN.toFixed(4), "14.0900");
  assert.deepStrictEqual(design.alternatives.map(a => a.section.name), ["UP 115x60x4", "UP 100x60x5", "UP 105x60x5"],
    "the next three lightest suitable sections follow");
  // The 2 dp floor still applies: UP 95x60x6 is 13.969662... -> 13.96.
  const first = run("U", { mode: "manual", selectedSectionName: "UP 95x60x6" });
  assert.strictEqual(first.selected.finalCapacity_kN.toFixed(4), "13.9600", "the design value is rounded down to 2 dp");
  assert.strictEqual(design.selected.calculation.tieStrength, 1.713);
  assert.strictEqual(design.designDefaults.fy, 127.27);
  const l = run("L");
  assert(l.valid && l.selected.calculation.tieStrength === D.tieCase(l.selected.wall.outerTie, "L_SS"),
    "an L post takes its outer tie's L simply-supported figure");
  const du = run("DU", { requiredLoad_kN: 5 });
  assert(du.valid && du.selected.calculation.tieStrength === 3.427, "a DU level is 3.427 kN (two ties on each face)");
});

check("editing a cell of the tie table changes the posts that use that tie in that case only", () => {
  D.reset();
  const manual = { mode: "manual", selectedSectionName: "UP 95x60x6" };
  const before = run("U", manual);
  const outerTie = before.selected.wall.outerTie;
  assert(/^EDC25-\d+-WP$/.test(outerTie), outerTie);
  assert(D.setTieCase(outerTie, "U_SS", 1.0));
  const after = run("U", manual);
  assert.strictEqual(after.selected.wall.outerTie, outerTie);
  assert.strictEqual(after.selected.calculation.tieStrength, 1.0, "the edited cell is the level capacity");
  assert(after.selected.calculation.totalTiesCapacity < before.selected.calculation.totalTiesCapacity);
  assert(D.tieRows().find(t => t.name === outerTie).edited);
  assert.strictEqual(D.tieCase(outerTie, "U_Cant"), 1.713, "the other cases of that tie are unchanged");
  assert(D.edits().lines.some(line => line.includes(`${outerTie} U simply supported level 1.713 -> 1.000 kN`)), D.edits().lines.join(" | "));
  assert(!D.setTieCase(outerTie, "U_SS", 0) && !D.setTieCase(outerTie, "U_SS", "") && !D.setTieCase(outerTie, "X_SS", 2) && !D.setTieCase("no such tie", "U_SS", 2),
    "zero, blank, unknown case and unknown tie are refused");
  assert(D.setTieCase(outerTie, "U_SS", 1.713) && !D.tieRows().find(t => t.name === outerTie).edited, "typing the catalogue value clears the edit");
  // An I post only sees the shear tie.
  D.reset("ties");
  assert(D.setTieCapacity("Shear tie", 1.5));
  const i = W.automaticSelectionEngine.runDesign({ type: "I", supportCondition: "simplySupported", loadType: "udl", mode: "manual", length_mm: 2500, selectedSectionName: "I_90 X 8", wall: { innerLeafThickness_mm: 100, cavityWidth_mm: 100, outerLeafThickness_mm: 100 } });
  assert.strictEqual(i.selected.calculation.tieStrength, 1.5);
  assert(!D.setTieCapacity("EDC25-150-WP", 2) && !D.setTieCapacity("Shear tie", -1), "table ties have no single capacity; bad values are refused");
  assert(D.setTieCapacity("Shear tie", 2.25) && !D.tieRows().find(t => t.name === "Shear tie").edited, "typing the catalogue value clears the edit");
  // A tie added in the page starts with the longest tie's figures.
  assert(D.addTie({ name: "EDC25-400-WP", nominal_mm: 400, actual_mm: 408 }));
  assert.strictEqual(D.tieCase("EDC25-400-WP", "L_SS"), 1.713);
  assert(D.setTieCase("EDC25-400-WP", "L_SS", 1.6) && D.tieCase("EDC25-400-WP", "L_SS") === 1.6);
  const saved = D.serialize();
  D.reset();
  D.restore(saved);
  assert.strictEqual(D.tieCase("EDC25-400-WP", "L_SS"), 1.6, "an added tie's figures travel with the project");
  // A project from before the table held one capacity per EDC tie: dropped.
  D.restore({ ties: { "EDC25-150-WP": 2.6, "Shear tie": 2.0 } });
  assert.strictEqual(D.tieCase("EDC25-150-WP", "L_SS"), 2.42667);
  assert.strictEqual(D.tieCapacity("Shear tie"), 2.0);
  D.reset();
});

check("design constants are editable within bounds and the run reports the values it used", () => {
  const before = run("U");
  assert(D.setDesign("fy", 150));
  assert(!D.setDesign("fy", 0) && !D.setDesign("nope", 1), "out of range / unknown refused");
  const after = run("U");
  assert.strictEqual(after.designDefaults.fy, 150);
  assert(after.selected.calculation.safeLoadBendingMomentBased > before.selected.calculation.safeLoadBendingMomentBased, "bending capacity follows fy");
  assert(D.setDesign("standardTieSpacing", 300));
  assert(run("U").selected.calculation.numberOfTies < before.selected.calculation.numberOfTies, "fewer tie levels at 300 mm");
  assert(D.setDesign("apply10mmLimit", true) && D.designValues().apply10mmLimit === true);
  assert(D.designSpec().filter(d => d.edited).length === 3);
});

check("anchors: capacities are editable, rows can be added and removed, and the connection engine picks from the edited table", () => {
  const section = u("UP 90x60x4");
  const base = conn("U", section, "U POST TO TIMBER JOIST BB", "U POST TO CONCRETE TOP ", { baseBoltFamily: "RGM BOLTS" });
  assert(base.valid && /RG M10/.test(base.base.boltSku), "5 kN: RGM 10 (shear 9.2 kN) suffices");
  assert(D.setAnchor("KM10RES  RG M10 x 130 mm", { shear: 1.0 }));
  const weaker = conn("U", section, "U POST TO TIMBER JOIST BB", "U POST TO CONCRETE TOP ", { baseBoltFamily: "RGM BOLTS" });
  assert(/RG M12/.test(weaker.base.boltSku), `RGM 10 too weak now -> ${weaker.base.boltSku}`);
  assert(D.anchors().find(a => a.sku === "KM10RES  RG M10 x 130 mm").edited);
  assert(D.removeAnchor("KM12RES  RG M12 x 160 mm"));
  const noM12 = conn("U", section, "U POST TO TIMBER JOIST BB", "U POST TO CONCRETE TOP ", { baseBoltFamily: "RGM BOLTS" });
  assert(/RG M16/.test(noM12.base.boltSku), "RGM 12 removed -> RGM 16");
  assert(D.addAnchor({ family: "RGM", name: "RGM 20", sku: "KM20RES  RG M20 x 200 mm", shear: 30, tension: 15 }));
  assert(!D.addAnchor({ family: "RGM", name: "dup", sku: "KM20RES  RG M20 x 200 mm", shear: 1, tension: 1 }), "duplicate SKU refused");
  assert(D.anchors().some(a => a.sku === "KM20RES  RG M20 x 200 mm" && a.added));
  assert(D.edits().byArea.anchors === 3 && D.edits().lines.some(l => /RGM 20/.test(l)) && D.edits().lines.some(l => /removed/.test(l)));
});

check("bolt SKUs: quantities are editable (clearing the missing-count note), SKUs can be added, chosen for a connection and removed", () => {
  const section = u("UP 55x60x4");
  const before = conn("U", section, "U POST TO TIMBER JOIST BA", "U POST TO TIMBER JOIST TA");
  assert(before.base.boltCount === 0 && before.notes.length === 1, "catalogue: no KM12/100 quantity under U-B1A");
  assert(D.setBoltSku("KM12/100  M12X100 Set Screw", { counts: { "U-B1A": 2 } }));
  const fixed = conn("U", section, "U POST TO TIMBER JOIST BA", "U POST TO TIMBER JOIST TA");
  assert(fixed.base.boltCount === 2 && fixed.notes.length === 0, "quantity now listed");
  assert(D.boltSku("KM12/100  M12X100 Set Screw").edited);
  // a new bolt, used by U-B1A under the stainless family
  assert(D.addBoltSku({ sku: "KM12/120  M12X120 Set Screw", description: "Longer set screw for deep joists" }));
  assert(!D.addBoltSku({ sku: "KM12/120  M12X120 Set Screw" }), "duplicate refused");
  assert(D.setBoltSku("KM12/120  M12X120 Set Screw", { counts: { "U-B1A": 4 } }));
  assert(D.setConnectionBolt("U-B1A", "Stainless Steel Bolts", "KM12/120  M12X120 Set Screw"));
  const swapped = conn("U", section, "U POST TO TIMBER JOIST BA", "U POST TO TIMBER JOIST TA");
  assert.strictEqual(swapped.base.boltSku, "KM12/120  M12X120 Set Screw");
  assert.strictEqual(swapped.base.boltCount, 4);
  assert(D.boltCodes().includes("U-B1A") && D.boltCodes().includes("DU-T4") && D.boltCodes().includes("I-B1A"));
  assert(D.connectionBoltRows().find(c => c.code === "U-B1A").edited);
  // removing the new SKU leaves the connection pointing at an unknown SKU with count 0 and a note
  assert(D.removeBoltSku("KM12/120  M12X120 Set Screw"));
  const gone = conn("U", section, "U POST TO TIMBER JOIST BA", "U POST TO TIMBER JOIST TA");
  assert(gone.base.boltCount === 0 && gone.notes.length === 1);
  assert(D.removeBoltSku("KM12/30  M12X30 Set Screw") && !D.boltSkus().some(r => r.sku === "KM12/30  M12X30 Set Screw"));
  assert(D.edits().lines.some(l => /KM12\/30.*removed/.test(l)));
});

check("edits serialize, restore, reset and persist through a storage object", () => {
  D.setTieCase("EDC25-200-WP", "L_SS", 2.6);
  D.setDesign("e", 195);
  D.setAnchor("KM10FAZ  M10/30 x 126 mm", { tension: 5 });
  D.addBoltSku({ sku: "TEST-SKU", description: "test", counts: { "L-B1": 3 } });
  D.setConnectionBolt("L-B1", "Stainless Steel Bolts", "TEST-SKU");
  const saved = D.serialize();
  assert.strictEqual(D.edits().count, 5);
  D.reset();
  assert.strictEqual(D.edits().count, 0);
  assert(D.restore(saved));
  assert.strictEqual(D.edits().count, 5);
  assert.strictEqual(D.tieCase("EDC25-200-WP", "L_SS"), 2.6);
  assert.strictEqual(D.connectionBolt("L-B1", "Stainless Steel Bolts"), "TEST-SKU");
  assert(D.restore({ tieCases: { "EDC25-100-WP": { L_SS: "abc" }, "EDC25-125-WP": { L_SS: 9 } }, design: { fy: 99999 }, junk: 1 }));
  assert.strictEqual(D.edits().count, 1, "bad values dropped, good ones kept");
  D.reset("ties");
  assert.strictEqual(D.edits().count, 0);
  // storage
  const memory = {};
  const storage = { getItem: k => (k in memory ? memory[k] : null), setItem: (k, v) => { memory[k] = String(v); } };
  D.load(storage);
  D.setTieCase("EDC25-100-WP", "U_SS", 1.9);
  assert(JSON.parse(memory[D.STORAGE_KEY]).tieCases["EDC25-100-WP"].U_SS === 1.9, "written on change");
  D.reset();
  assert(D.load(storage) && D.edits().count === 0, "the reset was written too");
  memory[D.STORAGE_KEY] = JSON.stringify({ tieCases: { "EDC25-100-WP": { U_SS: 1.8 } } });
  assert(D.load(storage) && D.tieCase("EDC25-100-WP", "U_SS") === 1.8);
  assert(D.load(null) === false);
  D.load(storage); D.reset();
});

check("the report lists the edits and the pages carry the editor", () => {
  const plain = run("U", { mode: "manual", selectedSectionName: "UP 95x60x6" });
  D.setTieCase(plain.selected.wall.outerTie, "U_SS", 1.2);
  const design = run("U", { mode: "manual", selectedSectionName: "UP 95x60x6" });
  const connections = W.connectionSelectionEngine.select({ type: "U", supportCondition: "simplySupported", loadType: "udl", length_mm: 2670, section: design.selected.section, finalCapacity_kN: design.selected.finalCapacity_kN, numberOfTies: design.selected.calculation.numberOfTies, headFixing: "U POST TO TIMBER JOIST BB", baseFixing: "U POST TO TIMBER JOIST TB" });
  const report = W.designReportService.buildReport(design, connections);
  assert(report.includes("Design data edited for this calculation") && report.includes(`${plain.selected.wall.outerTie} U simply supported level 1.713 -&gt; 1.200 kN`), "edit line printed (HTML-escaped arrow)");
  assert(report.includes(`tie table [${plain.selected.wall.outerTie}, U simply supported]`), "the record names the table cell used");
  assert(report.includes("1.200 kN/level"), "the level capacity used is printed, not the catalogue one");
  assert(!report.includes("kN/tie"), "the figure is labelled per level, not per tie");
  D.reset();
  assert(!W.designReportService.buildReport(design, connections).includes("Design data edited"));
  const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const order = ["outer-tie-selection-engine.js", "design-data-engine.js", "automatic-selection-engine.js", "connection-selection-engine.js", "design-data-editor.js", "ui/app.js"].map(f => index.indexOf(f));
  assert(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), "script order: engine after the tie engine, before the selection engines; editor before the page");
  assert(index.includes('id="design-data-editor"') && index.includes('id="design-data-badge"'));
  const app = fs.readFileSync(path.join(root, "js/ui/app.js"), "utf8");
  assert(app.includes("initDesignData") && app.includes("designData.serialize()") && app.includes("designData.restore("));
  const detailing = fs.readFileSync(path.join(root, "parked/l-section-prototype.html"), "utf8");
  assert(detailing.indexOf("design-data-engine.js") > detailing.indexOf("connections-database.js"));
  const editor = fs.readFileSync(path.join(root, "js/ui/design-data-editor.js"), "utf8");
  assert(!/\son\w+="/.test(editor) && !editor.includes("eval("), "CSP-safe editor");
});

check("the U blank is drawn on the workbook basis: the drawn length equals the fold width shown (2a + b)", () => {
  const section = u("UP 90x60x4");
  const fold = W.foldWidth.describe(section);
  assert.strictEqual(fold.basis, "workbook");
  const out = W.uSectionOrthographic.generate(section, 2670, {});
  const drawn = Number(out.svg.match(/data-blank-length-mm="([\d.]+)"/)[1]);
  assert.strictEqual(Math.round(drawn * 100) / 100, fold.value_mm, `${drawn} vs ${fold.value_mm}`);
  assert(out.svg.includes(`FOLD WIDTH ${fold.value_mm} mm`) || out.svg.includes(`FOLD WIDTH ${fold.value_mm.toFixed(2)} mm`));
  assert.strictEqual(fold.value_mm, 223.62);
  // a == b: both bases agree
  const square = u("UP 60x60x4");
  const sq = W.uSectionOrthographic.generate(square, 2670, {});
  assert.strictEqual(Math.round(Number(sq.svg.match(/data-blank-length-mm="([\d.]+)"/)[1]) * 100) / 100, W.foldWidth.describe(square).value_mm);
});

check("the report's outer embedment line prints the notch + tail the wall engine used, edited or not", () => {
  D.reset();
  const plain = run("U");
  const before = W.designReportService.buildReport(plain);
  assert(before.includes(`${plain.selected.wall.actualTieLength_mm} − 18.77 − `), "catalogue notch + tail = 18.77");
  assert(D.setDesign("tieTailBeyondNotch_mm", 12.4), "tail edited");
  const design = run("U");
  const html = W.designReportService.buildReport(design);
  assert(Math.abs(design.selected.wall.tieConnectionLength_mm - 20) < 1e-9, "7.6 + 12.4 = 20");
  // (the U tie's inner-leaf line, 84 − 18.77 = 65.23, comes from its own
  // embedment constant and is not the slot allowance)
  assert(html.includes(" − 20.00 − ") && !html.includes(" − 18.77 − "), "the edited 20.00 mm is printed, not 18.77");
  D.reset();
});

check("a DU level in the report is the tie table's 3.427 kN, and the tie capacity is levels x 3.427", () => {
  D.reset();
  const design = run("DU", { requiredLoad_kN: 5 });
  const c = design.selected.calculation;
  assert.strictEqual(c.tieStrength, 3.427);
  assert(Math.abs(c.totalTiesCapacity - c.numberOfTies * 3.427) < 1e-9);
  const html = W.designReportService.buildReport(design);
  assert(html.includes("3.427 kN/level") && html.includes("DU simply supported]"));
});

console.log(`\n${passed} design-data checks passed.`);
