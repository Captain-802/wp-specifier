"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const context = vm.createContext({ console, window: {} });
context.window.window = context.window;

[
  "js/data/windpost-parameters.js",
  "js/data/tie-capacities.js",
  "js/config.js",
  "js/engines/fold-width-engine.js",
  "js/utils.js",
  "js/data/standard-section-heights.js",
  "js/data/u-section-database.js",
  "js/data/l-section-database.js",
  "js/data/section-profiles.js",
  "js/engines/secant-modulus-engine.js",
  "js/engines/load-case-engine.js",
  "js/engines/tie-capacity-engine.js",
  "js/engines/result-selection-engine.js",
  "js/engines/windpost-calculation-engine.js",
  "js/engines/outer-tie-selection-engine.js",
  "js/engines/automatic-selection-engine.js"
].forEach((file) => vm.runInContext(
  fs.readFileSync(path.join(root, file), "utf8"),
  context,
  { filename: file }
));

const W = context.window.Windpost;
const failures = [];

function check(condition, message, detail) {
  if (!condition) failures.push({ message, detail });
}

// The current tie rules (owner, Oct-Nov 2026). The old photographed U-table
// (55 mm minimum embedment, 4 mm minimum gap) is scrapped.
//   - minimum clear gap between the post and the outer leaf: 15 mm
//   - minimum outer-leaf embedment: 50 mm
//   - the tie slot uses 7.6 notch + 11.17 tail = 18.77 mm of the actual length
//   - the EDC25-U tie (84 mm actual) is tried first, then EDC25-100 ... 375
//     (actual = nominal + 8), shortest that reaches
//   - a tie may not run past the back of the outer leaf
const SLOT_MM = 18.77;
const MIN_EMBED_MM = 50;
const MIN_GAP_MM = 15;
const U_TIE_MM = 84;

function wallFor(section, cavity, outerLeaf = 100, innerLeaf = 100) {
  return W.outerTieSelectionEngine.calculateWallAndTie(section, {
    innerLeafThickness_mm: innerLeaf,
    cavityWidth_mm: cavity,
    outerLeafThickness_mm: outerLeaf
  });
}
// A U post sits 6 mm clear of the inner leaf: gap = cavity - 6 - a.
const uAtGap = (gap, depth = 55, outerLeaf = 100) =>
  wallFor({ type: "U", a_mm: depth }, gap + 6 + depth, outerLeaf);

// Minimum gap: 15 mm is accepted, anything less is refused.
{
  const short = uAtGap(14.99);
  check(!short.suitable && /at least 15 mm/.test(short.reason), "a gap under 15 mm is refused", short);
  const exact = uAtGap(MIN_GAP_MM);
  check(exact.suitable && exact.outerTie === "EDC25-U Tie-WP" &&
    Math.abs(exact.outerEmbedment_mm - (U_TIE_MM - SLOT_MM - MIN_GAP_MM)) < 1e-6,
    "a 15 mm gap is accepted and takes the EDC25-U tie (50.23 mm embedment)", exact);
}

// The EDC25-U tie reaches up to gap = 84 - 18.77 - 50 = 15.23 mm.
{
  const limit = U_TIE_MM - SLOT_MM - MIN_EMBED_MM;
  const atLimit = uAtGap(limit);
  check(atLimit.suitable && atLimit.outerTie === "EDC25-U Tie-WP" &&
    Math.abs(atLimit.outerEmbedment_mm - MIN_EMBED_MM) < 1e-6,
    "the EDC25-U tie is used up to a 15.23 mm gap, embedded exactly 50 mm", atLimit);
  const past = uAtGap(limit + 0.01);
  check(past.suitable && past.outerTie === "EDC25-100-WP",
    "past 15.23 mm the EDC25-U tie cannot reach and EDC25-100 is used", past);
}

// Every EDC size is selected at the gap that embeds it exactly 50 mm, and
// 0.01 mm more gap moves to the next size (the longest is then refused).
const edc = W.outerTieSelectionEngine.TIE_LIST;
edc.forEach((tie, index) => {
  const gap = tie.actual_mm - SLOT_MM - MIN_EMBED_MM;
  const at = uAtGap(gap, 55, 400);
  check(at.suitable && at.outerTie === tie.name && Math.abs(at.outerEmbedment_mm - MIN_EMBED_MM) < 1e-6,
    "EDC size not selected at its 50 mm embedment boundary", { tie, gap, at });
  const beyond = uAtGap(gap + 0.01, 55, 400);
  const next = edc[index + 1];
  if (next) {
    check(beyond.suitable && beyond.outerTie === next.name,
      "0.01 mm more gap does not move to the next EDC size", { tie, next, beyond });
  } else {
    check(!beyond.suitable && /exceeds/.test(beyond.reason),
      "past the longest EDC the wall is refused", beyond);
  }
});

// A tie may not run past the back of the outer leaf.
{
  const thin = uAtGap(16, 55, 60); // EDC25-100 would embed 108 - 18.77 - 16 = 73.23 > 60
  check(!thin.suitable && /exceeds the 60.0 mm outer-leaf thickness/.test(thin.reason),
    "a tie longer than the outer leaf allows is refused", thin);
}

// Worked cells under the current rules (hand calculation in the comment).
const uCells = [
  // cavity, depth, tie, embedment      gap = cavity - 6 - a
  [100, 55, "EDC25-100-WP", 50.23],     // gap 39: needs 89 + 18.77 = 107.77 -> 108
  [150, 95, "EDC25-125-WP", 65.23],     // gap 49: needs 117.77 -> 133
  [150, 60, "EDC25-150-WP", 55.23],     // gap 84: needs 152.77 -> 158
  [200, 105, "EDC25-150-WP", 50.23],    // gap 89: needs 157.77 -> 158
  [300, 55, "EDC25-300-WP", 50.23],     // gap 239: needs 307.77 -> 308
  [121, 100, "EDC25-U Tie-WP", 50.23]   // gap 15: the U tie reaches
];
uCells.forEach(([cavity, depth, tie, embedment]) => {
  const r = wallFor({ type: "U", a_mm: depth }, cavity);
  check(r.suitable && r.outerTie === tie && Math.abs(r.outerEmbedment_mm - embedment) < 1e-6,
    "U wall cell differs from the hand calculation", { cavity, depth, tie, embedment, r });
});
// A U post 70 deep in a 90 cavity leaves 14 mm: refused.
check(!wallFor({ type: "U", a_mm: 70 }, 90).suitable, "U 70 in a 90 cavity (14 mm gap) is refused");

// L posts are built 90 mm into the inner leaf: gap = cavity - (a - 90).
const lCells = [
  { depth: 125, cavity: 90, tie: "EDC25-125-WP", embedment: 59.23, gap: 55 },   // needs 123.77 -> 133
  { depth: 160, cavity: 150, tie: "EDC25-150-WP", embedment: 59.23, gap: 80 },  // needs 148.77 -> 158
  { depth: 180, cavity: 250, tie: "EDC25-225-WP", embedment: 54.23, gap: 160 }, // needs 228.77 -> 233
  { depth: 200, cavity: 300, tie: "EDC25-275-WP", embedment: 74.23, gap: 190 }  // needs 258.77 -> 283
];
lCells.forEach(reference => {
  const result = wallFor({ type: "L", a_mm: reference.depth }, reference.cavity);
  check(
    result.suitable &&
      result.outerGap_mm === reference.gap &&
      result.outerTie === reference.tie &&
      Math.abs(result.outerEmbedment_mm - reference.embedment) < 1e-6,
    "L outer-tie placement or selection failed",
    { reference, result }
  );
});
check(!wallFor({ type: "L", a_mm: 125 }, 150, 100, 89).suitable,
  "an L post needs at least a 90 mm inner leaf");

// End-to-end automatic selections must report the tie calculated for the
// section that the structural selector actually chooses.
const automaticCases = [
  {
    input: {
      type: "U", supportCondition: "simplySupported", loadType: "udl",
      mode: "automatic", length_mm: 2500, requiredLoad_kN: 3,
      wall: { innerLeafThickness_mm: 100, cavityWidth_mm: 100, outerLeafThickness_mm: 100 }
    }
  },
  {
    input: {
      type: "L", supportCondition: "cantilever", loadType: "udl",
      mode: "automatic", length_mm: 1200, requiredLoad_kN: 5,
      wall: { innerLeafThickness_mm: 100, cavityWidth_mm: 150, outerLeafThickness_mm: 100 }
    }
  }
];

for (const testCase of automaticCases) {
  const design = W.automaticSelectionEngine.runDesign(testCase.input);
  check(design.valid, "end-to-end automatic selection failed", { input: testCase.input, design });
  if (design.valid) {
    const repeated = W.outerTieSelectionEngine.calculateWallAndTie(
      design.selected.section,
      testCase.input.wall
    );
    check(
      design.selected.wall.outerTie === repeated.outerTie &&
        design.selected.wall.outerEmbedment_mm === repeated.outerEmbedment_mm,
      "automatic result does not carry the selected section's tie result",
      { input: testCase.input, design, repeated }
    );
  }
}

if (failures.length) {
  console.error(`FAIL: ${failures.length} outer-tie checks failed.`);
  console.error(JSON.stringify(failures.slice(0, 20), null, 2));
  process.exit(1);
}

console.log(`PASS: 15 mm minimum gap, 50 mm minimum embedment and the 15.23 mm EDC25-U tie limit hold.`);
console.log(`PASS: all ${edc.length} EDC sizes select at their 50 mm embedment boundary.`);
console.log(`PASS: ${uCells.length} U and ${lCells.length} L wall cells match the hand calculation.`);
console.log(`PASS: ${automaticCases.length} complete automatic designs carry the correct selected outer tie.`);
