(function initialiseDesignReportService(global) {
  "use strict";

  const windpost = global.Windpost = global.Windpost || {};

  const format = (value, decimals = 2) => {
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(decimals) : "—";
  };
  // A tie-table figure at 3 dp, or in full where 3 dp would hide digits
  // (2.42667 stays 2.42667, 1.713 stays 1.713).
  const formatTie = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    const short = number.toFixed(3);
    return Math.abs(Number(short) - number) > 1e-9 ? String(Number(number.toFixed(5))) : short;
  };
  const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

  function supportLabel(value) {
    return value === "cantilever" ? "Cantilever" : "Simply supported";
  }

  function loadLabel(value) {
    return value === "tipPointLoad" ? "ULS point load at free top end" : "Total ULS uniformly distributed load";
  }

  function equationSet(inputs) {
    const length = Number(inputs.length_mm);
    if (inputs.supportCondition === "cantilever" && inputs.loadType === "tipPointLoad") {
      return {
        action: "M<sub>Ed</sub> = P<sub>Ed</sub>L",
        bendingCapacity: "P<sub>Rd</sub> = M<sub>Rd</sub>/L",
        deflection: "δ = PL³/(3E<sub>s</sub>I)"
      };
    }
    if (inputs.supportCondition === "cantilever") {
      return {
        action: "M<sub>Ed</sub> = W<sub>Ed</sub>L/2",
        bendingCapacity: "W<sub>Rd</sub> = 2M<sub>Rd</sub>/L",
        deflection: "δ = W L³/(8E<sub>s</sub>I)"
      };
    }
    return {
      action: "M<sub>Ed</sub> = W<sub>Ed</sub>L/8",
      bendingCapacity: "W<sub>Rd</sub> = 8M<sub>Rd</sub>/L",
      deflection: "δ = 5W L³/(384E<sub>s</sub>I)"
    };
  }

  // Supply for all similar posts: every per-post quantity times the number
  // of posts, as ordered.
  // Supply for all similar posts. Connection and bolt lines are switched off
  // with the rest of the connection work; the post weight and the ties stay.
  // cantilever posts: the base connection type's weight and the total
  function baseSupplyRows(c) {
    const p = c.base && c.base.plate, s = c.supply;
    if (c.supportCondition !== "cantilever" || !p || p.capacity_kNm == null || !(Number(c.base.weight_kg) > 0)) return "";
    return `<tr><td>Base connection ${escapeHtml(p.code)} (plate + stiffener)</td><td>${format(c.base.weight_kg, 2)} kg</td><td>${format(s.baseWeight_kg, 2)} kg</td></tr>
            <tr><td><strong>Post + base connection</strong></td><td><strong>${format(c.totalWeightPerPost_kg, 2)} kg</strong></td><td><strong>${format(s.totalWeight_kg, 2)} kg</strong></td></tr>`;
  }

  function supplyTable(c) {
    const s = c.supply;
    if (!s) return "";
    const posts = `${format(s.posts, 0)} post${s.posts === 1 ? "" : "s"}`;
    return `<table class="supply-table">
            <tr><th></th><th>Per post</th><th>${posts}</th></tr>
            <tr><td>Windpost self weight</td><td>${format(c.post.weight_kg, 3)} kg</td><td>${format(s.postWeight_kg, 3)} kg</td></tr>
            ${baseSupplyRows(c)}
            <tr><td>Inner-leaf ties</td><td>${format(c.ties.innerCount, 0)}</td><td>${format(s.innerTies, 0)}</td></tr>
            ${c.ties.outerCount ? `<tr><td>Outer-leaf ties (EDC)</td><td>${format(c.ties.outerCount, 0)}</td><td>${format(s.outerTies, 0)}</td></tr>` : ""}
            ${c.ties.debondingSleeves ? `<tr><td>Debonding sleeves</td><td>${format(c.ties.debondingSleeves, 0)}</td><td>${format(s.debondingSleeves, 0)}</td></tr>` : ""}
          </table>`;
  }

  // Section 5. Connections, bolts and base plates are switched off for this
  // release, so this reports the windpost weight and the supplied ties only.
  // A moment capacity as listed (2.376, 3.432), at least 2 dp (2.70, 7.80).
  const kNm = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    const three = number.toFixed(3);
    return three.endsWith("0") ? number.toFixed(2) : three;
  };

  // Cantilever posts: the base connection TYPE only (owner, 27 Nov 2026) -
  // its name and moment capacity against the base moment. No plate design,
  // drawings or anchors.
  function baseTypeSection(design, c, number) {
    const engine = windpost.connectionSelectionEngine;
    const base = engine && engine.baseTypeSummary ? engine.baseTypeSummary(c) : null;
    if (!base) return "";
    const W = design.selected.finalCapacity_kN;
    const H = Number(design.inputs.length_mm) / 1000;
    const half = base.momentRule === "W·H" ? "" : "/2";
    const check = base.special
      ? `M = ${format(base.moment_kNm, 3)} kN·m &gt; ${escapeHtml(base.largestCode || "")} ${kNm(base.largestCapacity_kNm)} kN·m &rarr; special design`
      : `M = ${format(base.moment_kNm, 3)} &le; ${kNm(base.capacity_kNm)} kN·m &rarr; ${escapeHtml(base.name)}`;
    return `
        <section class="report-section">
          <h3>${number}. Cantilever base connection type</h3>
          <table>
            <tr><td>Base connection type</td><td><strong>${escapeHtml(base.name)}</strong></td><td>Type capacity</td><td>${base.special ? "—" : `${kNm(base.capacity_kNm)} kN·m`}</td></tr>
          </table>
          <div class="calculation-grid compact">
            <div class="calc-line"><span>Base moment M = ${base.momentRule} (W = final ULS capacity)</span><strong>${format(W, 2)} &times; ${format(H, 3)}${half} = ${format(base.moment_kNm, 3)} kN·m</strong></div>
            <div class="calc-line"><span>First type whose capacity covers M</span><strong>${check}</strong></div>
            ${baseWeightLines(design, c, base)}
          </div>
          ${baseFigure(design, c, base)}
        </section>`;
  }

  // The weight of the base connection type for this post (owner, 2 Dec
  // 2026): plate and stiffener(s) by volume x density, each rounded up to
  // 0.01 kg, as the connection engine weighs them.
  function baseWeightLines(design, c, base) {
    const p = c && c.base && c.base.plate;
    if (base.special || !p || !Number.isFinite(Number(p.totalKg))) return "";
    const rho = Number(p.density_kgPerMm3) * 1e9;
    const two = Number(p.stiffCount) === 2;
    const lengthRule = p.family === "L" ? "a &minus; 84 + right side" : "right side + 6 + 6 + a";
    return `
            <div class="calc-line"><span>Plate = (${lengthRule}) &times; width &times; t = ${format(p.plateLength_mm, 0)} &times; ${format(p.plateWid_mm, 0)} &times; ${format(p.plateThk_mm, 0)} mm, &rho; = ${format(rho, 0)} kg/m&sup3;</span><strong>${format(p.plateKg, 2)} kg</strong></div>
            <div class="calc-line"><span>Stiffener${two ? "s" : ""} = (${format(p.stiffH1_mm, 0)} &times; ${format(p.stiffLen1_mm, 0)} + &frac12; &times; ${format(p.stiffH2_mm, 0)} &times; ${format(p.stiffLen2_mm, 0)}) &times; ${format(p.stiffThk_mm, 0)} mm${two ? " &times; 2" : ""}</span><strong>${format(p.stiffKg, 2)} kg</strong></div>
            <div class="calc-line"><span>Base connection weight, ${escapeHtml(base.name)} for ${escapeHtml(design.selected.section.name)}</span><strong>${format(p.plateKg, 2)} + ${format(p.stiffKg, 2)} = ${format(p.totalKg, 2)} kg</strong></div>`;
  }

  // the connection view: elevation and plan of the type for this post
  function baseFigure(design, c, base) {
    const D = windpost.baseConnectionDetail;
    const r = D && D.forSelection ? D.forSelection(c, design.selected.section) : null;
    if (!r || !r.ok) return "";
    return `<figure class="report-figure">${D.toSvg(r.model, { page: true })}
            <figcaption>${escapeHtml(base.name)} for ${escapeHtml(design.selected.section.name)}: elevation and plan${r.model.meta.turned ? ", post turned 180°" : ""}</figcaption></figure>`;
  }

  function connectionsSection(c, number) {
    if (!c) return "";
    return `
        <section class="report-section">
          <h3>${number}. Windpost weight and supplied ties</h3>
          ${supplyTable(c)}
          <div class="calculation-grid compact">
            <div class="calc-line"><span>Post weight = blank &times; t &times; L &times; &rho;</span><strong>${format(c.post.blankWidth_mm, 2)} &times; L &times; ${format(c.post.kgPerMetre, 3)} kg/m &rarr; ${format(c.post.weight_kg, 3)} kg</strong></div>
          </div>
        </section>`;
  }

  // Every figure the engineer changed in the design-data editor, so the
  // record never passes edited values off as catalogue ones.
  function designDataSection() {
    const data = windpost.designData;
    const edits = data ? data.edits() : null;
    if (!edits || !edits.count) return "";
    return `<section class="report-section report-edits">
          <h3>Design data edited for this calculation</h3>
          <p>${edits.count} value${edits.count === 1 ? "" : "s"} differ from the catalogue (tie capacities or design constants):</p>
          <ul>${edits.lines.map(line => `<li>${escapeHtml(line)}</li>`).join("")}</ul>
        </section>`;
  }

  function buildReport(design, connections) {
    if (!design || !design.selected) return "";
    const { selected, inputs, demandActions, designDefaults } = design;
    const { section, properties, calculation, wall } = selected;
    const details = calculation.calculationDetails || {};
    const equations = equationSet(inputs);
    const isParapet = inputs.supportCondition === "cantilever";
    const tieEquation = isParapet
      ? `N<sub>levels</sub> = floor[(L − c<sub>top</sub>)/s]`
      : `N<sub>levels</sub> = floor[(L − s₁)/s]`;
    const tieSubstitution = isParapet
      ? `floor[(${format(inputs.length_mm, 0)} − ${format(windpost.config.PARAPET_TOP_TIE_CLEARANCE_MM, 0)})/${format(designDefaults.standardTieSpacing, 0)}] = ${format(calculation.numberOfTies, 0)}`
      : `floor[(${format(inputs.length_mm, 0)} − ${format(designDefaults.firstTieSpacing, 0)})/${format(designDefaults.standardTieSpacing, 0)}] = ${format(calculation.numberOfTies, 0)}`;
    const requiredLoad = selected.requiredLoad_kN;
    const reportDate = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    const resultStatus = design.mode === "automatic" ? "SUITABLE" : "CAPACITY CALCULATED";
    const loadComparison = design.mode === "automatic"
      ? `<tr><td>Required ULS load</td><td>${format(requiredLoad)} kN</td><td>Utilisation</td><td>${format(selected.utilizationPercent, 1)}%</td></tr>
            <tr><td>Selection</td><td>Lightest suitable standard section</td><td>Post weight</td><td>${format(selected.weightPerMetre_kg, 2)} kg/m</td></tr>`
      : `<tr><td>Calculation mode</td><td>Selected section capacity</td><td>Utilisation</td><td>Not applicable</td></tr>`;
    const appliedAction = design.mode === "automatic"
      ? `<div class="calc-line"><span>${equations.action}</span><strong>${format(demandActions.maximumMoment_kNm, 3)} kN·m</strong></div>`
      : "";
    const perLevel = (windpost.config.TIES_PER_LEVEL || {})[section.type] || 1;
    const isIPost = section.type === "I";
    // The length the tie slot consumes (notch + tail), as the wall engine used
    // it, so an edited notch or tail is what the record prints.
    const tieConnection_mm = Number.isFinite(Number(wall.tieConnectionLength_mm))
      ? Number(wall.tieConnectionLength_mm) : 18.77;
    // Which cell of the owner's tie table set the level capacity.
    const data = windpost.designData;
    const tieTableCell = isIPost
      ? "shear tie, I post"
      : `${wall.outerTie || "no outer tie"}, ${data && data.caseLabel
        ? data.caseLabel(data.caseKey(section.type, inputs.supportCondition, inputs.loadType))
        : `${section.type} ${supportLabel(inputs.supportCondition)}`}`;
    const innerTieGeometryRow = section.type === "U"
      ? `<tr><td>U-tie actual length</td><td>${format(wall.innerTieActualLength_mm, 2)} mm</td><td>Inner-leaf embedment</td><td>${format(wall.innerTieEmbedment_mm, 2)} mm</td></tr>`
      : "";
    const innerTieCalculation = section.type === "U"
      ? `<div class="calc-line"><span>U-tie inner embedment shown on connection detail</span><strong>${format(wall.innerTieActualLength_mm, 2)} − ${format(wall.innerTieActualLength_mm - wall.innerTieEmbedment_mm, 2)} = ${format(wall.innerTieEmbedment_mm, 2)} mm</strong></div>`
      : "";

    return `
      <article class="calculation-sheet">
        <header class="report-header">
          <div>
            <p class="report-kicker">Windpost selection calculation</p>
            <h2>${escapeHtml(section.name)} at ${format(inputs.length_mm, 0)} mm</h2>
          </div>
          <div>
            <div class="report-status">${resultStatus}</div>
            <p class="report-date">${reportDate}</p>
          </div>
        </header>

        <section class="report-section">
          <h3>1. Design summary</h3>
          <table>
            <tr><td>Windpost family</td><td>${escapeHtml((windpost.sectionProfileEngine.FAMILIES || {})[section.type] ? windpost.sectionProfileEngine.FAMILIES[section.type].label : section.type + " shape")}</td><td>Support condition</td><td>${supportLabel(inputs.supportCondition)}</td></tr>
            <tr><td>Load type</td><td>${loadLabel(inputs.loadType)}</td><td>Exact post height</td><td>${format(inputs.length_mm, 0)} mm</td></tr>
            ${loadComparison}
            <tr><td>Final governing capacity</td><td>${format(selected.finalCapacity_kN, 3)} kN</td><td>Governing check</td><td>${escapeHtml(calculation.ultimateGoverningCriteriaStatus)}</td></tr>
          </table>
        </section>

        <section class="report-section">
          <h3>2. Section properties and design assumptions</h3>
          <table>
            <tr><td>Section</td><td>${escapeHtml(section.name)}</td><td>Area, A</td><td>${format(properties.crossSectionalArea_mm2, 2)} mm²</td></tr>
            <tr><td>I<sub>xx</sub></td><td>${format(properties.ixx_mm4, 2)} mm⁴</td><td>Z<sub>xx</sub></td><td>${format(properties.zxx_mm3, 2)} mm³</td></tr>
            <tr><td>Allowable stress, f<sub>y</sub></td><td>${format(designDefaults.fy)} N/mm²</td><td>Initial E</td><td>${format(designDefaults.e, 0)} kN/mm²</td></tr>
            <tr><td>Secant proof strength</td><td>${format(designDefaults.secantFy)} N/mm²</td><td>Ramberg–Osgood n</td><td>${format(designDefaults.secantN, 0)}</td></tr>
            <tr><td>Tie capacity per level</td><td>${formatTie(calculation.tieStrength ?? windpost.config.DEFAULT_TIE_STRENGTH_KN[section.type])} kN/level</td><td>Tie spacing</td><td>${format(designDefaults.standardTieSpacing, 0)} mm c/c</td></tr>
          </table>
        </section>

        ${designDataSection()}

        <section class="report-section">
          <h3>3. Structural analysis</h3>
          <div class="calculation-grid">
            ${appliedAction}
            <div class="calc-line"><span>${equations.deflection}</span><strong>δ<sub>lim</sub> = ${format(calculation.allowableDeflectionLimit, 3)} mm</strong></div>
            <div class="calc-line"><span>Ramberg–Osgood secant solution</span><strong>E<sub>s</sub> = ${format(details.secantModulusNmm2, 2)} N/mm²</strong></div>
            <div class="calc-line"><span>Deflection-based ultimate capacity</span><strong>1.5 × ${format(calculation.safeLoadDeflectionBased, 3)} = ${format(calculation.ultimateLoadDeflectionBased, 3)} kN</strong></div>
            <div class="calc-line"><span>M<sub>Rd</sub> = f<sub>y</sub>Z<sub>xx</sub></span><strong>${format(details.allowableMomentKnM, 3)} kN·m</strong></div>
            <div class="calc-line"><span>${equations.bendingCapacity}</span><strong>1.5 × ${format(calculation.safeLoadBendingMomentBased, 3)} = ${format(calculation.ultimateLoadBendingMomentBased, 3)} kN</strong></div>
          </div>
        </section>

        <section class="report-section">
          <h3>4. Wall placement and supplied ties</h3>
          <table>
            <tr><td>Inner leaf</td><td>${format(wall.innerLeafThickness_mm, 0)} mm</td><td>Cavity</td><td>${format(wall.cavityWidth_mm, 0)} mm</td></tr>
            <tr><td>Outer leaf</td><td>${format(wall.outerLeafThickness_mm, 0)} mm</td><td>Post placement</td><td>${escapeHtml(wall.placementDescription)}</td></tr>
            <tr><td>Post projection into cavity</td><td>${format(wall.postProjectionIntoCavity_mm, 1)} mm</td><td>Clear outer gap, g</td><td>${format(wall.outerGap_mm, 1)} mm</td></tr>
            <tr><td>Inner-leaf tie</td><td>${format(calculation.numberOfTies * perLevel, 0)} no. ${escapeHtml(wall.innerTie)}</td><td>Outer-leaf tie</td><td>${isIPost ? "None (post within the inner leaf)" : `${format(calculation.numberOfTies * perLevel, 0)} no. ${escapeHtml(wall.outerTie)}`}</td></tr>
            ${innerTieGeometryRow}
            <tr><td>Outer embedment</td><td>${format(wall.outerEmbedment_mm, 1)} mm</td><td>Number of tie levels</td><td>${format(calculation.numberOfTies, 0)}</td></tr>
          </table>
          <div class="calculation-grid compact">
            ${isIPost ? "" : `<div class="calc-line"><span>g = cavity − post position/projection</span><strong>g = ${format(wall.outerGap_mm, 1)} mm</strong></div>
            <div class="calc-line"><span>E<sub>mb</sub> = L<sub>actual</sub> − (notch + tail) − g</span><strong>${format(wall.actualTieLength_mm, 0)} − ${format(tieConnection_mm, 2)} − ${format(wall.outerGap_mm, 1)} = ${format(wall.outerEmbedment_mm, 1)} mm</strong></div>`}
            ${innerTieCalculation}
            <div class="calc-line"><span>Capacity per level = tie table [${escapeHtml(tieTableCell)}]</span><strong>${formatTie(calculation.tieStrength ?? windpost.config.DEFAULT_TIE_STRENGTH_KN[section.type])} kN</strong></div>
            <div class="calc-line"><span>${tieEquation}</span><strong>${tieSubstitution}</strong></div>
            <div class="calc-line"><span>Ultimate tie capacity = N<sub>levels</sub> × capacity per level</span><strong>${format(calculation.numberOfTies, 0)} × ${formatTie(calculation.tieStrength ?? windpost.config.DEFAULT_TIE_STRENGTH_KN[section.type])} = ${format(calculation.totalTiesCapacity, 3)} kN</strong></div>
          </div>
        </section>

        ${baseTypeSection(design, connections, 5)}
        ${connectionsSection(connections, inputs.supportCondition === "cantilever" && connections ? 6 : 5)}

        <section class="report-conclusion">
          <span>Final usable ULS capacity</span>
          <strong>${format(selected.finalCapacity_kN, 3)} kN</strong>
          <em>${escapeHtml(calculation.ultimateGoverningCriteriaStatus)}</em>
        </section>
      </article>`;
  }

  windpost.designReportService = Object.freeze({ buildReport });
})(window);
