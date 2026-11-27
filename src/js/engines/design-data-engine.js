(function initialiseDesignDataEngine(global) {
  "use strict";

  // Editable design data, laid out like the workbook sheets:
  //
  //   Ties         the owner's tie table (Tie_Capacity sheet, 27 Nov 2026):
  //                for every outer tie (EDC25-U Tie-WP, EDC25-100-WP ... 375-WP) the
  //                capacity of one tie LEVEL by post and case - U / L / DU x
  //                simply supported / cantilever UDL / cantilever top point
  //                load. The outer tie the wall selects picks the row, the
  //                post and case pick the column, and that cell is the level
  //                capacity (a DU's two ties on each face are already in its
  //                3.427). A point load is not carried by the ties, so its
  //                column holds a high figure (100). An I post has no outer
  //                tie; its level is the shear tie's single capacity.
  //   Constants    the design assumptions (fy, E, secant curve, tie spacing).
  //   Bolts A      anchor capacities (family / anchor / SKU / shear / tension).
  //   Bolts C      bolt SKUs with the quantity under every connection code.
  //   Connections  the SKU each connection uses per bolt family.
  //
  // The catalogue never changes; edits live in an override store that the
  // engines read through. Edits persist in this browser (localStorage, when
  // available) and travel inside the project JSON, and every edited figure
  // is reported so a saved calculation is never mistaken for catalogue values.
  // Pure data engine: no DOM.

  const windpost = global.Windpost = global.Windpost || {};
  // 2: tie capacities per post and case (tieCases), 27 Nov 2026.
  const VERSION = 2;
  const STORAGE_KEY = "windpost.designData.v1";

  const config = windpost.config || {};
  const P = (windpost.parameters && windpost.parameters.design) || {};
  const DB = windpost.connectionsDatabase || { connections: [], anchors: [], boltSkus: [] };
  const FAMILY_STRENGTH = config.DEFAULT_TIE_STRENGTH_KN || { U: 1.713, L: 2.25, DU: 1.713, I: 2.25 };
  // One product, one name, wherever it appears.
  const U_TIE = config.U_TIE_NAME || "EDC25-U Tie-WP";
  const SHEAR_TIE = config.SHEAR_TIE_NAME || "Shear tie";
  // What the ties used to be called. A project or a browser saved before a
  // rename keys its edits on the old name, so those edits are moved across:
  // "U tie" and "EDC25-U tie" -> the U tie; "EDC25-100" -> "EDC25-100-WP" ...
  // (owner's tie names, 27 Nov 2026).
  const LEGACY_TIE_NAMES = Object.freeze({
    "U tie": U_TIE,
    "EDC25-U tie": U_TIE,
    ...Object.fromEntries([100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375]
      .map(nominal => [`EDC25-${nominal}`, `EDC25-${nominal}-WP`]))
  });

  const BOLT_FAMILIES = Object.freeze(["Stainless Steel Bolts", "RGM BOLTS", "FAZ II BOLTS", "FAZ II PLUS BOLTS"]);
  const ANCHOR_FAMILIES = Object.freeze(["RGM", "FAZ II", "FAZ II PLUS"]);

  // ---- catalogue ------------------------------------------------------------

  // Outer ties: the selection engine's list when loaded, else the Ties sheet.
  const TIES_SHEET = Object.freeze([
    [100, 108], [125, 133], [150, 158], [175, 183], [200, 208], [225, 233],
    [250, 258], [275, 283], [300, 308], [325, 333], [350, 358], [375, 383]
  ]);

  function outerTieList() {
    const engine = windpost.outerTieSelectionEngine;
    if (engine && Array.isArray(engine.TIE_LIST) && engine.TIE_LIST.length) {
      return engine.TIE_LIST.map(t => ({ name: t.name, nominal_mm: t.nominal_mm, actual_mm: t.actual_mm }));
    }
    return TIES_SHEET.map(([nominal, actual]) => ({ name: `EDC25-${nominal}-WP`, nominal_mm: nominal, actual_mm: actual }));
  }

  // ---- the tie table: capacity per level by tie, post and case ------------
  const TABLE = windpost.tieCapacities || null;
  const CASES = Object.freeze(TABLE && Array.isArray(TABLE.cases) ? [...TABLE.cases]
    : ["U_SS", "U_Cant", "U_Point", "L_SS", "L_Cant", "L_Point", "DU_SS", "DU_Cant", "DU_Point"]);
  const CASE_LABELS = Object.freeze({ SS: "simply supported", Cant: "cantilever UDL", Point: "cantilever point load" });

  // The column a design reads: post family x support x load.
  function caseKey(type, supportCondition, loadType) {
    const family = type === "DU" ? "DU" : type === "L" ? "L" : "U";
    const support = supportCondition === "cantilever"
      ? (loadType === "tipPointLoad" ? "Point" : "Cant")
      : "SS";
    return `${family}_${support}`;
  }

  function caseLabel(key) {
    const [family, support] = String(key).split("_");
    return `${family} ${CASE_LABELS[support] || support}`;
  }

  // A tie's catalogue row of the table. Without the generated table the
  // family figures stand in (old single-strength behaviour).
  function catalogueCases(name) {
    const row = TABLE && TABLE.rows ? TABLE.rows[name] : null;
    const out = {};
    CASES.forEach(key => {
      if (row) { out[key] = row[key] == null ? null : Number(row[key]); return; }
      const family = key.split("_")[0];
      out[key] = family === "DU" ? 2 * Number(FAMILY_STRENGTH.U) : Number(FAMILY_STRENGTH[family]);
    });
    return out;
  }

  // The shear tie carries the I post (no outer tie). The U tie is "both": it
  // ties a U or DU post back to the inner leaf, and in a cavity too tight for
  // the shortest EDC it is the outer tie, with its own row of the table.
  const INNER_TIES = Object.freeze([
    { name: U_TIE, label: U_TIE, kind: "both", posts: "U, DU inner; any outer", nominal_mm: null, actual_mm: 84, width_mm: 21, thickness_mm: 1.2 },
    { name: SHEAR_TIE, label: "Shear Tie", kind: "inner", posts: "L inner; I level", nominal_mm: null, actual_mm: 240, width_mm: 21, thickness_mm: 1.2, catalogue_kN: Number(FAMILY_STRENGTH.I ?? FAMILY_STRENGTH.L) }
  ]);

  function catalogueTies() {
    const profiles = windpost.tieProfiles;
    const profileOf = name => profiles && Array.isArray(profiles.profiles)
      ? profiles.profiles.find(p => p.name === name) : null;
    const outer = outerTieList().map(t => {
      const profile = profileOf(t.name);
      return {
        name: t.name, label: t.name, kind: "outer", posts: "U, L, DU",
        nominal_mm: t.nominal_mm, actual_mm: t.actual_mm,
        width_mm: profile ? profile.width_mm : 21,
        thickness_mm: profile ? profile.thickness_mm : (t.nominal_mm >= 325 ? 1.5 : 1.2),
        cases: catalogueCases(t.name)
      };
    });
    const shear = profiles && profiles.shearTie;
    // The U tie's length is held as a design constant, because it also sets
    // the inner-leaf geometry; the table shows that one figure rather than a
    // second copy of it.
    const uLength = finite(designValues().uTieActualLength_mm);
    return outer.concat(INNER_TIES.map(t => {
      if (t.name === SHEAR_TIE && shear) {
        return { ...t, actual_mm: shear.overallLength_mm, width_mm: shear.width_mm, thickness_mm: shear.thickness_mm };
      }
      if (t.name === U_TIE) {
        const row = TABLE && TABLE.rows ? TABLE.rows[U_TIE] : null;
        return { ...t, nominal_mm: row && row.nominal_mm != null ? row.nominal_mm : t.nominal_mm,
          actual_mm: uLength !== null ? uLength : t.actual_mm, cases: catalogueCases(U_TIE) };
      }
      return { ...t };
    }));
  }

  // A tie added in the page starts with the longest catalogue tie's figures
  // (the lowest L figures), to be edited per case.
  function defaultAddedCases() {
    const outer = catalogueTies().filter(t => t.kind === "outer")
      .sort((a, b) => b.actual_mm - a.actual_mm);
    return { ...(outer[0] ? outer[0].cases : catalogueCases("")) };
  }

  function cleanCases(src, fallback) {
    const out = { ...fallback };
    if (src && typeof src === "object") {
      CASES.forEach(key => {
        const v = finite(src[key]);
        if (v !== null && v > 0 && v <= 1000) out[key] = v;
      });
    }
    return out;
  }

  const PT = (windpost.parameters && windpost.parameters.tie) || {};

  const DESIGN_SPEC = Object.freeze([
    { key: "fy", label: "Allowable stress", hint: "fy in bending = 210 / 1.1 / 1.5", unit: "N/mm²", decimals: 2, min: 1, max: 2000, value: P.fy ?? 127.27 },
    { key: "e", label: "Initial E", hint: "Young's modulus", unit: "kN/mm²", decimals: 0, min: 1, max: 1000, value: P.e ?? 200 },
    { key: "secantFy", label: "Secant fy", hint: "Ramberg-Osgood 0.2 % proof stress", unit: "N/mm²", decimals: 2, min: 1, max: 2000, value: P.secantFy ?? 210 },
    { key: "secantN", label: "Secant exponent", hint: "Ramberg-Osgood n", unit: "", decimals: 2, min: 1, max: 100, value: P.secantN ?? 7 },
    { key: "firstTieSpacing", label: "First tie spacing", hint: "base to first tie", unit: "mm", decimals: 0, min: 1, max: 5000, value: P.firstTieSpacing ?? 225 },
    { key: "standardTieSpacing", label: "Standard tie spacing", hint: "tie to tie", unit: "mm", decimals: 0, min: 1, max: 5000, value: P.standardTieSpacing ?? 225 },
    { key: "apply10mmLimit", label: "10 mm deflection cap", hint: "cap the deflection limit at 10 mm", type: "boolean", value: false },
    // Wall geometry: clearances, embedments and the tie slot connection.
    { key: "uInnerClearance_mm", label: "U post clear of inner leaf", hint: "gap between a U/DU post and the inner leaf", unit: "mm", decimals: 1, min: 0, max: 200, value: PT.uInnerClearance_mm ?? 6 },
    { key: "lInnerLeafEmbedment_mm", label: "L post embedment into inner leaf", hint: "how far an L/I post sits inside the inner leaf", unit: "mm", decimals: 1, min: 0, max: 300, value: PT.lInnerLeafEmbedment_mm ?? 90 },
    { key: "minimumOuterGap_mm", label: "Minimum clear gap to outer leaf", hint: "least space allowed between post and outer leaf", unit: "mm", decimals: 1, min: 0, max: 200, value: PT.minGap_mm ?? 15 },
    { key: "minimumOuterEmbedment_mm", label: "Minimum outer tie embedment", hint: "least tie embedment into the outer leaf", unit: "mm", decimals: 1, min: 0, max: 300, value: PT.minEmbedment_mm ?? 50 },
    { key: "tieNotchLength_mm", label: "Tie notch length", hint: "consumed by the windpost slot", unit: "mm", decimals: 2, min: 0, max: 100, value: PT.notch_mm ?? 7.6 },
    { key: "tieTailBeyondNotch_mm", label: "Tie tail beyond notch", hint: "consumed beyond the notch", unit: "mm", decimals: 2, min: 0, max: 100, value: PT.tailBeyondNotch_mm ?? 11.17 },
    { key: "uTieActualLength_mm", label: "EDC25-U Tie-WP actual length", hint: "the U tie, inner leaf or outer", unit: "mm", decimals: 1, min: 1, max: 500, value: PT.uTieActualLength_mm ?? 84 },
    { key: "uTieInnerEmbedment_mm", label: "EDC25-U Tie-WP inner-leaf embedment", hint: "the U tie in the inner leaf", unit: "mm", decimals: 2, min: 0, max: 500, value: PT.uTieInnerEmbedment_mm ?? 65.23 }
  ]);

  function catalogueAnchors() {
    return (DB.anchors || []).map(a => ({ family: a.family, name: a.name, sku: a.sku, shear: Number(a.shear), tension: Number(a.tension) }));
  }

  function catalogueBoltSkus() {
    return (DB.boltSkus || []).map(r => ({ sku: r.sku, description: r.description || "", counts: { ...(r.counts || {}) } }));
  }

  // Connection codes in the workbook's column order: every code that carries
  // a quantity, then any connection the library adds.
  function boltCodes() {
    const seen = [];
    const add = code => { if (code && !seen.includes(code)) seen.push(code); };
    (DB.boltSkus || []).forEach(r => Object.keys(r.counts || {}).forEach(add));
    (DB.connections || []).forEach(c => add(c.code));
    return seen;
  }

  // ---- override store -------------------------------------------------------

  const empty = () => ({
    version: VERSION,
    ties: {}, tieCases: {}, design: {},
    tieFields: {}, tiesAdded: [], tiesRemoved: [],
    anchors: {}, anchorsAdded: [], anchorsRemoved: [],
    boltSkus: {}, boltSkusAdded: [], boltSkusRemoved: [],
    connectionBolts: {}
  });

  let store = empty();
  let storage = null;
  const listeners = new Set();

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  // Number("") and Number("   ") are both 0, so an emptied box would quietly
  // become a zero constant. A blank is "no value", not zero.
  function finite(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function notify() {
    if (storage) {
      try { storage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (error) { /* storage blocked */ }
    }
    listeners.forEach(fn => { try { fn(); } catch (error) { /* listener error */ } });
  }

  // ---- ties -----------------------------------------------------------------

  const TIE_GEOMETRY = ["nominal_mm", "actual_mm", "width_mm", "thickness_mm"];
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  function tieRows() {
    const rows = catalogueTies()
      .filter(row => !store.tiesRemoved.includes(row.name))
      .map(row => ({ ...row, added: false }));
    store.tiesAdded.forEach(t => rows.push({
      name: t.name, label: t.name, kind: "outer", posts: "U, L, DU",
      nominal_mm: t.nominal_mm, actual_mm: t.actual_mm,
      width_mm: t.width_mm, thickness_mm: t.thickness_mm,
      cases: { ...t.cases }, added: true
    }));
    return rows.map(row => {
      const fields = store.tieFields[row.name] || {};
      const caseEdits = row.added ? {} : (store.tieCases[row.name] || {});
      const capEdited = has(store.ties, row.name);
      const out = { ...row, catalogue: { ...row, cases: row.cases ? { ...row.cases } : undefined } };
      TIE_GEOMETRY.forEach(key => {
        if (Number.isFinite(Number(fields[key]))) out[key] = Number(fields[key]);
      });
      if (row.cases) out.cases = { ...row.cases, ...caseEdits };
      if (row.catalogue_kN !== undefined) out.capacity_kN = capEdited ? store.ties[row.name] : row.catalogue_kN;
      out.edited = capEdited || Object.keys(fields).length > 0 || Object.keys(caseEdits).length > 0 || row.added;
      return out;
    }).sort((a, b) => {
      const rank = row => (row.kind === "both" ? 0 : row.kind === "outer" ? 1 : 2);
      return (rank(a) - rank(b)) || ((Number(a.actual_mm) || 0) - (Number(b.actual_mm) || 0));
    });
  }

  // The outer tie sizes the selection engine actually uses.
  function outerTieSizes() {
    return tieRows().filter(t => t.kind === "outer")
      .map(t => ({ name: t.name, nominal_mm: t.nominal_mm, actual_mm: t.actual_mm }));
  }

  function setTieField(name, key, value) {
    if (!TIE_GEOMETRY.includes(key)) return false;
    const row = tieRows().find(t => t.name === name);
    if (!row) return false;
    // The U tie's length lives in the design constants, so an edit here goes
    // to the same place rather than leaving the two views disagreeing.
    if (name === U_TIE && key === "actual_mm") return setDesign("uTieActualLength_mm", value);
    const v = finite(value);
    if (v === null || v < 0) return false;
    const added = store.tiesAdded.find(t => t.name === name);
    if (added) { added[key] = v; notify(); return true; }
    const o = store.tieFields[name] || (store.tieFields[name] = {});
    if (v === Number(row.catalogue[key])) delete o[key]; else o[key] = v;
    if (!Object.keys(o).length) delete store.tieFields[name];
    notify();
    return true;
  }

  // One cell of the tie table: the level capacity for tie `name` under
  // `key` (U_SS, L_Cant, DU_SS ...). Blank or non-positive is refused.
  function setTieCase(name, key, value) {
    if (!CASES.includes(key)) return false;
    const v = finite(value);
    if (v === null || v <= 0 || v > 1000) return false;
    const added = store.tiesAdded.find(t => t.name === name);
    if (added) { added.cases[key] = v; notify(); return true; }
    const row = catalogueTies().find(t => t.name === name && t.cases);
    if (!row) return false;
    const o = store.tieCases[name] || (store.tieCases[name] = {});
    const catalogue = Number(row.cases[key]);
    if (Number.isFinite(catalogue) && Math.abs(v - catalogue) < 1e-12) delete o[key]; else o[key] = v;
    if (!Object.keys(o).length) delete store.tieCases[name];
    notify();
    return true;
  }

  function tieCase(name, key) {
    const row = tieRows().find(t => t.name === name && t.cases);
    if (!row) return null;
    const v = Number(row.cases[key]);
    return Number.isFinite(v) ? v : null;
  }

  function addTie(row) {
    const name = String(row && row.name || "").trim();
    if (!name) return false;
    if (tieRows().some(t => t.name === name)) return false;
    const actual = finite(row && row.actual_mm);
    if (actual === null || actual <= 0) return false;
    const removedIndex = store.tiesRemoved.indexOf(name);
    if (removedIndex >= 0) store.tiesRemoved.splice(removedIndex, 1);
    store.tiesAdded.push({
      name,
      nominal_mm: finite(row.nominal_mm) ?? actual,
      actual_mm: actual,
      width_mm: finite(row.width_mm) ?? 21,
      thickness_mm: finite(row.thickness_mm) ?? 1.2,
      cases: cleanCases(row && row.cases, defaultAddedCases())
    });
    notify();
    return true;
  }

  function removeTie(name) {
    const addedIndex = store.tiesAdded.findIndex(t => t.name === name);
    if (addedIndex >= 0) store.tiesAdded.splice(addedIndex, 1);
    else if (catalogueTies().some(t => t.name === name && t.kind === "outer")) {
      if (!store.tiesRemoved.includes(name)) store.tiesRemoved.push(name);
      delete store.ties[name]; delete store.tieFields[name]; delete store.tieCases[name];
    } else return false;
    notify();
    return true;
  }

  // The single capacity of a tie that has one: the shear tie, which sets the
  // level of an I post. Table ties are read per case with tieCase().
  function tieCapacity(name) {
    if (has(store.ties, name)) return store.ties[name];
    const row = catalogueTies().find(t => t.name === name);
    return row && row.catalogue_kN !== undefined ? row.catalogue_kN : null;
  }

  function setTieCapacity(name, value) {
    const n = finite(value);
    if (n === null || n <= 0 || n > 1000) return false;
    const row = catalogueTies().find(t => t.name === name && t.catalogue_kN !== undefined);
    if (!row) return false;
    if (Math.abs(n - row.catalogue_kN) < 1e-12) delete store.ties[name];
    else store.ties[name] = n;
    notify();
    return true;
  }

  function innerTieName(type) {
    return type === "L" || type === "I" ? SHEAR_TIE : U_TIE;
  }

  // The capacity of one tie LEVEL: the cell of the tie table for the outer
  // tie the wall selected, in the column of the post and case. An I post has
  // no outer tie and takes the shear tie's capacity. Where no outer tie is
  // known (the wall does not fit) the lowest figure any tie gives for that
  // case stands in, so a capacity is still shown for the unsuitable section.
  function levelCapacity(type, outerTie, supportCondition, loadType) {
    if (type === "I") return tieCapacity(SHEAR_TIE);
    const key = caseKey(type, supportCondition, loadType);
    const own = outerTie && outerTie !== "None" ? tieCase(outerTie, key) : null;
    if (own !== null && own > 0) return own;
    return familyCapacity(type, supportCondition, loadType);
  }

  // The lowest level capacity any tie gives for the case (no wall known).
  function familyCapacity(type, supportCondition, loadType) {
    if (type === "I") return tieCapacity(SHEAR_TIE);
    const key = caseKey(type, supportCondition, loadType);
    const all = tieRows().filter(t => t.cases).map(t => Number(t.cases[key]))
      .filter(v => Number.isFinite(v) && v > 0);
    return all.length ? Math.min(...all) : null;
  }

  // ---- design assumptions ---------------------------------------------------

  function designSpec() {
    return DESIGN_SPEC.map(d => {
      const edited = Object.prototype.hasOwnProperty.call(store.design, d.key);
      return { ...d, catalogue: d.value, current: edited ? store.design[d.key] : d.value, edited };
    });
  }

  function designValues() {
    const out = {};
    DESIGN_SPEC.forEach(d => {
      out[d.key] = Object.prototype.hasOwnProperty.call(store.design, d.key) ? store.design[d.key] : d.value;
    });
    return out;
  }

  function setDesign(key, value) {
    const spec = DESIGN_SPEC.find(d => d.key === key);
    if (!spec) return false;
    let v;
    if (spec.type === "boolean") v = Boolean(value);
    else {
      v = finite(value);
      if (v === null || v < spec.min || v > spec.max) return false;
    }
    if (v === spec.value) delete store.design[key];
    else store.design[key] = v;
    notify();
    return true;
  }

  // ---- anchors --------------------------------------------------------------

  function anchors() {
    const rows = catalogueAnchors()
      .filter(a => !store.anchorsRemoved.includes(a.sku))
      .map(a => {
        const o = store.anchors[a.sku];
        return { ...a, catalogue: { shear: a.shear, tension: a.tension },
          shear: o && o.shear != null ? o.shear : a.shear,
          tension: o && o.tension != null ? o.tension : a.tension,
          edited: Boolean(o), added: false };
      });
    store.anchorsAdded.forEach(a => rows.push({ ...clone(a), catalogue: null, edited: true, added: true }));
    return rows;
  }

  function setAnchor(sku, values) {
    const added = store.anchorsAdded.find(a => a.sku === sku);
    const target = added || catalogueAnchors().find(a => a.sku === sku);
    if (!target) return false;
    const shear = values.shear == null ? null : finite(values.shear);
    const tension = values.tension == null ? null : finite(values.tension);
    if ((values.shear != null && (shear === null || shear < 0)) || (values.tension != null && (tension === null || tension < 0))) return false;
    if (added) {
      if (shear !== null) added.shear = shear;
      if (tension !== null) added.tension = tension;
    } else {
      const o = { ...(store.anchors[sku] || {}) };
      if (shear !== null) o.shear = shear;
      if (tension !== null) o.tension = tension;
      if (o.shear === target.shear) delete o.shear;
      if (o.tension === target.tension) delete o.tension;
      if (Object.keys(o).length) store.anchors[sku] = o; else delete store.anchors[sku];
    }
    notify();
    return true;
  }

  function addAnchor(row) {
    const sku = String(row && row.sku || "").trim();
    const family = String(row && row.family || "").trim();
    const shear = finite(row && row.shear), tension = finite(row && row.tension);
    if (!sku || !ANCHOR_FAMILIES.includes(family) || shear === null || tension === null || shear < 0 || tension < 0) return false;
    if (anchors().some(a => a.sku === sku)) return false;
    const removedIndex = store.anchorsRemoved.indexOf(sku);
    if (removedIndex >= 0) store.anchorsRemoved.splice(removedIndex, 1);
    store.anchorsAdded.push({ family, name: String(row.name || sku).trim(), sku, shear, tension });
    notify();
    return true;
  }

  function removeAnchor(sku) {
    const addedIndex = store.anchorsAdded.findIndex(a => a.sku === sku);
    if (addedIndex >= 0) store.anchorsAdded.splice(addedIndex, 1);
    else if (catalogueAnchors().some(a => a.sku === sku)) {
      if (!store.anchorsRemoved.includes(sku)) store.anchorsRemoved.push(sku);
      delete store.anchors[sku];
    } else return false;
    notify();
    return true;
  }

  // ---- bolt SKUs and quantities --------------------------------------------

  function boltSkus() {
    const rows = catalogueBoltSkus()
      .filter(r => !store.boltSkusRemoved.includes(r.sku))
      .map(r => {
        const o = store.boltSkus[r.sku];
        const counts = { ...r.counts, ...((o && o.counts) || {}) };
        return { sku: r.sku, description: o && o.description != null ? o.description : r.description,
          counts, catalogue: { description: r.description, counts: r.counts },
          edited: Boolean(o), added: false };
      });
    store.boltSkusAdded.forEach(r => rows.push({ ...clone(r), catalogue: null, edited: true, added: true }));
    return rows;
  }

  function boltSku(sku) {
    return boltSkus().find(r => r.sku === sku) || null;
  }

  function setBoltSku(sku, values) {
    const added = store.boltSkusAdded.find(r => r.sku === sku);
    const base = added || catalogueBoltSkus().find(r => r.sku === sku);
    if (!base) return false;
    if (added) {
      if (values.description != null) added.description = String(values.description);
      if (values.counts) Object.keys(values.counts).forEach(code => {
        const n = finite(values.counts[code]);
        if (n !== null && n >= 0) added.counts[code] = Math.round(n);
      });
    } else {
      const o = store.boltSkus[sku] ? clone(store.boltSkus[sku]) : { counts: {} };
      if (values.description != null) {
        if (String(values.description) === base.description) delete o.description;
        else o.description = String(values.description);
      }
      if (values.counts) Object.keys(values.counts).forEach(code => {
        const n = finite(values.counts[code]);
        if (n === null || n < 0) return;
        const rounded = Math.round(n);
        if (rounded === (Number(base.counts[code]) || 0)) delete o.counts[code];
        else o.counts[code] = rounded;
      });
      if (o.description == null && !Object.keys(o.counts).length) delete store.boltSkus[sku];
      else store.boltSkus[sku] = o;
    }
    notify();
    return true;
  }

  function addBoltSku(row) {
    const sku = String(row && row.sku || "").trim();
    if (!sku || boltSkus().some(r => r.sku === sku)) return false;
    const removedIndex = store.boltSkusRemoved.indexOf(sku);
    if (removedIndex >= 0) store.boltSkusRemoved.splice(removedIndex, 1);
    const counts = {};
    Object.keys((row && row.counts) || {}).forEach(code => {
      const n = finite(row.counts[code]);
      if (n !== null && n >= 0) counts[code] = Math.round(n);
    });
    store.boltSkusAdded.push({ sku, description: String(row && row.description || ""), counts });
    notify();
    return true;
  }

  function removeBoltSku(sku) {
    const addedIndex = store.boltSkusAdded.findIndex(r => r.sku === sku);
    if (addedIndex >= 0) store.boltSkusAdded.splice(addedIndex, 1);
    else if (catalogueBoltSkus().some(r => r.sku === sku)) {
      if (!store.boltSkusRemoved.includes(sku)) store.boltSkusRemoved.push(sku);
      delete store.boltSkus[sku];
    } else return false;
    notify();
    return true;
  }

  // ---- the bolt each connection uses ----------------------------------------

  function connectionBoltRows() {
    return (DB.connections || []).map(c => {
      const o = store.connectionBolts[c.code] || {};
      const bolts = {};
      BOLT_FAMILIES.forEach(f => { bolts[f] = f in o ? o[f] : ((c.bolts && c.bolts[f]) || "N/A"); });
      return { code: c.code, description: c.description, family: c.family, position: c.position,
        materialClass: c.materialClass, postBolt: c.postBolt, anchorRole: c.anchorRole || "",
        bolts, catalogue: { ...(c.bolts || {}) }, edited: Object.keys(o).length > 0 };
    });
  }

  function connectionBolt(code, family) {
    const o = store.connectionBolts[code];
    if (o && family in o) return o[family];
    const c = (DB.connections || []).find(x => x.code === code);
    return c && c.bolts ? (c.bolts[family] || "N/A") : "N/A";
  }

  function setConnectionBolt(code, family, sku) {
    const c = (DB.connections || []).find(x => x.code === code);
    if (!c || !BOLT_FAMILIES.includes(family)) return false;
    const value = String(sku || "N/A").trim() || "N/A";
    const catalogueValue = (c.bolts && c.bolts[family]) || "N/A";
    const o = { ...(store.connectionBolts[code] || {}) };
    if (value === catalogueValue) delete o[family]; else o[family] = value;
    if (Object.keys(o).length) store.connectionBolts[code] = o; else delete store.connectionBolts[code];
    notify();
    return true;
  }

  // ---- summary, persistence -------------------------------------------------

  function edits() {
    const lines = [];
    const fmt = (v, d = 3) => Number(v).toFixed(d);
    tieRows().forEach(t => {
      if (t.added) {
        lines.push(`Tie ${t.name} added: ${fmt(t.actual_mm, 1)} mm actual; per level ` +
          CASES.filter(k => Number.isFinite(Number(t.cases[k]))).map(k => `${caseLabel(k)} ${fmt(t.cases[k])}`).join(", ") + " kN");
        return;
      }
      if (!t.edited) return;
      if (t.catalogue_kN !== undefined && Number(t.capacity_kN) !== Number(t.catalogue_kN)) {
        lines.push(`${t.label} capacity ${fmt(t.catalogue_kN)} -> ${fmt(t.capacity_kN)} kN`);
      }
      if (t.cases && t.catalogue.cases) {
        CASES.forEach(key => {
          const was = Number(t.catalogue.cases[key]), now = Number(t.cases[key]);
          if (Number.isFinite(now) && was !== now) {
            lines.push(`${t.label} ${caseLabel(key)} level ${Number.isFinite(was) ? fmt(was) : "blank"} -> ${fmt(now)} kN`);
          }
        });
      }
      TIE_GEOMETRY.forEach(key => {
        const was = Number(t.catalogue[key]), now = Number(t[key]);
        if (Number.isFinite(was) && Number.isFinite(now) && was !== now) {
          lines.push(`${t.label} ${key.replace("_mm", "")} ${fmt(was, 2)} -> ${fmt(now, 2)} mm`);
        }
      });
    });
    store.tiesRemoved.forEach(name => lines.push(`Tie ${name} removed`));
    designSpec().filter(d => d.edited).forEach(d => lines.push(`${d.label} ${d.type === "boolean" ? (d.catalogue ? "on" : "off") : fmt(d.catalogue, d.decimals)} -> ${d.type === "boolean" ? (d.current ? "on" : "off") : fmt(d.current, d.decimals)}${d.unit ? " " + d.unit : ""}`));
    anchors().forEach(a => {
      if (a.added) lines.push(`Anchor ${a.name} (${a.sku}) added: shear ${fmt(a.shear, 1)}, tension ${fmt(a.tension, 1)} kN`);
      else if (a.edited) lines.push(`Anchor ${a.name} shear ${fmt(a.catalogue.shear, 1)} -> ${fmt(a.shear, 1)}, tension ${fmt(a.catalogue.tension, 1)} -> ${fmt(a.tension, 1)} kN`);
    });
    store.anchorsRemoved.forEach(sku => lines.push(`Anchor ${sku} removed`));
    boltSkus().forEach(r => {
      if (r.added) lines.push(`Bolt ${r.sku} added${Object.keys(r.counts).length ? " (" + Object.keys(r.counts).filter(c => r.counts[c] > 0).map(c => `${c}: ${r.counts[c]}`).join(", ") + ")" : ""}`);
      else if (r.edited) {
        const o = store.boltSkus[r.sku] || {};
        if (o.description != null) lines.push(`Bolt ${r.sku} description edited`);
        Object.keys(o.counts || {}).forEach(code => lines.push(`Bolt ${r.sku} quantity under ${code} ${Number(r.catalogue.counts[code]) || 0} -> ${o.counts[code]}`));
      }
    });
    store.boltSkusRemoved.forEach(sku => lines.push(`Bolt ${sku} removed`));
    Object.keys(store.connectionBolts).forEach(code => {
      Object.keys(store.connectionBolts[code]).forEach(family => {
        const c = (DB.connections || []).find(x => x.code === code);
        lines.push(`${code} ${family}: ${(c && c.bolts && c.bolts[family]) || "N/A"} -> ${store.connectionBolts[code][family]}`);
      });
    });
    return {
      count: lines.length,
      lines,
      byArea: {
        ties: Object.keys(store.ties).length + Object.keys(store.tieCases).reduce((n, k) => n + Object.keys(store.tieCases[k]).length, 0),
        design: Object.keys(store.design).length,
        anchors: Object.keys(store.anchors).length + store.anchorsAdded.length + store.anchorsRemoved.length,
        boltSkus: Object.keys(store.boltSkus).length + store.boltSkusAdded.length + store.boltSkusRemoved.length,
        connectionBolts: Object.keys(store.connectionBolts).length
      }
    };
  }

  function reset(area) {
    const fresh = empty();
    if (!area) store = fresh;
    else if (area === "ties") { store.ties = {}; store.tieCases = {}; store.tieFields = {}; store.tiesAdded = []; store.tiesRemoved = []; }
    else if (area === "design") store.design = {};
    else if (area === "anchors") { store.anchors = {}; store.anchorsAdded = []; store.anchorsRemoved = []; }
    else if (area === "boltSkus") { store.boltSkus = {}; store.boltSkusAdded = []; store.boltSkusRemoved = []; }
    else if (area === "connectionBolts") store.connectionBolts = {};
    else return false;
    notify();
    return true;
  }

  function serialize() {
    return clone(store);
  }

  // A store written before the U tie was renamed keys its edits on the old
  // name, so those keys are moved across rather than silently dropped.
  function renameLegacyTies(value) {
    let src;
    // restore() accepts anything, so a value that will not clone is handed
    // back untouched for the field-by-field checks below to reject.
    try { src = clone(value); } catch (error) { return value; }
    Object.keys(LEGACY_TIE_NAMES).forEach(was => {
      const now = LEGACY_TIE_NAMES[was];
      if (src.ties && Object.prototype.hasOwnProperty.call(src.ties, was)) {
        if (!Object.prototype.hasOwnProperty.call(src.ties, now)) src.ties[now] = src.ties[was];
        delete src.ties[was];
      }
      if (src.tieFields && Object.prototype.hasOwnProperty.call(src.tieFields, was)) {
        if (!Object.prototype.hasOwnProperty.call(src.tieFields, now)) src.tieFields[now] = src.tieFields[was];
        delete src.tieFields[was];
      }
      if (src.tieCases && Object.prototype.hasOwnProperty.call(src.tieCases, was)) {
        if (!Object.prototype.hasOwnProperty.call(src.tieCases, now)) src.tieCases[now] = src.tieCases[was];
        delete src.tieCases[was];
      }
      if (Array.isArray(src.tiesRemoved)) {
        src.tiesRemoved = src.tiesRemoved.map(n => (n === was ? now : n));
      }
    });
    return src;
  }

  // Accepts a serialized store (or null to clear). Unknown keys and bad
  // values are dropped, so a hand-edited file cannot break the engines.
  function restore(value) {
    const fresh = empty();
    if (value && typeof value === "object") {
      const src = renameLegacyTies(value);
      const ties = catalogueTies();
      // Single capacities survive only for a tie that still has one (the
      // shear tie). Older stores held one capacity per EDC tie under the
      // min(inner, outer) rule; the tie table replaced that, so those are
      // dropped rather than guessed into a table column.
      Object.keys(src.ties || {}).forEach(name => {
        const n = finite(src.ties[name]);
        if (ties.some(t => t.name === name && t.catalogue_kN !== undefined) && n !== null && n > 0) fresh.ties[name] = n;
      });
      Object.keys(src.tieCases || {}).forEach(name => {
        const row = ties.find(t => t.name === name && t.cases);
        const o = src.tieCases[name];
        if (!row || !o || typeof o !== "object") return;
        const out = {};
        CASES.forEach(key => {
          const n = finite(o[key]);
          if (n !== null && n > 0 && n <= 1000 && n !== Number(row.cases[key])) out[key] = n;
        });
        if (Object.keys(out).length) fresh.tieCases[name] = out;
      });
      (Array.isArray(src.tiesRemoved) ? src.tiesRemoved : []).forEach(name => {
        if (ties.some(t => t.name === name)) fresh.tiesRemoved.push(String(name));
      });
      (Array.isArray(src.tiesAdded) ? src.tiesAdded : []).forEach(row => {
        const name = String(row && row.name || "").trim();
        const actual = finite(row && row.actual_mm);
        if (!name || actual === null || actual <= 0) return;
        if (fresh.tiesAdded.some(t => t.name === name)) return;
        fresh.tiesAdded.push({
          name, actual_mm: actual,
          nominal_mm: finite(row.nominal_mm) ?? actual,
          width_mm: finite(row.width_mm) ?? 21,
          thickness_mm: finite(row.thickness_mm) ?? 1.2,
          cases: cleanCases(row.cases, defaultAddedCases())
        });
      });
      Object.keys(src.tieFields || {}).forEach(name => {
        const o = src.tieFields[name] || {}; const out = {};
        TIE_GEOMETRY.forEach(key => {
          const n = finite(o[key]);
          if (n !== null && n >= 0) out[key] = n;
        });
        if (Object.keys(out).length) fresh.tieFields[name] = out;
      });
      Object.keys(src.design || {}).forEach(key => {
        const spec = DESIGN_SPEC.find(d => d.key === key);
        if (!spec) return;
        if (spec.type === "boolean") fresh.design[key] = Boolean(src.design[key]);
        else { const n = finite(src.design[key]); if (n !== null && n >= spec.min && n <= spec.max) fresh.design[key] = n; }
      });
      Object.keys(src.anchors || {}).forEach(sku => {
        const o = src.anchors[sku] || {}; const out = {};
        if (finite(o.shear) !== null) out.shear = finite(o.shear);
        if (finite(o.tension) !== null) out.tension = finite(o.tension);
        if (Object.keys(out).length) fresh.anchors[sku] = out;
      });
      (src.anchorsAdded || []).forEach(a => {
        if (a && a.sku && ANCHOR_FAMILIES.includes(a.family) && finite(a.shear) !== null && finite(a.tension) !== null) {
          fresh.anchorsAdded.push({ family: a.family, name: String(a.name || a.sku), sku: String(a.sku), shear: finite(a.shear), tension: finite(a.tension) });
        }
      });
      (src.anchorsRemoved || []).forEach(sku => { if (typeof sku === "string") fresh.anchorsRemoved.push(sku); });
      Object.keys(src.boltSkus || {}).forEach(sku => {
        const o = src.boltSkus[sku] || {}; const out = { counts: {} };
        if (o.description != null) out.description = String(o.description);
        Object.keys(o.counts || {}).forEach(code => { const n = finite(o.counts[code]); if (n !== null && n >= 0) out.counts[code] = Math.round(n); });
        if (out.description != null || Object.keys(out.counts).length) fresh.boltSkus[sku] = out;
      });
      (src.boltSkusAdded || []).forEach(r => {
        if (!r || !r.sku) return;
        const counts = {};
        Object.keys(r.counts || {}).forEach(code => { const n = finite(r.counts[code]); if (n !== null && n >= 0) counts[code] = Math.round(n); });
        fresh.boltSkusAdded.push({ sku: String(r.sku), description: String(r.description || ""), counts });
      });
      (src.boltSkusRemoved || []).forEach(sku => { if (typeof sku === "string") fresh.boltSkusRemoved.push(sku); });
      Object.keys(src.connectionBolts || {}).forEach(code => {
        const o = src.connectionBolts[code] || {}; const out = {};
        BOLT_FAMILIES.forEach(f => { if (typeof o[f] === "string" && o[f].trim()) out[f] = o[f].trim(); });
        if (Object.keys(out).length) fresh.connectionBolts[code] = out;
      });
    }
    store = fresh;
    notify();
    return true;
  }

  // Bind a Storage (localStorage): reads any saved edits now, writes on
  // every change. Missing or blocked storage is fine.
  function load(target) {
    storage = target && typeof target.getItem === "function" ? target : null;
    if (!storage) return false;
    try {
      const text = storage.getItem(STORAGE_KEY);
      if (!text) return false;
      const parsed = JSON.parse(text);
      const saved = storage;
      storage = null;              // restore() must not write back while loading
      restore(parsed);
      storage = saved;
      return true;
    } catch (error) {
      return false;
    }
  }

  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  windpost.designData = Object.freeze({
    VERSION, STORAGE_KEY, BOLT_FAMILIES, ANCHOR_FAMILIES,
    CASES, caseKey, caseLabel,
    tieRows, tieCase, setTieCase, tieCapacity, setTieCapacity, innerTieName, levelCapacity, familyCapacity,
    designSpec, designValues, setDesign,
    outerTieSizes, setTieField, addTie, removeTie,
    anchors, setAnchor, addAnchor, removeAnchor,
    boltSkus, boltSku, setBoltSku, addBoltSku, removeBoltSku, boltCodes,
    connectionBoltRows, connectionBolt, setConnectionBolt,
    edits, reset, serialize, restore, load, subscribe
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = windpost.designData;
  }
})(typeof window !== "undefined" ? window : globalThis);
