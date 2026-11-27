(function initialiseAutomaticSelectionEngine(global) {
  "use strict";

  const windpost = global.Windpost = global.Windpost || {};
  const { getSections, getSectionProperties } = windpost.sectionProfileEngine;
  const { getCalculatedDesignValues } = windpost.windpostCalculationEngine;
  const { calculateWallAndTie } = windpost.outerTieSelectionEngine;

  // Editable design constants come from windpost.parameters (generated from
  // windpost-database.xlsx); literals are the fallback if that file is absent.
  const PD = (windpost.parameters && windpost.parameters.design) || {};

  const DESIGN_DEFAULTS = Object.freeze({
    fy: PD.fy ?? 127.27,
    e: PD.e ?? 200,
    secantFy: PD.secantFy ?? 210,
    secantN: PD.secantN ?? 7,
    firstTieSpacing: PD.firstTieSpacing ?? 225,
    standardTieSpacing: PD.standardTieSpacing ?? 225,
    apply10mmLimit: false,
    useCustomDeflectionLimit: false,
    customDeflectionLimit: "",
    connectionCapacityCap: ""
  });

  // The assumptions a run actually uses: the catalogue defaults with any
  // edits from the design-data editor (windpost.designData) on top. They
  // travel on the design object so the report prints the figures used.
  function currentDesignDefaults() {
    const data = windpost.designData;
    return { ...DESIGN_DEFAULTS, ...(data ? data.designValues() : {}) };
  }

  // Capacity of one scheduled tie LEVEL, from the owner's tie table: the cell
  // for the outer tie the wall selected, in the column of the post and case
  // (U / L / DU x simply supported / cantilever UDL / cantilever point load).
  // The figure is the whole level - a DU's two ties on each face are inside
  // its 3.427 - so nothing multiplies it. An I post takes the shear tie.
  // Edits come through the design-data engine; without it the generated
  // table is read directly.
  function tieStrengthFor(type, wall, supportCondition, loadType) {
    const data = windpost.designData;
    const outerTie = wall && wall.outerTie;
    if (data) return data.levelCapacity(type, outerTie, supportCondition, loadType);
    const table = windpost.tieCapacities;
    if (type !== "I" && table && table.rows && table.rows[outerTie]) {
      const support = supportCondition === "cantilever" ? (loadType === "tipPointLoad" ? "Point" : "Cant") : "SS";
      const value = Number(table.rows[outerTie][`${type}_${support}`]);
      if (Number.isFinite(value) && value > 0) return value;
    }
    return windpost.config.DEFAULT_TIE_STRENGTH_KN[type];
  }

  function sharedCalculationInputs(type, wall, supportCondition, loadType) {
    return {
      ...currentDesignDefaults(),
      tieStrength: tieStrengthFor(type, wall, supportCondition, loadType)
    };
  }

  function calculateDemandActions(requiredLoad_kN, length_mm, supportCondition, loadType) {
    const length_m = length_mm / 1000;
    if (!Number.isFinite(requiredLoad_kN) || requiredLoad_kN <= 0) {
      return { totalLoad_kN: null, lineLoad_kN_m: null, maximumMoment_kNm: null };
    }

    if (supportCondition === "cantilever" && loadType === "tipPointLoad") {
      return {
        totalLoad_kN: requiredLoad_kN,
        lineLoad_kN_m: null,
        maximumMoment_kNm: requiredLoad_kN * length_m
      };
    }

    const lineLoad_kN_m = requiredLoad_kN / length_m;
    const divisor = supportCondition === "cantilever" ? 2 : 8;
    return {
      totalLoad_kN: requiredLoad_kN,
      lineLoad_kN_m,
      maximumMoment_kNm: requiredLoad_kN * length_m / divisor
    };
  }

  // Mass of one metre of post, exactly as the weight figures report it: the
  // fold blank (fold-width engine, workbook line) x t x density. Automatic
  // mode ranks the suitable sections by it.
  function weightPerMetre_kg(section) {
    const fold = windpost.foldWidth;
    if (!fold) throw new Error("The fold-width engine must be loaded before the automatic selection engine runs.");
    return fold.compute(section) * Number(section.t_mm) * 1e-6 * windpost.config.POST_DENSITY_KG_PER_M3;
  }

  function evaluateSection(section, options) {
    const properties = getSectionProperties(section);
    // the wall first: the outer tie it selects sets the level capacity
    const wall = calculateWallAndTie(section, options.wall);
    const calculation = getCalculatedDesignValues({
      ...sharedCalculationInputs(options.type, wall, options.supportCondition, options.loadType),
      length: options.length_mm,
      ixx: properties.ixx_mm4,
      zxx: properties.zxx_mm3,
      area: properties.crossSectionalArea_mm2,
      supportCondition: options.supportCondition,
      loadType: options.loadType
    });
    const requiredLoad = Number(options.requiredLoad_kN);
    const hasRequiredLoad = Number.isFinite(requiredLoad) && requiredLoad > 0;
    // The reported design value is rounded DOWN to 2 dp, never up, so the
    // figure on the sheet is never more capacity than the post has. The
    // adequacy check uses the same rounded value, so what is shown is what
    // governs. 1e-9 keeps a value that is already exact (13.97) off the
    // floating-point edge that would drop it to 13.96.
    const floorToTwoDp = (value) => Math.floor(Number(value) * 100 + 1e-9) / 100;
    const finalCapacity = calculation.valid
      ? floorToTwoDp(calculation.ultimateDesignValue)
      : 0;
    const capacityAdequate = !hasRequiredLoad || finalCapacity + 1e-9 >= requiredLoad;

    const weight = windpost.foldWidth ? weightPerMetre_kg(section) : null;

    return {
      section,
      properties,
      calculation,
      wall,
      weightPerMetre_kg: Number.isFinite(weight) ? weight : null,
      finalCapacity_kN: finalCapacity,
      requiredLoad_kN: hasRequiredLoad ? requiredLoad : null,
      capacityAdequate,
      suitable: Boolean(calculation.valid && wall.suitable && capacityAdequate),
      utilizationPercent: hasRequiredLoad && finalCapacity > 0
        ? requiredLoad / finalCapacity * 100
        : null
    };
  }

  function validateOptions(options) {
    const length = Number(options.length_mm);
    const requiredLoad = Number(options.requiredLoad_kN);
    if (!['U', 'L', 'DU', 'I'].includes(options.type)) return "Choose a U, L, DU or I windpost.";
    if (!['cantilever', 'simplySupported'].includes(options.supportCondition)) {
      return "Choose a support condition.";
    }
    if (options.supportCondition === "cantilever" && !windpost.sectionProfileEngine.supportsCantilever(options.type)) {
      return `${options.type} posts are simply supported only.`;
    }
    if (options.supportCondition !== "cantilever" && options.loadType === "tipPointLoad") {
      return "A top point load is available for cantilevers only.";
    }
    if (!Number.isFinite(length) || length <= 0) return "Enter a valid windpost height.";
    if (options.mode === "automatic" && (!Number.isFinite(requiredLoad) || requiredLoad <= 0)) {
      return "Enter a valid required ULS load.";
    }
    return "";
  }

  function createFailure(message, evaluations = []) {
    const validCalculations = evaluations.filter((item) => item.calculation.valid);
    const strongest = validCalculations.reduce(
      (best, item) => !best || item.finalCapacity_kN > best.finalCapacity_kN ? item : best,
      null
    );
    return { valid: false, message, evaluations, strongest };
  }

  // A custom windpost: the user gives the geometry, the same calculator that
  // generated the catalogues gives the properties, and from there it is an
  // ordinary section — identical capacity, wall and tie treatment.
  function buildCustomSection(o) {
    const engine = windpost.customSectionPropertiesEngine;
    if (!engine) return { error: "The custom section calculator is not loaded." };
    const g = o.custom || {};
    const a = Number(g.a_mm), b = Number(g.b_mm), t = Number(g.t_mm), r = Number(g.r_mm) || 0;
    const props = engine.calculate(o.type, a, b, t, r, Boolean(g.sharpEdges));
    if (!props.valid) return { error: props.error || "Enter a valid custom section geometry." };
    const label = o.type === "I"
      ? `Custom I ${a}x${t}`
      : `Custom ${o.type} ${a}x${b}x${t}`;
    return {
      section: {
        type: o.type,
        shape: o.type,
        name: g.name && String(g.name).trim() ? String(g.name).trim() : label,
        custom: true,
        a_mm: a,
        b_mm: o.type === "I" ? null : b,
        t_mm: t,
        innerRadius_mm: o.type === "I" ? 0 : r,
        outerRadius_mm: o.type === "I" ? t : r + t,
        crossSectionalArea_mm2: props.area,
        centroidY_mm: props.ybar,
        ixx_mm4: props.ixx,
        zTop_mm3: props.zTop,
        zBottom_mm3: props.zBottom,
        zxx_mm3: props.zxx,
        supportCondition: "all"
      }
    };
  }

  function runDesign(options) {
    const normalized = {
      ...options,
      length_mm: Number(options.length_mm),
      requiredLoad_kN: options.mode === "automatic" ? Number(options.requiredLoad_kN) : null
    };
    const validationMessage = validateOptions(normalized);
    if (validationMessage) return createFailure(validationMessage);

    const sections = getSections(normalized.type, normalized.supportCondition);
    if (!sections.length) return createFailure("No catalogue sections are available for this selection.");

    if (normalized.mode === "custom") {
      const built = buildCustomSection(normalized);
      if (built.error) return createFailure(built.error);
      const selected = evaluateSection(built.section, normalized);
      return {
        valid: selected.calculation.valid && selected.wall.suitable,
        mode: "custom",
        message: selected.wall.suitable
          ? "Custom section calculated successfully."
          : selected.wall.reason,
        selected,
        alternatives: [],
        evaluations: [selected],
        demandActions: calculateDemandActions(
          null,
          normalized.length_mm,
          normalized.supportCondition,
          normalized.loadType
        ),
        inputs: normalized,
        designDefaults: currentDesignDefaults()
      };
    }

    if (normalized.mode === "manual") {
      const section = sections.find((item) => item.name === normalized.selectedSectionName);
      if (!section) return createFailure("Choose a catalogue windpost section.");
      const selected = evaluateSection(section, normalized);
      return {
        valid: selected.calculation.valid && selected.wall.suitable,
        mode: "manual",
        message: selected.wall.suitable
          ? "Selected section calculated successfully."
          : selected.wall.reason,
        selected,
        alternatives: [],
        evaluations: [selected],
        demandActions: calculateDemandActions(
          null,
          normalized.length_mm,
          normalized.supportCondition,
          normalized.loadType
        ),
        inputs: normalized,
        designDefaults: currentDesignDefaults()
      };
    }

    const evaluations = sections.map((section) => evaluateSection(section, normalized));
    // Every section that fits the wall and carries the load, lightest first
    // (owner, 27 Nov 2026). Equal weights keep the catalogue order, so the
    // shallower section wins a tie.
    const ranked = evaluations
      .map((item, index) => ({ item, index, kg: weightPerMetre_kg(item.section) }))
      .filter(({ item }) => item.suitable)
      .sort((x, y) => (Math.abs(x.kg - y.kg) > 1e-9 ? x.kg - y.kg : x.index - y.index))
      .map(({ item }) => item);
    if (!ranked.length) {
      const wallSuitable = evaluations.filter((item) => item.wall.suitable);
      const message = wallSuitable.length
        ? "No standard section reaches the required final capacity at this height."
        : "No standard section is compatible with the entered wall construction.";
      return createFailure(message, evaluations);
    }

    const selected = ranked[0];
    const alternatives = ranked.slice(1, 4);
    return {
      valid: true,
      mode: "automatic",
      selectionRule: "lightest",
      message: "The lightest suitable standard windpost has been selected.",
      selected,
      alternatives,
      evaluations,
      demandActions: calculateDemandActions(
        normalized.requiredLoad_kN,
        normalized.length_mm,
        normalized.supportCondition,
        normalized.loadType
      ),
      inputs: normalized,
      designDefaults: currentDesignDefaults()
    };
  }

  windpost.automaticSelectionEngine = Object.freeze({
    DESIGN_DEFAULTS, buildCustomSection,
    currentDesignDefaults,
    weightPerMetre_kg,
    tieStrengthFor,
    calculateDemandActions,
    evaluateSection,
    runDesign
  });
})(window);
