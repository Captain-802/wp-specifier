(function initialiseOuterTieSelectionEngine(global) {
  "use strict";

  const windpost = global.Windpost = global.Windpost || {};

  // Ties and wall geometry come from windpost.parameters (generated from
  // windpost-database.xlsx). The literals below are the fallback used if that
  // generated file is ever missing, so the calculator still works standalone.
  const P = (windpost.parameters && windpost.parameters.tie) || {};
  const names = () => windpost.config || {};
  const uTieName = () => names().U_TIE_NAME || "EDC25-U Tie-WP";
  const shearTieName = () => names().SHEAR_TIE_NAME || "Shear tie";

  // Each outer tie carries its own catalogue name, nominal designation length,
  // and actual manufactured length (from the EDC drawings). Selection works off
  // the actual length, so the tie name is whatever the workbook says.
  const FALLBACK_TIE_LIST = [
    { name: "EDC25-100-WP", nominal_mm: 100, actual_mm: 108 },
    { name: "EDC25-125-WP", nominal_mm: 125, actual_mm: 133 },
    { name: "EDC25-150-WP", nominal_mm: 150, actual_mm: 158 },
    { name: "EDC25-175-WP", nominal_mm: 175, actual_mm: 183 },
    { name: "EDC25-200-WP", nominal_mm: 200, actual_mm: 208 },
    { name: "EDC25-225-WP", nominal_mm: 225, actual_mm: 233 },
    { name: "EDC25-250-WP", nominal_mm: 250, actual_mm: 258 },
    { name: "EDC25-275-WP", nominal_mm: 275, actual_mm: 283 },
    { name: "EDC25-300-WP", nominal_mm: 300, actual_mm: 308 },
    { name: "EDC25-325-WP", nominal_mm: 325, actual_mm: 333 },
    { name: "EDC25-350-WP", nominal_mm: 350, actual_mm: 358 },
    { name: "EDC25-375-WP", nominal_mm: 375, actual_mm: 383 }
  ];

  // Ordered smallest-first by actual length so the first match is the shortest
  // suitable tie.
  const TIE_LIST = Object.freeze(
    (Array.isArray(P.list) && P.list.length ? [...P.list] : FALLBACK_TIE_LIST)
      .map((t) => Object.freeze({ name: t.name, nominal_mm: t.nominal_mm, actual_mm: t.actual_mm }))
      .sort((a, b) => a.actual_mm - b.actual_mm)
  );

  // Nominal designation lengths, kept for reference/back-compat.
  const EDC_TIE_LENGTHS_MM = Object.freeze(TIE_LIST.map((t) => t.nominal_mm));

  // The outer tie list is editable: sizes can be added, removed or re-measured
  // in the design data. Selection therefore reads the live list per call and
  // falls back to the catalogue when nothing has been edited.
  function tieList() {
    const data = windpost.designData;
    const live = data && typeof data.outerTieSizes === "function"
      ? data.outerTieSizes() : null;
    const rows = Array.isArray(live) && live.length ? live : TIE_LIST;
    return rows
      .filter((t) => t && Number.isFinite(Number(t.actual_mm)) && Number(t.actual_mm) > 0)
      .map((t) => ({ name: t.name, nominal_mm: t.nominal_mm, actual_mm: Number(t.actual_mm) }))
      .sort((a, b) => a.actual_mm - b.actual_mm);
  }

  // Candidates for the OUTER leaf. The EDC25-U Tie-WP is checked FIRST (owner,
  // 22 Oct 2026): it is an EDC25 product like the rest, and being shorter than
  // the shortest EDC it reaches in a tight cavity without driving as far into
  // the outer leaf. The EDC sizes follow, shortest first.
  //
  // The tie chosen here picks the row of the owner's tie table, which sets
  // the level capacity (see design-data-engine.levelCapacity). In that table
  // the EDC25-U Tie-WP carries the same figures as EDC25-100-WP ... 225-WP.
  function outerCandidates(W) {
    const edc = tieList().map((t) => ({ ...t, preference: 1 }));
    const uLen = Number(W.uTieActualLength_mm);
    if (!Number.isFinite(uLen) || uLen <= 0) return edc;
    return [{ name: uTieName(), nominal_mm: null, actual_mm: uLen, preference: 0 }].concat(edc);
  }

  const WALL_DEFAULTS = Object.freeze({
    uInnerClearance_mm: P.uInnerClearance_mm ?? 6,
    uTieActualLength_mm: P.uTieActualLength_mm ?? 84,
    uTieInnerEmbedment_mm: P.uTieInnerEmbedment_mm ?? 65.23,
    lInnerLeafEmbedment_mm: P.lInnerLeafEmbedment_mm ?? 90,
    minimumOuterGap_mm: P.minGap_mm ?? 15,
    minimumOuterEmbedment_mm: P.minEmbedment_mm ?? 50,
    // The windpost-slot connection consumes the 7.6 mm notch plus the 11.17 mm
    // tail beyond it, so the length available from the post face is the tie's
    // ACTUAL length minus 18.77 mm.
    tieNotchLength_mm: P.notch_mm ?? 7.6,
    tieTailBeyondNotch_mm: P.tailBeyondNotch_mm ?? 11.17,
    innerTieDescription: "Standard inner-leaf tie"
  });

  // The editable design data may override any of the wall-geometry values, so
  // they are read per call rather than frozen at load.
  function wall() {
    const edits = (windpost.designData && windpost.designData.designValues()) || {};
    const out = { ...WALL_DEFAULTS };
    Object.keys(WALL_DEFAULTS).forEach((key) => {
      if (Number.isFinite(Number(edits[key]))) out[key] = Number(edits[key]);
    });
    return out;
  }

  function tieConnectionLength_mm(W) {
    const w = W || wall();
    return w.tieNotchLength_mm + w.tieTailBeyondNotch_mm;
  }

  // Kept for back-compat; reflects the catalogue values.
  const TIE_CONNECTION_LENGTH_MM =
    WALL_DEFAULTS.tieNotchLength_mm + WALL_DEFAULTS.tieTailBeyondNotch_mm;

  function usableProjection_mm(actualLength_mm, W) {
    return actualLength_mm - tieConnectionLength_mm(W);
  }

  // The inner-leaf tie type depends on the windpost: a U post is tied back with
  // a U tie; an L post (built into the inner leaf) uses a shear tie.
  function innerTieFor(type) {
    const W = wall();
    if (type === "U") {
      return {
        name: uTieName(),
        note: `${W.uTieActualLength_mm} mm long; ${W.uTieInnerEmbedment_mm} mm embedment`,
        actualLength_mm: W.uTieActualLength_mm,
        embedment_mm: W.uTieInnerEmbedment_mm,
        postClearance_mm: W.uInnerClearance_mm
      };
    }
    if (type === "DU") {
      return {
        name: uTieName(),
        note: `${(windpost.config.TIES_PER_LEVEL || {}).DU || 4} per level; ${W.uTieActualLength_mm} mm long; ${W.uTieInnerEmbedment_mm} mm embedment`,
        actualLength_mm: W.uTieActualLength_mm,
        embedment_mm: W.uTieInnerEmbedment_mm,
        postClearance_mm: W.uInnerClearance_mm
      };
    }
    if (type === "L") return { name: shearTieName(), note: "for the inner leaf" };
    if (type === "I") return { name: shearTieName(), note: "post built into the inner leaf" };
    return { name: W.innerTieDescription, note: "" };
  }

  function invalidResult(reason, partial = {}) {
    return {
      valid: false,
      suitable: false,
      reason,
      innerTie: WALL_DEFAULTS.innerTieDescription,
      ...partial
    };
  }

  function calculateWallAndTie(section, wallInput) {
    const W = wall();
    const innerLeaf = Number(wallInput.innerLeafThickness_mm);
    const cavity = Number(wallInput.cavityWidth_mm);
    const outerLeaf = Number(wallInput.outerLeafThickness_mm);
    const postDepth = Number(section && section.a_mm);

    if (
      !section || ![innerLeaf, cavity, outerLeaf, postDepth].every(Number.isFinite) ||
      innerLeaf <= 0 || cavity <= 0 || outerLeaf <= 0 || postDepth <= 0
    ) {
      return invalidResult("Enter valid inner-leaf, cavity and outer-leaf dimensions.");
    }

    let postProjectionIntoCavity_mm = 0;
    let outerGap_mm = 0;
    let placementDescription = "";

    if (section.type === "I") {
      // An I post is a flat plate built into the inner leaf: it does not
      // enter the cavity, needs no outer-leaf tie and has no cavity check.
      const innerTie = innerTieFor("I");
      return {
        valid: true,
        suitable: true,
        reason: "Post built into the inner leaf; no cavity placement or outer tie required.",
        innerTie: innerTie.name,
        innerTieNote: innerTie.note,
        innerTieActualLength_mm: null,
        innerTieEmbedment_mm: null,
        innerTiePostClearance_mm: null,
        outerTie: "None",
        selectedTieLength_mm: null,
        actualTieLength_mm: null,
        tieConnectionLength_mm: tieConnectionLength_mm(W),
        requiredActualLength_mm: null,
        outerEmbedment_mm: null,
        outerGap_mm: null,
        postProjectionIntoCavity_mm: 0,
        placementDescription: "built into the inner leaf (no cavity projection)",
        innerLeafThickness_mm: innerLeaf,
        cavityWidth_mm: cavity,
        outerLeafThickness_mm: outerLeaf
      };
    }

    if (section.type === "U" || section.type === "DU") {
      postProjectionIntoCavity_mm = postDepth;
      outerGap_mm = cavity - W.uInnerClearance_mm - postProjectionIntoCavity_mm;
      placementDescription = `${W.uInnerClearance_mm} mm clear of the inner leaf`;
    } else if (section.type === "L") {
      if (innerLeaf < W.lInnerLeafEmbedment_mm) {
        return invalidResult(
          `The inner leaf is less than the ${W.lInnerLeafEmbedment_mm} mm L-post embedment assumption.`,
          { postProjectionIntoCavity_mm: 0, outerGap_mm: cavity }
        );
      }
      postProjectionIntoCavity_mm = postDepth - W.lInnerLeafEmbedment_mm;
      outerGap_mm = cavity - postProjectionIntoCavity_mm;
      placementDescription = `${W.lInnerLeafEmbedment_mm} mm embedded into the inner leaf`;
    } else {
      return invalidResult("Unsupported windpost type for wall placement.");
    }

    if (postProjectionIntoCavity_mm < 0) {
      return invalidResult("The windpost projection into the cavity is invalid.", {
        postProjectionIntoCavity_mm,
        outerGap_mm
      });
    }

    if (outerGap_mm < W.minimumOuterGap_mm) {
      return invalidResult(
        `Only ${outerGap_mm.toFixed(1)} mm remains between the post and outer leaf; at least ${W.minimumOuterGap_mm} mm is required.`,
        { postProjectionIntoCavity_mm, outerGap_mm, placementDescription }
      );
    }

    const requiredProjection_mm =
      outerGap_mm + W.minimumOuterEmbedment_mm;
    // The actual tie length a suitable tie must reach.
    const requiredActualLength_mm = requiredProjection_mm + tieConnectionLength_mm(W);
    const TIES = outerCandidates(W);
    const reaching = TIES.filter(
      (tie) => usableProjection_mm(tie.actual_mm, W) + 1e-9 >= requiredProjection_mm
    );
    // A tie must also not bury itself past the back of the outer leaf.
    const fitting = reaching.filter(
      (tie) => usableProjection_mm(tie.actual_mm, W) - outerGap_mm <= outerLeaf + 1e-9
    );
    const pick = (rows) => rows.slice().sort(
      (a, b) => (a.preference - b.preference) || (a.actual_mm - b.actual_mm)
    )[0];
    const selectedTie = pick(fitting) || pick(reaching);

    if (!selectedTie) {
      const edcOnly = TIES.filter((t) => t.preference === 1);
      const longestTie = edcOnly[edcOnly.length - 1];
      return invalidResult(
        `The required outer tie exceeds ${longestTie ? longestTie.name : "the longest available tie"}.`,
        {
          postProjectionIntoCavity_mm,
          outerGap_mm,
          requiredActualLength_mm,
          placementDescription
        }
      );
    }

    const outerEmbedment_mm =
      usableProjection_mm(selectedTie.actual_mm, W) - outerGap_mm;

    if (outerEmbedment_mm > outerLeaf) {
      return invalidResult(
        `The calculated ${outerEmbedment_mm.toFixed(1)} mm embedment exceeds the ${outerLeaf.toFixed(1)} mm outer-leaf thickness.`,
        {
          postProjectionIntoCavity_mm,
          outerGap_mm,
          requiredActualLength_mm,
          selectedTieLength_mm: selectedTie.nominal_mm,
          outerEmbedment_mm,
          outerTie: selectedTie.name,
          placementDescription
        }
      );
    }

    const innerTie = innerTieFor(section.type);

    return {
      valid: true,
      suitable: true,
      reason: "Wall geometry and outer tie are suitable.",
      innerTie: innerTie.name,
      innerTieNote: innerTie.note,
      innerTieActualLength_mm: innerTie.actualLength_mm ?? null,
      innerTieEmbedment_mm: innerTie.embedment_mm ?? null,
      innerTiePostClearance_mm: innerTie.postClearance_mm ?? null,
      outerTie: selectedTie.name,
      selectedTieLength_mm: selectedTie.nominal_mm,
      actualTieLength_mm: selectedTie.actual_mm,
      tieConnectionLength_mm: tieConnectionLength_mm(W),
      requiredActualLength_mm,
      outerEmbedment_mm,
      outerGap_mm,
      postProjectionIntoCavity_mm,
      placementDescription,
      innerLeafThickness_mm: innerLeaf,
      cavityWidth_mm: cavity,
      outerLeafThickness_mm: outerLeaf
    };
  }

  windpost.outerTieSelectionEngine = Object.freeze({
    EDC_TIE_LENGTHS_MM,
    TIE_LIST, tieList,
    WALL_DEFAULTS,
    calculateWallAndTie
  });
})(window);
