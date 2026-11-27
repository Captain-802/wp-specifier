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
].forEach((file) => vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file }));

const W = context.window.Windpost;
const SEED = 18072026;
const AUTOMATIC_CASES = 1200;
const MANUAL_CASES = 400;
const EDC_LENGTHS = [100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375];
// The U tie: 84 mm actual, the one tie that can serve either leaf.
const U_TIE_ACTUAL = 84;

function mulberry32(seed) {
  return function random() {
    let value = seed += 0x6D2B79F5;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

const random = mulberry32(SEED);
const between = (minimum, maximum) => minimum + random() * (maximum - minimum);
const integer = (minimum, maximum) => Math.floor(between(minimum, maximum + 1));
const choose = (items) => items[Math.floor(random() * items.length)];
const round = (value, decimals = 3) => Number(value.toFixed(decimals));
const close = (a, b, tolerance = 1e-8) => Math.abs(Number(a) - Number(b)) <= tolerance * Math.max(1, Math.abs(Number(a)), Math.abs(Number(b)));

const failures = [];
function check(condition, message, data) {
  if (!condition) failures.push({ message, data });
}

function randomInput(type, supportCondition, loadType, mode = "automatic") {
  const innerLeaf = choose([80, 90, 100, 102.5, 125, 140, 215]);
  const outerLeaf = choose([80, 90, 100, 102.5, 125, 140, 215]);
  return {
    type,
    supportCondition,
    loadType,
    mode,
    length_mm: integer(800, 6500),
    requiredLoad_kN: mode === "automatic" ? round(between(0.2, 30), 3) : null,
    wall: {
      innerLeafThickness_mm: innerLeaf,
      cavityWidth_mm: integer(70, 420),
      outerLeafThickness_mm: outerLeaf
    }
  };
}

function independentWall(section, wall) {
  const inner = Number(wall.innerLeafThickness_mm);
  const cavity = Number(wall.cavityWidth_mm);
  const outer = Number(wall.outerLeafThickness_mm);
  let projection;
  let gap;

  if (section.type === "U") {
    projection = section.a_mm;
    gap = cavity - 6 - projection;
  } else {
    if (inner < 90) return { suitable: false, reason: "inner-leaf embedment" };
    projection = section.a_mm - 90;
    gap = cavity - projection;
  }

  // The post must leave at least the minimum clear gap to the outer leaf.
  if (projection < 0 || gap < 15) return { suitable: false, reason: "post fit", projection, gap };
  // Drawing geometry: actual tie = nominal + 8, slot connection consumes
  // 7.6 + 11.17 = 18.77 mm, minimum outer embedment 50 mm.
  const requiredProjection = gap + 50;
  const reaches = (actual) => actual - 18.77 + 1e-9 >= requiredProjection;
  const fits = (actual) => actual - 18.77 - gap <= outer + 1e-9;
  // The U tie is checked first: at 84 mm it projects 65.23 mm, so it reaches
  // a gap of 15.23 mm or less. The EDC sizes follow, shortest that reaches.
  const edc = EDC_LENGTHS.map((length) => ({ length, actual: length + 8 })).filter((t) => reaches(t.actual));
  const chosen = (reaches(U_TIE_ACTUAL) && fits(U_TIE_ACTUAL) ? { length: null, actual: U_TIE_ACTUAL } : null)
    || edc.find((t) => fits(t.actual))
    || edc[0];
  if (!chosen) return { suitable: false, reason: "tie length", projection, gap, requiredProjection };
  const embedment = chosen.actual - 18.77 - gap;
  if (embedment > outer) return { suitable: false, reason: "outer leaf", projection, gap, tieLength: chosen.length, embedment };
  return { suitable: true, projection, gap, tieLength: chosen.length, embedment };
}

// The owner's tie table (27 Nov 2026), written out independently: capacity
// of one tie level by post and case for the selected outer tie. Ties up to
// EDC25-225 (and the U tie, tieLength null) give an L post 2.42667 (SS) /
// 2.427 (cantilever UDL); EDC25-250 and longer 1.713. A U post is 1.713, a
// top point load 100 (ties do not govern).
function independentLevelKn(type, tieLength, supportCondition, loadType) {
  if (supportCondition === "cantilever" && loadType === "tipPointLoad") return 100;
  if (type === "U") return 1.713;
  const short = tieLength === null || tieLength <= 225;
  if (!short) return 1.713;
  return supportCondition === "cantilever" ? 2.427 : 2.42667;
}

function independentCalculation(section, input, wall) {
  const properties = W.sectionProfileEngine.getSectionProperties(section);
  const defaults = W.automaticSelectionEngine.DESIGN_DEFAULTS;
  // No tie known (the wall does not fit): the weakest figure of the case.
  const levelKn = wall && wall.suitable
    ? independentLevelKn(input.type, wall.tieLength, input.supportCondition, input.loadType)
    : independentLevelKn(input.type, 375, input.supportCondition, input.loadType);
  const calculation = W.windpostCalculationEngine.getCalculatedDesignValues({
    ...defaults,
    tieStrength: levelKn,
    length: input.length_mm,
    ixx: properties.ixx_mm4,
    zxx: properties.zxx_mm3,
    area: properties.crossSectionalArea_mm2,
    supportCondition: input.supportCondition,
    loadType: input.loadType
  });
  const expectedTieCount = input.supportCondition === "cantilever"
    ? Math.max(0, Math.floor((input.length_mm - 50) / 225))
    : Math.max(0, Math.floor((input.length_mm - 225) / 225));
  const expectedTieCapacity = expectedTieCount * levelKn;
  const governing = Math.min(
    calculation.ultimateLoadDeflectionBased,
    calculation.ultimateLoadBendingMomentBased,
    expectedTieCapacity
  );
  // The published figure is the governing value rounded DOWN to 2 dp, so the
  // post is never credited with capacity it does not have.
  const expectedFinalCapacity = Math.floor(governing * 100 + 1e-9) / 100;
  return { calculation, levelKn, expectedTieCount, expectedTieCapacity, expectedFinalCapacity };
}

function independentEvaluation(section, input) {
  const wall = independentWall(section, input.wall);
  const structural = independentCalculation(section, input, wall);
  return {
    section,
    wall,
    ...structural,
    suitable: wall.suitable && structural.expectedFinalCapacity + 1e-9 >= input.requiredLoad_kN
  };
}

// Post weight per metre, written out independently of the engines: the
// workbook fold lines (r = inner radius, k = 0.38) x t x density
// (80.2984 / 0.00981 kg/m3).
function independentKgPerMetre(section) {
  const { a_mm: a, b_mm: b, t_mm: t, innerRadius_mm: r } = section;
  const round2 = (v) => Math.round(v * 100) / 100;
  const blank = section.type === "L"
    ? round2(a + b - 2 * (r + t) + (Math.PI / 2) * (r + 0.38 * t))
    : round2(2 * a + b - 4 * (r + t) + Math.PI * (r + 0.38 * t));
  return blank * t * 1e-6 * (80.2984 / 0.00981);
}

// Automatic mode picks the LIGHTEST suitable section (owner, 27 Nov 2026);
// equal weights keep the catalogue order.
function lightestSuitable(evaluations) {
  return evaluations
    .map((item, index) => ({ item, index, kg: independentKgPerMetre(item.section) }))
    .filter(({ item }) => item.suitable)
    .sort((x, y) => (Math.abs(x.kg - y.kg) > 1e-9 ? x.kg - y.kg : x.index - y.index))
    .map(({ item }) => item)[0] || null;
}

const statistics = {
  automaticCases: 0,
  automaticSuitable: 0,
  automaticNoSolution: 0,
  manualCases: 0,
  manualWallSuitable: 0,
  types: { U: 0, L: 0 },
  supports: { simplySupported: 0, cantilever: 0 },
  loads: { udl: 0, tipPointLoad: 0 },
  minimumHeight_mm: Infinity,
  maximumHeight_mm: 0,
  minimumRequiredLoad_kN: Infinity,
  maximumRequiredLoad_kN: 0,
  selectedTies: Object.fromEntries(EDC_LENGTHS.map((length) => [length, 0]))
};
const samples = [];

for (let index = 0; index < AUTOMATIC_CASES; index += 1) {
  const type = random() < 0.5 ? "U" : "L";
  const supportCondition = random() < 0.5 ? "simplySupported" : "cantilever";
  const loadType = supportCondition === "cantilever" && random() < 0.35 ? "tipPointLoad" : "udl";
  const input = randomInput(type, supportCondition, loadType);
  const result = W.automaticSelectionEngine.runDesign(input);
  const sections = W.sectionProfileEngine.getSections(type, supportCondition);
  const independent = sections.map((section) => independentEvaluation(section, input));
  const expected = lightestSuitable(independent);

  statistics.automaticCases += 1;
  statistics.types[type] += 1;
  statistics.supports[supportCondition] += 1;
  statistics.loads[loadType] += 1;
  statistics.minimumHeight_mm = Math.min(statistics.minimumHeight_mm, input.length_mm);
  statistics.maximumHeight_mm = Math.max(statistics.maximumHeight_mm, input.length_mm);
  statistics.minimumRequiredLoad_kN = Math.min(statistics.minimumRequiredLoad_kN, input.requiredLoad_kN);
  statistics.maximumRequiredLoad_kN = Math.max(statistics.maximumRequiredLoad_kN, input.requiredLoad_kN);

  check(Boolean(result.valid) === Boolean(expected), "automatic availability differs from independent scan", { index, input, result: result.message, expected: expected && expected.section.name });
  if (!expected) {
    statistics.automaticNoSolution += 1;
    continue;
  }

  statistics.automaticSuitable += 1;
  const selected = result.selected;
  check(selected.section.name === expected.section.name, "automatic selector did not choose the lightest suitable catalogue section", { index, input, actual: selected.section.name, expected: expected.section.name });
  check(close(selected.weightPerMetre_kg, independentKgPerMetre(expected.section)), "reported post weight per metre differs from the workbook fold line", { index, input, actual: selected.weightPerMetre_kg });
  check(result.alternatives.every((item) => item.suitable && item.weightPerMetre_kg + 1e-9 >= selected.weightPerMetre_kg), "an alternative is lighter than the selection or unsuitable", { index, input });
  check(selected.finalCapacity_kN + 1e-9 >= input.requiredLoad_kN, "selected final capacity is below demand", { index, input, selected: selected.finalCapacity_kN });
  check(close(selected.finalCapacity_kN, expected.expectedFinalCapacity), "governing capacity differs from independent minimum", { index, input, actual: selected.finalCapacity_kN, expected: expected.expectedFinalCapacity });
  check(selected.calculation.numberOfTies === expected.expectedTieCount, "tie count differs from exact-height floor equation", { index, input, actual: selected.calculation.numberOfTies, expected: expected.expectedTieCount });
  check(close(selected.calculation.totalTiesCapacity, expected.expectedTieCapacity), "ultimate tie capacity differs from count times per-tie strength", { index, input });
  check(selected.wall.selectedTieLength_mm === expected.wall.tieLength, "outer EDC tie differs from independent discrete selection", { index, input, actual: selected.wall.selectedTieLength_mm, expected: expected.wall.tieLength });
  check(close(selected.wall.outerEmbedment_mm, expected.wall.embedment), "outer tie embedment equation differs", { index, input, actual: selected.wall.outerEmbedment_mm, expected: expected.wall.embedment });
  check(selected.wall.outerEmbedment_mm >= 50 && selected.wall.outerEmbedment_mm <= input.wall.outerLeafThickness_mm, "outer tie embedment is outside accepted geometry", { index, input, embedment: selected.wall.outerEmbedment_mm });

  statistics.selectedTies[selected.wall.selectedTieLength_mm] += 1;
  if (samples.length < 12) {
    samples.push({
      case: index + 1,
      type,
      support: supportCondition,
      loadType,
      height_mm: input.length_mm,
      demand_kN: input.requiredLoad_kN,
      wall_mm: `${input.wall.innerLeafThickness_mm}/${input.wall.cavityWidth_mm}/${input.wall.outerLeafThickness_mm}`,
      section: selected.section.name,
      capacity_kN: round(selected.finalCapacity_kN),
      outerTie: selected.wall.outerTie,
      embedment_mm: round(selected.wall.outerEmbedment_mm, 1)
    });
  }
}

for (let index = 0; index < MANUAL_CASES; index += 1) {
  const type = random() < 0.5 ? "U" : "L";
  const supportCondition = random() < 0.5 ? "simplySupported" : "cantilever";
  const loadType = supportCondition === "cantilever" && random() < 0.35 ? "tipPointLoad" : "udl";
  const input = randomInput(type, supportCondition, loadType, "manual");
  const sections = W.sectionProfileEngine.getSections(type, supportCondition);
  const section = choose(sections);
  input.selectedSectionName = section.name;
  const result = W.automaticSelectionEngine.runDesign(input);
  const wall = independentWall(section, input.wall);
  const structural = independentCalculation(section, input, wall);

  statistics.manualCases += 1;
  if (wall.suitable) statistics.manualWallSuitable += 1;
  check(result.valid === wall.suitable, "manual result validity differs from wall geometry", { index, input, wall, message: result.message });
  if (!wall.suitable) continue;
  check(result.selected.section.name === section.name, "manual mode changed the chosen section", { index, input, actual: result.selected.section.name });
  check(close(result.selected.finalCapacity_kN, structural.expectedFinalCapacity), "manual final capacity differs from independent minimum", { index, input, actual: result.selected.finalCapacity_kN, expected: structural.expectedFinalCapacity });
  check(result.selected.calculation.numberOfTies === structural.expectedTieCount, "manual tie count differs from exact-height equation", { index, input });
  check(result.selected.wall.selectedTieLength_mm === wall.tieLength, "manual outer EDC selection differs", { index, input });
}

console.log(`Random audit seed: ${SEED}`);
console.log(`Automatic cases: ${statistics.automaticCases} (${statistics.automaticSuitable} suitable, ${statistics.automaticNoSolution} correctly returned no standard solution)`);
console.log(`Manual cases: ${statistics.manualCases} (${statistics.manualWallSuitable} wall-compatible, ${statistics.manualCases - statistics.manualWallSuitable} correctly rejected by wall geometry)`);
console.log(`Coverage: U=${statistics.types.U}, L=${statistics.types.L}; simply supported=${statistics.supports.simplySupported}, cantilever=${statistics.supports.cantilever}; UDL=${statistics.loads.udl}, tip point=${statistics.loads.tipPointLoad}`);
console.log(`Height range: ${statistics.minimumHeight_mm}–${statistics.maximumHeight_mm} mm; load range: ${statistics.minimumRequiredLoad_kN.toFixed(3)}–${statistics.maximumRequiredLoad_kN.toFixed(3)} kN`);
console.log("\nFirst 12 suitable automatic samples:");
console.table(samples);
console.log("Selected EDC tie distribution:");
console.table(Object.entries(statistics.selectedTies).map(([length, count]) => ({ EDC_length_mm: Number(length), selections: count })).filter((item) => item.selections > 0));

if (failures.length) {
  console.error(`\nFAILED: ${failures.length} invariant failure(s).`);
  console.error(JSON.stringify(failures.slice(0, 10), null, 2));
  process.exitCode = 1;
} else {
  console.log(`\nPASS: all ${AUTOMATIC_CASES + MANUAL_CASES} random cases satisfied every independent invariant.`);
}
