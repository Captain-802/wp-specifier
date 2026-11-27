(function initialiseDesignDataEditor(global) {
  "use strict";

  // The design-data editor: the workbook's Ties, Constants, Bolts (anchors +
  // SKU quantities) and Connections (bolt per family) tables, editable in
  // place. Talks only to windpost.designData; the page re-runs the
  // selection through onChange. No inline handlers (CSP-safe).

  const windpost = global.Windpost = global.Windpost || {};

  const TABS = Object.freeze([
    { key: "ties", label: "Ties", area: "ties" },
    { key: "design", label: "Design constants", area: "design" },
    { key: "anchors", label: "Anchors", area: "anchors" },
    { key: "boltSkus", label: "Bolt SKUs & quantities", area: "boltSkus" },
    { key: "connectionBolts", label: "Connection bolts", area: "connectionBolts" }
  ]);

  const escape = value => String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const num = (value, decimals) => Number.isFinite(Number(value)) ? Number(value).toFixed(decimals) : "";

  function mount(host, options) {
    const data = windpost.designData;
    if (!host || !data) return null;
    const onChange = options && typeof options.onChange === "function" ? options.onChange : () => {};
    let active = "design";  // open on the constants, the most-edited table
    let notice = "";

    // The owner's tie table: one row per outer tie, the capacity of one tie
    // LEVEL (kN) per post and case. DU is simply supported only, so its
    // cantilever columns are not shown.
    function tiesPanel() {
      const rows = data.tieRows();
      const cases = data.CASES.filter(k => k !== "DU_Cant" && k !== "DU_Point");
      const caseHead = k => {
        const [family, support] = k.split("_");
        return `${family}<br><small>${support === "SS" ? "SS" : support === "Cant" ? "Cant UDL" : "Point"}</small>`;
      };
      const geo = (t, key, step) => `<td class="num"><input type="number" step="${step}" min="0" value="${escape(t[key])}" data-area="ties" data-field="${key}" data-key="${escape(t.name)}" aria-label="${escape(t.label)} ${key}"></td>`;
      const caseCell = (t, k) => {
        const was = t.catalogue && t.catalogue.cases ? t.catalogue.cases[k] : null;
        const changed = !t.added && Number.isFinite(Number(t.cases[k])) && Number(t.cases[k]) !== Number(was);
        return `<td class="num${changed ? " dd-cell-edited" : ""}"><input type="number" step="0.001" min="0" value="${t.cases[k] == null ? "" : escape(t.cases[k])}" data-area="ties" data-field="case" data-case="${k}" data-key="${escape(t.name)}" aria-label="${escape(t.label)} ${escape(data.caseLabel(k))} kN per level"${changed ? ` title="catalogue ${was == null ? "blank" : escape(was)}"` : ""}></td>`;
      };
      const line = t => `<tr class="${t.edited ? "is-edited" : ""}">
        <td class="dd-name">${escape(t.label)}${t.added ? ' <b class="badge is-edited">added</b>' : ""}</td>
        <td class="num">${t.kind === "both" ? escape(t.nominal_mm ?? "") : `<input type="number" step="1" min="0" value="${escape(t.nominal_mm)}" data-area="ties" data-field="nominal_mm" data-key="${escape(t.name)}" aria-label="${escape(t.label)} nominal">`}</td>
        ${geo(t, "actual_mm", "0.01")}
        ${geo(t, "width_mm", "0.1")}
        ${geo(t, "thickness_mm", "0.01")}
        ${cases.map(k => caseCell(t, k)).join("")}
        <td>${t.kind === "outer"
          ? `<button type="button" class="dd-remove" data-action="remove-tie" data-key="${escape(t.name)}" aria-label="Remove ${escape(t.label)}">Remove</button>`
          : ""}</td>
      </tr>`;
      const shear = rows.filter(t => t.kind === "inner").map(t => `<tr class="${t.edited ? "is-edited" : ""}">
        <td class="dd-name">${escape(t.label)}</td>
        <td class="num">&mdash;</td>
        ${geo(t, "actual_mm", "0.01")}
        ${geo(t, "width_mm", "0.1")}
        ${geo(t, "thickness_mm", "0.01")}
        <td class="num"><input type="number" step="0.001" min="0" value="${num(t.capacity_kN, 3)}" data-area="ties" data-field="capacity_kN" data-key="${escape(t.name)}" aria-label="${escape(t.label)} I post level capacity kN"></td>
        <td colspan="${cases.length}">I post level (no outer tie); catalogue ${num(t.catalogue_kN, 3)} kN. Also the L post's inner tie.</td>
      </tr>`).join("");
      const width = 5 + cases.length + 1;
      return `<div class="dd-table-wrap"><table class="dd-table dd-tie-table">
        <thead><tr><th>Tie</th><th>Nominal (mm)</th><th>Actual (mm)</th><th>Width (mm)</th><th>Thk (mm)</th>${cases.map(k => `<th class="num">${caseHead(k)}</th>`).join("")}<th></th></tr></thead>
        <tbody><tr class="dd-group"><td colspan="${width}">Outer-leaf ties &mdash; capacity of one tie level (kN)</td></tr>
        ${rows.filter(t => t.kind === "both").map(line).join("")}
        ${rows.filter(t => t.kind === "outer").map(line).join("")}
        <tr class="dd-add" data-form="tie">
          <td class="dd-name"><input type="text" data-add="name" placeholder="EDC25-400-WP" aria-label="New tie name"></td>
          <td class="num"><input type="number" step="1" min="0" data-add="nominal_mm" placeholder="400" aria-label="New tie nominal"></td>
          <td class="num"><input type="number" step="0.01" min="0" data-add="actual_mm" placeholder="408" aria-label="New tie actual length"></td>
          <td class="num"><input type="number" step="0.1" min="0" data-add="width_mm" placeholder="21" aria-label="New tie width"></td>
          <td class="num"><input type="number" step="0.01" min="0" data-add="thickness_mm" placeholder="1.5" aria-label="New tie thickness"></td>
          <td colspan="${cases.length}"><small>A new tie starts with the longest tie's figures; edit them in its row.</small></td>
          <td><button type="button" class="secondary-button" data-action="add-tie">Add tie</button></td>
        </tr>
        <tr class="dd-group"><td colspan="${width}">Inner-leaf tie</td></tr>
        ${shear}</tbody></table></div>
        <p class="dd-note">The outer tie the wall selects picks the <strong>row</strong>; the post and case pick the <strong>column</strong>; that cell is the capacity of one tie level, and the tie capacity is levels &times; that figure. SS = simply supported, Cant UDL = cantilever with a uniform load, Point = cantilever with a top point load, which the ties do not carry (hence the high figure). A DU's two ties on each face are inside its figure. The selector picks the shortest tie whose <strong>actual length</strong> reaches the outer leaf, trying the EDC25-U Tie-WP first; its length is the design constant, so editing it here or there is the same figure.</p>`;
    }

    function designPanel() {
      const rows = data.designSpec().map(d => `<tr class="${d.edited ? "is-edited" : ""}">
        <td class="dd-name">${escape(d.label)}<small>${escape(d.hint)}</small></td>
        <td class="num">${d.type === "boolean"
          ? `<input type="checkbox" ${d.current ? "checked" : ""} data-area="design" data-key="${escape(d.key)}" aria-label="${escape(d.label)}">`
          : `<input type="number" step="any" min="${d.min}" max="${d.max}" value="${num(d.current, d.decimals)}" data-area="design" data-key="${escape(d.key)}" aria-label="${escape(d.label)}">`}</td>
        <td>${escape(d.unit)}</td>
        <td class="num dd-catalogue">${d.type === "boolean" ? (d.catalogue ? "on" : "off") : num(d.catalogue, d.decimals)}</td>
      </tr>`).join("");
      return `<div class="dd-table-wrap"><table class="dd-table dd-narrow">
        <thead><tr><th>Constant</th><th>Value</th><th>Unit</th><th>Catalogue</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    }

    function anchorsPanel() {
      const rows = data.anchors().map(a => `<tr class="${a.edited ? "is-edited" : ""}${a.added ? " is-added" : ""}">
        <td>${escape(a.family)}</td>
        <td class="dd-name">${escape(a.name)}</td>
        <td>${escape(a.sku)}</td>
        <td class="num"><input type="number" step="0.1" min="0" value="${num(a.shear, 1)}" data-area="anchors" data-key="${escape(a.sku)}" data-field="shear" aria-label="${escape(a.name)} shear kN"></td>
        <td class="num"><input type="number" step="0.1" min="0" value="${num(a.tension, 1)}" data-area="anchors" data-key="${escape(a.sku)}" data-field="tension" aria-label="${escape(a.name)} tension kN"></td>
        <td class="num dd-catalogue">${a.catalogue ? `${num(a.catalogue.shear, 1)} / ${num(a.catalogue.tension, 1)}` : "added"}</td>
        <td><button type="button" class="dd-remove" data-action="remove-anchor" data-key="${escape(a.sku)}" title="Remove this anchor">&times;</button></td>
      </tr>`).join("");
      const families = data.ANCHOR_FAMILIES.map(f => `<option value="${escape(f)}">${escape(f)}</option>`).join("");
      return `<div class="dd-table-wrap"><table class="dd-table">
        <thead><tr><th>Family</th><th>Anchor</th><th>SKU</th><th>Shear (kN)</th><th>Tension (kN)</th><th>Catalogue shear / tension</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <div class="dd-add" data-form="anchor">
          <select data-add="family" aria-label="New anchor family">${families}</select>
          <input type="text" data-add="name" placeholder="Anchor (e.g. RGM 20)" aria-label="New anchor name">
          <input type="text" data-add="sku" placeholder="SKU" aria-label="New anchor SKU">
          <input type="number" step="0.1" min="0" data-add="shear" placeholder="Shear kN" aria-label="New anchor shear">
          <input type="number" step="0.1" min="0" data-add="tension" placeholder="Tension kN" aria-label="New anchor tension">
          <button type="button" class="secondary-button" data-action="add-anchor">Add anchor</button>
        </div>
        <p class="dd-note">Anchors are chosen by load: the smallest anchor of the selected family whose capacity (tension or shear, per the connection) satisfies final ULS capacity / 2 &le; 2 &times; capacity. The size in the SKU name (M10, M12 ...) sets the M12-minimum rule for slotted plates.</p>`;
    }

    function boltSkusPanel() {
      const codes = data.boltCodes();
      const rows = data.boltSkus().map(r => `<tr class="${r.edited ? "is-edited" : ""}${r.added ? " is-added" : ""}">
        <th class="dd-sticky dd-name">${escape(r.sku)}</th>
        <td class="dd-desc"><input type="text" value="${escape(r.description)}" data-area="boltSkus" data-key="${escape(r.sku)}" data-field="description" aria-label="${escape(r.sku)} description"></td>
        ${codes.map(code => `<td class="num"><input type="number" step="1" min="0" value="${Number(r.counts[code]) || 0}" data-area="boltSkus" data-key="${escape(r.sku)}" data-field="count" data-code="${escape(code)}" aria-label="${escape(r.sku)} quantity under ${escape(code)}"></td>`).join("")}
        <td><button type="button" class="dd-remove" data-action="remove-bolt" data-key="${escape(r.sku)}" title="Remove this bolt">&times;</button></td>
      </tr>`).join("");
      return `<div class="dd-table-wrap dd-matrix-wrap"><table class="dd-table dd-matrix">
        <thead><tr><th class="dd-sticky">SKU</th><th>Description</th>${codes.map(c => `<th class="dd-code">${escape(c)}</th>`).join("")}<th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <div class="dd-add" data-form="bolt">
          <input type="text" data-add="sku" placeholder="SKU (e.g. KM12/120  M12X120 Set Screw)" aria-label="New bolt SKU">
          <input type="text" data-add="description" placeholder="Description" aria-label="New bolt description">
          <button type="button" class="secondary-button" data-action="add-bolt">Add bolt</button>
        </div>
        <p class="dd-note">Quantity of each SKU supplied under every connection code, as the workbook's Bolts sheet. A new SKU starts at 0 everywhere: type its quantities, then choose it for a connection under <em>Connection bolts</em>. Anchors (RG / FAZ) take their quantity from here too when it is listed, else 2.</p>`;
    }

    function connectionBoltsPanel() {
      const skus = data.boltSkus().map(r => r.sku);
      const families = data.BOLT_FAMILIES;
      const optionsFor = (current) => {
        const list = ["N/A", "WELD", ...skus];
        if (current && !list.includes(current)) list.push(current);
        return list.map(v => `<option value="${escape(v)}" ${v === current ? "selected" : ""}>${escape(v)}</option>`).join("");
      };
      const rows = data.connectionBoltRows().map(c => `<tr class="${c.edited ? "is-edited" : ""}">
        <th class="dd-sticky dd-name">${escape(c.code)}</th>
        <td>${escape(c.description)}<small>${escape(c.family)} · ${escape(c.position)}${c.materialClass ? " · " + escape(c.materialClass) : ""}${c.anchorRole ? " · anchor by " + escape(c.anchorRole) : ""}</small></td>
        <td>${escape(c.postBolt || "")}</td>
        ${families.map(f => `<td><select data-area="connectionBolts" data-key="${escape(c.code)}" data-field="${escape(f)}" aria-label="${escape(c.code)} ${escape(f)}">${optionsFor(c.bolts[f])}</select>${c.catalogue[f] && c.catalogue[f] !== c.bolts[f] ? `<small class="dd-catalogue">was ${escape(c.catalogue[f])}</small>` : ""}</td>`).join("")}
      </tr>`).join("");
      return `<div class="dd-table-wrap dd-matrix-wrap"><table class="dd-table dd-matrix">
        <thead><tr><th class="dd-sticky">Code</th><th>Fixing</th><th>Post bolt</th>${families.map(f => `<th>${escape(f)}</th>`).join("")}</tr></thead>
        <tbody>${rows}</tbody></table></div>
        <p class="dd-note">The SKU a connection is supplied with under each bolt family. Connections into concrete pick their anchor by load from the Anchors table instead (the RGM / FAZ columns then only need to be different from N/A to offer that family).</p>`;
    }

    function render() {
      const edits = data.edits();
      // Anchors, bolt SKUs and connection bolts belong to the connection work,
      // which is switched off for this release, so only the two tables that
      // drive selection are shown — stacked, not behind tabs.
      const SHOWN = ["design", "ties"].map(k => TABS.find(t => t.key === k)).filter(Boolean);
      const panels = { ties: tiesPanel, design: designPanel, anchors: anchorsPanel,
                       boltSkus: boltSkusPanel, connectionBolts: connectionBoltsPanel };
      const sections = SHOWN.map(t => {
        const count = edits.byArea[t.area] || 0;
        return `<section class="dd-section">
          <div class="dd-section-head">
            <h4>${escape(t.label)}${count ? ` <b class="badge is-edited">${count}</b>` : ""}</h4>
            <button type="button" class="secondary-button" data-action="reset-area" data-key="${t.key}">Reset ${escape(t.label.toLowerCase())}</button>
          </div>
          ${panels[t.key]()}
        </section>`;
      }).join("");
      host.innerHTML = `<div class="dd-toolbar">
          <span class="dd-status">${edits.count ? `${edits.count} value${edits.count === 1 ? "" : "s"} edited` : "Catalogue values"}</span>
          <button type="button" class="secondary-button" data-action="reset-all">Reset all to catalogue</button>
        </div>
        ${notice ? `<p class="dd-notice" role="alert">${escape(notice)}</p>` : ""}
        <div class="dd-panel">${sections}</div>`;
      notice = "";
    }

    function readAdd(form, name) {
      const el = host.querySelector(`[data-form="${form}"] [data-add="${name}"]`);
      return el ? el.value : "";
    }

    // Say what was wrong with THIS figure, and say nothing at all when a box is
    // simply emptied: the re-render puts the previous number back, which is
    // answer enough.
    function rejectionNotice(area, key, field, raw) {
      if (String(raw ?? "").trim() === "") return "";
      if (area === "design") {
        const spec = data.designSpec().find(d => d.key === key);
        if (spec) {
          const unit = spec.unit ? " " + spec.unit : "";
          return `${spec.label} must be a number between ${spec.min} and ${spec.max}${unit}. Kept ${num(spec.current, spec.decimals)}${unit}.`;
        }
      }
      if (area === "ties") {
        const row = data.tieRows().find(t => t.name === key);
        const what = field === "case" ? "level capacity (a positive number)" : field && field !== "capacity_kN" ? field.replace("_mm", "") : "capacity";
        if (row) return `${row.label}: that ${what} is not a valid number. The previous value is kept.`;
      }
      return "That value is not a valid number; the previous value is kept.";
    }

    function applyChange(target) {
      const area = target.dataset.area, key = target.dataset.key, field = target.dataset.field;
      let ok = true;
      if (area === "ties") ok = field === "case"
        ? data.setTieCase(key, target.dataset.case, target.value)
        : (field && field !== "capacity_kN")
          ? data.setTieField(key, field, target.value)
          : data.setTieCapacity(key, target.value);
      else if (area === "design") ok = data.setDesign(key, target.type === "checkbox" ? target.checked : target.value);
      else if (area === "anchors") ok = data.setAnchor(key, { [field]: target.value });
      else if (area === "boltSkus") ok = field === "description"
        ? data.setBoltSku(key, { description: target.value })
        : data.setBoltSku(key, { counts: { [target.dataset.code]: target.value } });
      else if (area === "connectionBolts") ok = data.setConnectionBolt(key, field, target.value);
      else return;
      if (!ok) notice = rejectionNotice(area, key, field, target.value);
      render();
      onChange();
    }

    function applyAction(button) {
      const action = button.dataset.action, key = button.dataset.key;
      if (action === "reset-area") { const t = TABS.find(x => x.key === key); if (t) { data.reset(t.area); render(); onChange(); } return; }
      if (action === "reset-all") { data.reset(); render(); onChange(); return; }
      if (action === "remove-tie") { data.removeTie(key); render(); onChange(); return; }
      if (action === "add-tie") {
        const ok = data.addTie({ name: readAdd("tie", "name"), nominal_mm: readAdd("tie", "nominal_mm"),
          actual_mm: readAdd("tie", "actual_mm"), width_mm: readAdd("tie", "width_mm"),
          thickness_mm: readAdd("tie", "thickness_mm") });
        if (!ok) notice = "Give the new tie a unique name and an actual length in mm.";
        render(); onChange(); return;
      }
      if (action === "remove-anchor") { data.removeAnchor(key); render(); onChange(); return; }
      if (action === "remove-bolt") { data.removeBoltSku(key); render(); onChange(); return; }
      if (action === "add-anchor") {
        const ok = data.addAnchor({ family: readAdd("anchor", "family"), name: readAdd("anchor", "name"), sku: readAdd("anchor", "sku"), shear: readAdd("anchor", "shear"), tension: readAdd("anchor", "tension") });
        if (!ok) notice = "Give the new anchor a unique SKU, a family and its shear and tension capacities.";
        render(); onChange(); return;
      }
      if (action === "add-bolt") {
        const ok = data.addBoltSku({ sku: readAdd("bolt", "sku"), description: readAdd("bolt", "description") });
        if (!ok) notice = "Give the new bolt a unique SKU.";
        render(); onChange();
      }
    }

    host.addEventListener("change", event => {
      const target = event.target;
      if (target && target.dataset && target.dataset.area) applyChange(target);
    });
    host.addEventListener("click", event => {
      const button = event.target && event.target.closest ? event.target.closest("[data-action]") : null;
      if (button && host.contains(button)) applyAction(button);
    });

    render();
    return Object.freeze({ refresh: render, show: key => { if (TABS.some(t => t.key === key)) { active = key; render(); } } });
  }

  windpost.designDataEditor = Object.freeze({ mount, TABS });
})(typeof window !== "undefined" ? window : globalThis);
