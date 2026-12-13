(function initialiseBaseConnectionDetail(global) {
  "use strict";

  // Cantilever base connection details (owner, 27 Nov 2026): the elevation and
  // plan of each standard connection type, drawn exactly as the owner's U-F,
  // U-G and L-A details, as a DXF on the office layer standard (the beam detailing
  // program's layers, colours, line weights, text styles), every dimension a
  // true CAD dimension, no figure touching a line or another figure.
  //
  //   detail(plate, section, options)  -> drawing model (entities + dims)
  //   toDxf(model)                     -> DXF text (drawing version AC1015)
  //   toSvg(model)                     -> SVG preview of the same model
  //   overlaps(model)                  -> [] when every figure is clear
  //
  // plate = a basePlates row of the connection library (U-A ... U-G, L-A ...
  // L-F), section = the windpost section. Full size, millimetres. X along the plate from the
  // inner-leaf / concrete edge (X = 0, the INSIDE LEAF line) toward the bolts;
  // elevation Z up from the top of the plate; plan Y across the plate.
  // Pure: no DOM.

  const windpost = global.Windpost = global.Windpost || {};

  // ---- the office standard ---------------------------------------------------
  // Layers of the beam detailing program (beamgen/common.py STANDARD_LAYERS):
  // name, ACI colour, line weight (1/100 mm, -3 = default).
  const LAYERS = [
    ["0", 7, -3], ["TOP REINFORCEMENT", 92, 25], ["5 FB", 124, -3], ["STEEL FILL", 223, 5], ["CONC", 7, -3],
    ["DR-SEC", 1, -3], ["Rein", 1, 35], ["cyan", 4, -3], ["Text", 115, 25], ["Text-3", 10, -3], ["TEXT2", 42, 13],
    ["2 column", 5, 9], ["HATCH", 252, 18], ["STEEL", 50, 25], ["GRID DIM", 3, -3], ["leader", 3, 9],
    ["WALL LIFT", 21, 30], ["grid line", 8, 13]
  ];
  // What each part of the detail goes on.
  const ROLE = {
    steel: "STEEL", anchor: "STEEL", concrete: "5 FB", concreteMark: "HATCH", dim: "DR-SEC",
    title: "Text", label: "Text", size: "TEXT2", datum: "grid line"
  };
  // Office units -> millimetres of this drawing: text 1.5 -> 10 mm (2.5 mm on
  // paper at 1:4), as the owner's details.
  const U = 20 / 3;
  // The dimension style of the details: the office proportions and colours
  // (text 7, lines 253), filled arrows and horizontal figures as the owner's
  // drawings. The office tick style SALEEM is in the file as well.
  const DIM = { name: "BASEPLATE", txt: 1.5, asz: 0.6, exe: 0.5, exo: 0.3, gap: 0.4, clrd: 253, clre: 253, clrt: 7 };
  const OFFICE_DIM = { name: "SALEEM", txt: 1.5, asz: 0.4, exe: 1.0, exo: 2.0, gap: 1.0 };
  const TXT = { dim: DIM.txt * U, title: 40, size: 5, sizeElev: 8, mark: 9, datum: 8 };

  // Standard detail constants (the owner's U-F / U-G / L-A details).
  const STD = {
    rear: 6,            // plate behind the post
    flat: 50,           // flat top of the stiffener beyond the post's front face
    boltToStiffener: 45, // bolt centre to the face of a single centre stiffener (U)
    boltToStiffenerL: 44, // the same on the L details
    postAbove: 45,      // post drawn this far above the stiffener (rounded up to 5)
    concreteDepth: 150, concreteBeyond: 15, concreteBeyondL: 180,
    hole: 14,
    anchor: { d: 12, washerD: 24, washerT: 2.5, nutW: 20, nutH: 10, protrude: 10, length: 160 }
  };

  // ---- small helpers ----------------------------------------------------------
  const r2 = (v) => Math.round(v * 100) / 100;
  const fig = (v) => { const s = String(r2(Math.abs(v))); return s; };
  // width of a line of Arial text of cap height h (advance widths by class)
  function textW(s, h) {
    let w = 0;
    for (const ch of String(s)) {
      if (ch >= "0" && ch <= "9") w += 0.78;
      else if (ch === " " || ".,:;'|!".includes(ch)) w += 0.39;
      else if ("Iijl".includes(ch)) w += 0.37;
      else if ("MWmw".includes(ch)) w += 1.22;
      else if (ch >= "A" && ch <= "Z") w += 0.95;
      else if (ch >= "a" && ch <= "z") w += 0.74;
      else w += 0.82;
    }
    return w * h;
  }
  // the U post's clear gap to the inner leaf: the design data's figure (it
  // may be edited), else the catalogue
  function clearance() {
    const data = windpost.designData && windpost.designData.designValues ? windpost.designData.designValues() : null;
    if (data && Number.isFinite(Number(data.uInnerClearance_mm))) return Number(data.uInnerClearance_mm);
    const W = windpost.outerTieSelectionEngine && windpost.outerTieSelectionEngine.WALL_DEFAULTS;
    const P = windpost.parameters && windpost.parameters.tie;
    return Number((W && W.uInnerClearance_mm) ?? (P && P.uInnerClearance_mm) ?? 6);
  }

  // how far the L post's long leg runs into the inner leaf (design data)
  function lEmbedment() {
    const data = windpost.designData && windpost.designData.designValues ? windpost.designData.designValues() : null;
    if (data && Number.isFinite(Number(data.lInnerLeafEmbedment_mm))) return Number(data.lInnerLeafEmbedment_mm);
    const W = windpost.outerTieSelectionEngine && windpost.outerTieSelectionEngine.WALL_DEFAULTS;
    const P = windpost.parameters && windpost.parameters.tie;
    return Number((W && W.lInnerLeafEmbedment_mm) ?? (P && P.lInnerLeafEmbedment_mm) ?? 90);
  }

  // ---- the model ---------------------------------------------------------------
  // U post turned 180 degrees (owner, 13 Dec 2026: "a tick option so it will export it
  // facing the other way ... it shall not change any geometry"): the plan shows the
  // post's web along the other long edge of the plate and its flange tips along this
  // one. Nothing else moves: the post sits in the same box, the elevation looks the
  // same and every dimension keeps its value and place. One setting for the page,
  // every drawing and export of a U connection, the record and the STEP model.
  let turned = false;
  function setUTurned(value) { turned = !!value; }
  function uTurned() { return turned; }
  // mirror plan entities about the plate's centre line y0; a text's spots are mirrored
  // only inside the post (|y - y0| <= half), its spots beside the plate stay
  function mirrorPlan(ents, y0, half) {
    const f = (y) => 2 * y0 - y;
    ents.forEach((e) => {
      if (e.t === "line") { e.y1 = f(e.y1); e.y2 = f(e.y2); }
      else if (e.t === "poly") e.pts = e.pts.map((q) => (q.b ? { ...q, y: f(q.y), b: -q.b } : { ...q, y: f(q.y) }));
      else if (e.t === "circle") e.y = f(e.y);
      else if (e.t === "text") {
        e.y = f(e.y);
        if (e.auto) e.auto = e.auto.map((sp) => (Math.abs(sp[1] - y0) <= half ? [sp[0], f(sp[1])].concat(sp.slice(2)) : sp));
      }
    });
  }

  function newModel(meta) {
    const ents = [], dims = [];
    return {
      meta, ents, dims,
      line(layer, x1, y1, x2, y2, o) { ents.push({ t: "line", layer, x1, y1, x2, y2, lt: o && o.lt }); },
      poly(layer, pts, closed, o) { ents.push({ t: "poly", layer, pts, closed: !!closed, lt: o && o.lt }); },
      circle(layer, x, y, r) { ents.push({ t: "circle", layer, x, y, r }); },
      text(layer, style, h, x, y, s, o) { o = o || {}; ents.push({ t: "text", layer, style, h, x, y, s: String(s), rot: o.rot || 0, ha: o.ha || 0, va: o.va || 0, auto: o.auto || null }); },
      // a linear dimension: vertical false measures X with the line at y = at,
      // true measures Y with the line at x = at. o.pos: preferred figure
      // position along the line; o.side: "lo" / "hi" where a figure that does
      // not fit goes; o.must: keep the figure inside even if tight.
      dim(vertical, a, b, at, o) { dims.push({ vertical, a, b, at, o: o || {} }); }
    };
  }

  // ---- parts every detail shares ---------------------------------------------
  // the post is drawn to about 175 above the plate (the owner's elevations),
  // higher where the stiffener needs it
  const postHeight = (h) => Math.max(175, Math.ceil((h + STD.postAbove) / 5) * 5);
  function boltRows(p) {
    const rows = [p.firstRow_mm];
    (p.rowPitches_mm || []).forEach((s) => rows.push(rows[rows.length - 1] + s));
    return rows;
  }
  // anchors in elevation: stud through the plate with a rounded end, washer,
  // hex nut (three faces), stud end above the nut
  function drawAnchors(m, ex, ez, rows) {
    const A = STD.anchor;
    const zTopStud = A.washerT + A.nutH + A.protrude, zEnd = zTopStud - A.length;
    rows.forEach((x) => {
      const d2 = A.d / 2, sag = 2.5, bulge = (2 * sag) / A.d;
      m.poly(ROLE.anchor, [
        { x: ex(x - d2), y: ez(zTopStud - 1) }, { x: ex(x - d2), y: ez(zEnd), b: bulge },
        { x: ex(x + d2), y: ez(zEnd) }, { x: ex(x + d2), y: ez(zTopStud - 1) },
        { x: ex(x + d2 - 1), y: ez(zTopStud) }, { x: ex(x - d2 + 1), y: ez(zTopStud) }
      ], true);
      m.line(ROLE.anchor, ex(x - d2 + 1.2), ez(A.washerT + A.nutH), ex(x - d2 + 1.2), ez(zTopStud - 1));
      m.line(ROLE.anchor, ex(x + d2 - 1.2), ez(A.washerT + A.nutH), ex(x + d2 - 1.2), ez(zTopStud - 1));
      m.poly(ROLE.anchor, [{ x: ex(x - A.washerD / 2), y: ez(0) }, { x: ex(x + A.washerD / 2), y: ez(0) },
        { x: ex(x + A.washerD / 2), y: ez(A.washerT) }, { x: ex(x - A.washerD / 2), y: ez(A.washerT) }], true);
      m.poly(ROLE.anchor, [{ x: ex(x - A.nutW / 2), y: ez(A.washerT) }, { x: ex(x + A.nutW / 2), y: ez(A.washerT) },
        { x: ex(x + A.nutW / 2), y: ez(A.washerT + A.nutH) }, { x: ex(x - A.nutW / 2), y: ez(A.washerT + A.nutH) }], true);
      m.line(ROLE.anchor, ex(x - A.nutW / 4), ez(A.washerT), ex(x - A.nutW / 4), ez(A.washerT + A.nutH));
      m.line(ROLE.anchor, ex(x + A.nutW / 4), ez(A.washerT), ex(x + A.nutW / 4), ez(A.washerT + A.nutH));
    });
  }
  // concrete below the plate, right of the INSIDE LEAF line
  function drawConcrete(m, ex, ez, tp, R, beyond) {
    const zc = -tp - STD.concreteDepth, xc1 = R + (beyond ?? STD.concreteBeyond);
    m.line(ROLE.concrete, ex(0), ez(-tp), ex(0), ez(zc));
    m.line(ROLE.concrete, ex(0), ez(zc), ex(xc1), ez(zc));
    m.line(ROLE.concrete, ex(R), ez(-tp), ex(xc1), ez(-tp));
    m.meta.concreteBox = { x1: ex(0), x2: ex(xc1), y1: ez(zc), y2: ez(-tp) };
    return { zc, xc1 };
  }
  // the type's name, underlined; right edge at xRight. Returns its width.
  function drawTitle(m, xRight, y, code) {
    const w = textW(code, TXT.title), x = xRight - w;
    m.text(ROLE.title, "Writing", TXT.title, x, y, code);
    m.line(ROLE.title, x, y - 10, x + w + 6, y - 10);
    return w;
  }

  // ---- U connection detail -----------------------------------------------------
  function uDetail(p, section, options) {
    options = options || {};
    const a = Number(section.a_mm), b = Number(section.b_mm), t = Number(section.t_mm);
    const ri = Number.isFinite(Number(section.innerRadius_mm)) ? Number(section.innerRadius_mm) : 1.5 * t;
    const ro = ri + t;
    const c = clearance();
    const tp = p.plateThk_mm, B = p.plateWid_mm, R = p.plateLen_mm, h = p.stiffH1_mm, ts = p.stiffThk_mm;
    const two = Number(p.stiffeners) === 2;
    const flat = STD.flat;
    const L0 = c + a + STD.rear;                    // plate left of the INSIDE LEAF line
    const xRear = -(c + a), xFront = -c, xPlate0 = -L0;
    const rows = boltRows(p);
    const Yb = Number.isFinite(p.boltEdge_mm) ? B / 2 - p.boltEdge_mm : ts / 2 + STD.boltToStiffener;
    const postTop = postHeight(h);
    const name = section.name || `${a} x ${b} x ${t}`;
    const sizeLabel = `${a} x ${b} x ${t}`;
    const m = newModel({ code: p.code, section: name, plate: p, a, b, t, B, R, L0, rows, Yb, two });

    // =========================== ELEVATION (Z up) ===========================
    const E = { ox: 0, oy: 0 };
    const ex = (x) => E.ox + x, ez = (z) => E.oy + z;
    // plate
    m.poly(ROLE.steel, [{ x: ex(xPlate0), y: ez(0) }, { x: ex(R), y: ez(0) }, { x: ex(R), y: ez(-tp) }, { x: ex(xPlate0), y: ez(-tp) }], true);
    // post: rear and front flange, each two lines; with two stiffeners the post
    // below their top is behind the near stiffener (hidden)
    const hiddenTo = two ? h : 0;
    [xRear, xRear + t, xFront - t, xFront].forEach((x) => {
      if (hiddenTo > 0) {
        m.line(ROLE.steel, ex(x), ez(0), ex(x), ez(hiddenTo), { lt: "HIDDEN" });
        m.line(ROLE.steel, ex(x), ez(hiddenTo), ex(x), ez(postTop));
      } else m.line(ROLE.steel, ex(x), ez(0), ex(x), ez(postTop));
    });
    m.text(ROLE.size, "Writing", TXT.size, ex((xRear + xFront) / 2), ez(postTop * 0.55), sizeLabel, { rot: 270, ha: 1, va: 2 });
    // stiffener: a single one starts at the post's front face; two run from the
    // post's rear face along the web and the flange tips
    const sx0 = two ? xRear : xFront;
    if (two) m.line(ROLE.steel, ex(xRear), ez(h), ex(xFront), ez(h));
    m.poly(ROLE.steel, [{ x: ex(xFront), y: ez(h) }, { x: ex(xFront + flat), y: ez(h) }, { x: ex(R), y: ez(0) }], false);
    drawAnchors(m, ex, ez, rows);
    const { zc } = drawConcrete(m, ex, ez, tp, R);
    // elevation dimensions
    m.dim(false, { x: ex(xRear), y: ez(postTop) }, { x: ex(xFront), y: ez(postTop) }, ez(postTop - 12));
    m.dim(false, { x: ex(xRear), y: ez(postTop * 0.42) }, { x: ex(xRear + t), y: ez(postTop * 0.42) }, ez(postTop * 0.42), { side: "hi" });
    m.dim(false, { x: ex(xFront), y: ez(h) }, { x: ex(xFront + flat), y: ez(h) }, ez(h + 14));
    m.dim(true, { x: ex(xFront + flat / 2), y: ez(0) }, { x: ex(xFront + flat / 2), y: ez(h) }, ex(xFront + flat / 2));
    m.dim(false, { x: ex(xPlate0), y: ez(0) }, { x: ex(xRear), y: ez(0) }, ez(8), { side: "lo" });
    m.dim(true, { x: ex(xFront - 25), y: ez(-tp) }, { x: ex(xFront - 25), y: ez(0) }, ex(xFront - 25), { side: "lo", textSide: "left" });
    const zr1 = -tp - 25, zr2 = -tp - 50, zr3 = -tp - 75;
    const chain = [0].concat(rows, [R]);
    for (let i = 0; i + 1 < chain.length; i += 1) {
      m.dim(false, { x: ex(chain[i]), y: ez(-tp) }, { x: ex(chain[i + 1]), y: ez(-tp) }, ez(zr1));
    }
    m.dim(false, { x: ex(xPlate0), y: ez(-tp) }, { x: ex(0), y: ez(-tp) }, ez(zr2));
    m.dim(false, { x: ex(0), y: ez(-tp) }, { x: ex(R), y: ez(-tp) }, ez(zr2));
    m.dim(false, { x: ex(xPlate0), y: ez(-tp) }, { x: ex(R), y: ez(-tp) }, ez(zr3));
    const titleW = drawTitle(m, ex(xPlate0) - 40, ez(postTop - 50), p.code);
    const elevBottom = zc;

    // ============================== PLAN (Y up) ==============================
    const datumTop = B / 2 + 100;
    const P = { ox: 0, oy: ez(elevBottom) - 140 - datumTop };
    const px = (x) => P.ox + x, py = (y) => P.oy + y;
    m.meta.planOrigin = { x: P.ox, y: P.oy };
    // plate
    m.poly(ROLE.steel, [{ x: px(xPlate0), y: py(B / 2) }, { x: px(R), y: py(B / 2) }, { x: px(R), y: py(-B / 2) }, { x: px(xPlate0), y: py(-B / 2) }], true);
    const turnFrom = m.ents.length;               // the post and the stiffeners at it
    // post: web along the top (Y = b/2), flanges down to the tips (Y = -b/2)
    const T = Math.tan(Math.PI / 8);
    const yW = b / 2, yTip = -b / 2;
    m.poly(ROLE.steel, [
      { x: px(xRear), y: py(yTip) }, { x: px(xRear), y: py(yW - ro), b: -T },
      { x: px(xRear + ro), y: py(yW) }, { x: px(xFront - ro), y: py(yW), b: -T },
      { x: px(xFront), y: py(yW - ro) }, { x: px(xFront), y: py(yTip) },
      { x: px(xFront - t), y: py(yTip) }, { x: px(xFront - t), y: py(yW - t - ri), b: T },
      { x: px(xFront - t - ri), y: py(yW - t) }, { x: px(xRear + t + ri), y: py(yW - t), b: T },
      { x: px(xRear + t), y: py(yW - t - ri) }, { x: px(xRear + t), y: py(yTip) }
    ], true);
    m.text(ROLE.size, "Writing", TXT.size, px((xRear + xFront) / 2), py((yW - t + yTip) / 2), sizeLabel, { rot: 270, ha: 1, va: 2 });
    // stiffeners
    if (two) {
      // along the back of the web (Y b/2 .. b/2 + ts) and the flange tips
      // (Y -b/2 - ts .. -b/2), from the post's rear face to the plate end
      const y1 = yW + ts, y2 = yTip - ts;
      m.line(ROLE.steel, px(xRear), py(y1), px(R), py(y1));
      m.line(ROLE.steel, px(xRear), py(yW), px(xRear), py(y1));
      m.line(ROLE.steel, px(xRear), py(yW), px(xRear + ro), py(yW));     // across the rounded corner
      m.line(ROLE.steel, px(xFront - ro), py(yW), px(R), py(yW));
      m.line(ROLE.steel, px(xRear), py(y2), px(R), py(y2));
      m.line(ROLE.steel, px(xRear), py(yTip), px(xRear), py(y2));
      m.line(ROLE.steel, px(xRear + t), py(yTip), px(xFront - t), py(yTip));
      m.line(ROLE.steel, px(xFront), py(yTip), px(R), py(yTip));
    } else {
      m.line(ROLE.steel, px(xFront), py(ts / 2), px(R), py(ts / 2));
      m.line(ROLE.steel, px(xFront), py(-ts / 2), px(R), py(-ts / 2));
    }
    const turn = options.turned != null ? !!options.turned : turned;
    m.meta.turned = turn;
    if (turn) mirrorPlan(m.ents.slice(turnFrom), P.oy, b / 2);
    // holes
    rows.forEach((x) => { m.circle(ROLE.anchor, px(x), py(Yb), STD.hole / 2); m.circle(ROLE.anchor, px(x), py(-Yb), STD.hole / 2); });
    // INSIDE LEAF line and its name
    const bottomRows = rows.length + 3;
    const yDims0 = -B / 2 - 18, rowGap = 18;
    const datumBottom = yDims0 - rowGap * (bottomRows - 1) - 8;
    m.line(ROLE.datum, px(0), py(datumTop), px(0), py(datumBottom), { lt: "DASHED" });
    m.text(ROLE.label, "Writing", TXT.datum, px(-3 - TXT.datum / 2), py(datumTop - 2), "INSIDE LEAF", { rot: 270, ha: 0, va: 2 });
    // part mark near the end of the plate
    // (the first of these spots that is clear of everything: see layout)
    m.text(ROLE.size, "Writing", TXT.mark, px(R - 12), py(-B / 2 + 8), p.code, { rot: 270, ha: 2, va: 2,
      auto: [[px(R - 12), py(-B / 2 + 8)], [px(R - 12), py(B / 2 - 8 - textW(p.code, TXT.mark))],
        [px(R - 26), py(-B / 2 + 8)], [px(R - 26), py(B / 2 - 8 - textW(p.code, TXT.mark))],
        [px((rows[rows.length - 1] + R) / 2), py(-B / 2 + 8)], [px((rows[rows.length - 1] + R) / 2), py(B / 2 - 8 - textW(p.code, TXT.mark))]] });
    // plan dimensions
    const stTop = two ? yW + ts : ts / 2, stBot = two ? yTip - ts : -ts / 2;
    m.dim(true, { x: px(xPlate0), y: py(-B / 2) }, { x: px(xPlate0), y: py(B / 2) }, px(xPlate0 - 50));
    m.dim(true, { x: px(xRear), y: py(yW) }, { x: px(xPlate0), y: py(B / 2) }, px(xPlate0 - 22));
    m.dim(true, { x: px(xPlate0), y: py(-B / 2) }, { x: px(xRear), y: py(yTip) }, px(xPlate0 - 22));
    m.dim(false, { x: px(xRear), y: py(two ? stTop : yW) }, { x: px(xFront), y: py(two ? stTop : yW) }, py((two ? stTop : yW) + 20));
    m.dim(false, { x: px(xPlate0), y: py(0) }, { x: px(xRear), y: py(0) }, py(0), { side: "lo" });
    m.dim(false, { x: px(xFront), y: py(yTip) }, { x: px(0), y: py(yTip) }, py(stBot - 12), { side: "hi" });
    m.dim(true, { x: px(xFront), y: py(yTip) }, { x: px(xFront), y: py(yW) }, px(23));
    const xc0 = rows[0] - 17, xcN = rows[rows.length - 1] + 13;
    const x1b = rows[0], xNb = rows[rows.length - 1];
    m.dim(true, { x: px(xc0), y: py(B / 2) }, { x: px(x1b), y: py(Yb) }, px(xc0));
    m.dim(true, { x: px(x1b), y: py(Yb) }, { x: px(xc0), y: py(stTop) }, px(xc0));
    m.dim(true, { x: px(xc0), y: py(-B / 2) }, { x: px(x1b), y: py(-Yb) }, px(xc0));
    m.dim(true, { x: px(xcN), y: py(B / 2) }, { x: px(xNb), y: py(Yb) }, px(xcN));
    m.dim(true, { x: px(xNb), y: py(Yb) }, { x: px(xcN), y: py(stTop) }, px(xcN));
    m.dim(true, { x: px(xcN), y: py(stBot) }, { x: px(xNb), y: py(-Yb) }, px(xcN));
    m.dim(true, { x: px(xNb), y: py(-Yb) }, { x: px(xcN), y: py(-B / 2) }, px(xcN));
    const xs = R - 10;
    if (two) {
      m.dim(true, { x: px(xs), y: py(yW) }, { x: px(xs), y: py(stTop) }, px(xs), { side: "hi", textSide: "left" });
      m.dim(true, { x: px(xs), y: py(stBot) }, { x: px(xs), y: py(yTip) }, px(xs), { side: "lo", textSide: "left" });
    } else {
      m.dim(true, { x: px(xs), y: py(-ts / 2) }, { x: px(xs), y: py(ts / 2) }, px(xs), { side: "lo", textSide: "left" });
    }
    const yChain = -Yb - 19;
    for (let i = 0; i + 1 < rows.length; i += 1) {
      m.dim(false, { x: px(rows[i]), y: py(-Yb) }, { x: px(rows[i + 1]), y: py(-Yb) }, py(yChain));
    }
    m.dim(false, { x: px(rows[rows.length - 1]), y: py(-Yb) }, { x: px(R), y: py(yChain) }, py(yChain));
    m.dim(false, { x: px(xPlate0), y: py(-B / 2) }, { x: px(0), y: py(yDims0) }, py(yDims0));
    const running = rows.concat([R]);
    running.forEach((x, i) => {
      m.dim(false, { x: px(0), y: py(yDims0 - rowGap * i) }, { x: px(x), y: py(i < rows.length ? -Yb : -B / 2) }, py(yDims0 - rowGap * i));
    });
    m.dim(false, { x: px(xPlate0), y: py(-B / 2) }, { x: px(R), y: py(-B / 2) }, py(yDims0 - rowGap * running.length));
    m.dim(true, { x: px(R), y: py(-B / 2) }, { x: px(R), y: py(B / 2) }, px(R + 50));
    drawTitle(m, px(xPlate0) - 90, py(B / 2 - 40), p.code);

    return m;
  }

  // ---- L connection detail -------------------------------------------------------
  // As the owner's L plan and elevation (drawn for the type then called L-A,
  // removed 2 Dec 2026; its rules hold for every L type): the long leg lies along the plate on
  // the stiffener's top face and ends the L embedment inside the inner leaf,
  // the short leg is at the cavity end; one centre stiffener from 50 short of
  // the leg's end to the plate end.
  function lDetail(p, section) {
    const a = Number(section.a_mm), b = Number(section.b_mm), t = Number(section.t_mm);
    const ri = Number.isFinite(Number(section.innerRadius_mm)) ? Number(section.innerRadius_mm) : 1.5 * t;
    const ro = ri + t;
    const emb = lEmbedment();
    const tp = p.plateThk_mm, B = p.plateWid_mm, R = p.plateLen_mm, h = p.stiffH1_mm, ts = p.stiffThk_mm;
    const flat = Number(p.stiffL1_mm) || STD.flat;
    const xEnd = emb, xRear = emb - a, xPlate0 = xRear - STD.rear, xSt = xEnd - flat;
    const L0 = -xPlate0;
    const rows = boltRows(p);
    const Yb = Number.isFinite(p.boltEdge_mm) ? B / 2 - p.boltEdge_mm : ts / 2 + STD.boltToStiffenerL;
    // room above the stiffener for its 50, the size and the post's a
    const postTop = Math.max(175, Math.ceil((h + 100) / 5) * 5);
    const name = section.name || `${a} x ${b} x ${t}`;
    const sizeLabel = `${a} x ${b} x ${t}`;
    const m = newModel({ code: p.code, section: name, plate: p, a, b, t, B, R, L0, rows, Yb, two: false, family: "L", embedment: emb });

    // =========================== ELEVATION (Z up) ===========================
    const ex = (x) => x, ez = (z) => z;
    m.poly(ROLE.steel, [{ x: ex(xPlate0), y: ez(0) }, { x: ex(R), y: ez(0) }, { x: ex(R), y: ez(-tp) }, { x: ex(xPlate0), y: ez(-tp) }], true);
    // post: the short leg edge-on (two lines) and the long leg's end
    [xRear, xRear + t, xEnd].forEach((x) => m.line(ROLE.steel, ex(x), ez(0), ex(x), ez(postTop)));
    m.text(ROLE.size, "Writing", TXT.sizeElev, ex((xRear + xEnd) / 2), ez(h + 42), sizeLabel, { ha: 1, va: 2 });
    // stiffener: square end 50 short of the leg's end, flat to the leg's end,
    // then tapering to the plate end
    m.poly(ROLE.steel, [{ x: ex(xSt), y: ez(0) }, { x: ex(xSt), y: ez(h) }, { x: ex(xEnd), y: ez(h) }, { x: ex(R), y: ez(0) }], false);
    drawAnchors(m, ex, ez, rows);
    const { zc } = drawConcrete(m, ex, ez, tp, R, STD.concreteBeyondL);
    // elevation dimensions
    m.dim(false, { x: ex(xRear), y: ez(postTop) }, { x: ex(xEnd), y: ez(postTop) }, ez(postTop - 12));
    m.dim(false, { x: ex(xRear), y: ez(h + 8) }, { x: ex(xRear + t), y: ez(h + 8) }, ez(h + 8), { side: "hi" });
    m.dim(false, { x: ex(xSt), y: ez(h) }, { x: ex(xEnd), y: ez(h) }, ez(h + 12));
    m.dim(true, { x: ex(xSt), y: ez(0) }, { x: ex(xSt), y: ez(h) }, ex(xSt - 18));
    m.dim(false, { x: ex(xPlate0), y: ez(11) }, { x: ex(xRear), y: ez(0) }, ez(11), { side: "lo" });
    m.dim(true, { x: ex(xPlate0), y: ez(-tp) }, { x: ex(xPlate0), y: ez(0) }, ex(xPlate0 - 6), { side: "lo", textSide: "left" });
    m.dim(true, { x: ex(R), y: ez(-tp) }, { x: ex(R), y: ez(0) }, ex(R + Math.max(19, 10 + textW(fig(tp), TXT.dim))), { side: "lo", textSide: "left" });
    const chain = [xPlate0, 0].concat(rows, [R]);
    for (let i = 0; i + 1 < chain.length; i += 1) {
      m.dim(false, { x: ex(chain[i]), y: ez(-tp) }, { x: ex(chain[i + 1]), y: ez(-tp) }, ez(-tp - 20));
    }
    drawTitle(m, ex(xPlate0) - 40, ez(postTop - 50), p.code);

    // ============================== PLAN (Y up) ==============================
    const datumTop = B / 2 + 100;
    const P = { ox: 0, oy: ez(zc) - 140 - datumTop };
    const px = (x) => P.ox + x, py = (y) => P.oy + y;
    m.meta.planOrigin = { x: P.ox, y: P.oy };
    m.poly(ROLE.steel, [{ x: px(xPlate0), y: py(B / 2) }, { x: px(R), y: py(B / 2) }, { x: px(R), y: py(-B / 2) }, { x: px(xPlate0), y: py(-B / 2) }], true);
    // the L: long leg on the stiffener (inner face Y = ts/2), short leg down
    const T = Math.tan(Math.PI / 8);
    const yI = ts / 2, yO = ts / 2 + t, yTip = yO - b;
    m.poly(ROLE.steel, [
      { x: px(xRear), y: py(yTip) }, { x: px(xRear), y: py(yO - ro), b: -T },
      { x: px(xRear + ro), y: py(yO) }, { x: px(xEnd), y: py(yO) },
      { x: px(xEnd), y: py(yI) }, { x: px(xRear + t + ri), y: py(yI), b: T },
      { x: px(xRear + t), y: py(yI - ri) }, { x: px(xRear + t), y: py(yTip) }
    ], true);
    m.text(ROLE.size, "Writing", TXT.size, px(xRear + t + 8), py((yI - ri + yTip) / 2), sizeLabel, { rot: 270, ha: 1, va: 2 });
    // stiffener (its top face is the leg's inner face up to the leg's end)
    m.line(ROLE.steel, px(xEnd), py(yI), px(R), py(yI));
    m.line(ROLE.steel, px(xSt), py(-ts / 2), px(R), py(-ts / 2));
    m.line(ROLE.steel, px(xSt), py(-ts / 2), px(xSt), py(yI));
    rows.forEach((x) => { m.circle(ROLE.anchor, px(x), py(Yb), STD.hole / 2); m.circle(ROLE.anchor, px(x), py(-Yb), STD.hole / 2); });
    // INSIDE LEAF line, stopping at the plate's edge as the owner's L-A
    m.line(ROLE.datum, px(0), py(datumTop), px(0), py(-B / 2 - 3), { lt: "DASHED" });
    m.text(ROLE.label, "Writing", TXT.datum, px(-3 - TXT.datum / 2), py(datumTop - 2), "INSIDE LEAF", { rot: 270, ha: 0, va: 2 });
    // plan dimensions: left side
    m.dim(true, { x: px(xPlate0), y: py(-B / 2) }, { x: px(xPlate0), y: py(B / 2) }, px(xPlate0 - 58));
    m.dim(true, { x: px(xPlate0), y: py(B / 2) }, { x: px(xRear), y: py(yO) }, px(xPlate0 - 29));
    m.dim(true, { x: px(xRear), y: py(yO) }, { x: px(xRear), y: py(yTip) }, px(xPlate0 - 29));
    m.dim(true, { x: px(xRear), y: py(yTip) }, { x: px(xPlate0), y: py(-B / 2) }, px(xPlate0 - 29));
    // the leg thickness and the plate behind the post, under the short leg
    m.dim(false, { x: px(xRear), y: py(yTip) }, { x: px(xRear + t), y: py(yTip) }, py(yTip - 4), { side: "hi" });
    m.dim(false, { x: px(xPlate0), y: py(yTip - 16) }, { x: px(xRear), y: py(yTip) }, py(yTip - 16), { side: "hi" });
    // stiffener: the 50 above the leg, its thickness between the bolt columns
    m.dim(false, { x: px(xSt), y: py(yI) }, { x: px(xEnd), y: py(yO) }, py(yO + 12));
    const xs = rows.length > 1 ? (rows[0] + rows[1]) / 2 - 12 : R - 10;
    m.dim(true, { x: px(xs), y: py(-ts / 2) }, { x: px(xs), y: py(ts / 2) }, px(xs), { side: "lo", textSide: "left" });
    // bolt columns: edge and stiffener distances
    const x1b = rows[0], xNb = rows[rows.length - 1], xc0 = x1b - 17, xcN = xNb - 18;
    m.dim(true, { x: px(xc0), y: py(B / 2) }, { x: px(x1b), y: py(Yb) }, px(xc0));
    m.dim(true, { x: px(xc0), y: py(-ts / 2) }, { x: px(x1b), y: py(-Yb) }, px(xc0));
    m.dim(true, { x: px(x1b), y: py(-Yb) }, { x: px(xc0), y: py(-B / 2) }, px(xc0));
    m.dim(true, { x: px(xNb), y: py(Yb) }, { x: px(xcN), y: py(yI) }, px(xcN));
    m.dim(true, { x: px(xcN), y: py(-ts / 2) }, { x: px(xNb), y: py(-Yb) }, px(xcN));
    // right side: edges to the stiffener faces, overall
    m.dim(true, { x: px(R), y: py(yI) }, { x: px(R), y: py(B / 2) }, px(R + 31));
    m.dim(true, { x: px(R), y: py(-B / 2) }, { x: px(R), y: py(-ts / 2) }, px(R + 31));
    m.dim(true, { x: px(R), y: py(-B / 2) }, { x: px(R), y: py(B / 2) }, px(R + 58));
    // bolt pitches and end distance
    const yChain = -Yb - 19;
    for (let i = 0; i + 1 < rows.length; i += 1) {
      m.dim(false, { x: px(rows[i]), y: py(-Yb) }, { x: px(rows[i + 1]), y: py(-Yb) }, py(yChain));
    }
    m.dim(false, { x: px(xNb), y: py(-Yb) }, { x: px(R), y: py(yChain) }, py(yChain));
    // below the plate: the part behind the leaf line, then running from it
    const yDims0 = -B / 2 - 17, rowGap = 15;
    m.dim(false, { x: px(xPlate0), y: py(-B / 2) }, { x: px(0), y: py(-B / 2) }, py(yDims0));
    const running = rows.concat([R]);
    running.forEach((x, i) => {
      m.dim(false, { x: px(0), y: py(-B / 2) }, { x: px(x), y: py(i < rows.length ? -Yb : -B / 2) }, py(yDims0 - rowGap * (i + 1)));
    });
    m.dim(false, { x: px(xPlate0), y: py(-B / 2) }, { x: px(R), y: py(-B / 2) }, py(yDims0 - rowGap * (running.length + 1)));
    drawTitle(m, px(xPlate0) - 90, py(B / 2 - 40), p.code);
    return m;
  }

  // ---- dimension geometry (one source for the DXF block, the SVG and the check)
  function dimGeom(d, tpos) {
    const S = U, txt = DIM.txt * S, asz = DIM.asz * S, exe = DIM.exe * S, exo = DIM.exo * S, gap = DIM.gap * S;
    const v = d.vertical, o = d.o;
    const uv = (p) => (v ? { u: p.y, w: p.x } : { u: p.x, w: p.y });
    const xy = (u, w) => (v ? { x: w, y: u } : { x: u, y: w });
    let A = uv(d.a), B = uv(d.b);
    if (A.u > B.u) { const k = A; A = B; B = k; }
    const at = d.at, L = B.u - A.u, s = fig(L), w = textW(s, txt);
    const along = v ? txt : w;                      // the figure's length along the line (text always horizontal)
    const fits = L >= along + 2 * gap + 2 * asz + 1;
    const lines = [], arrows = [];
    const ln = (u1, w1, u2, w2, kind) => { const p = xy(u1, w1), q = xy(u2, w2); lines.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, kind }); };
    [A, B].forEach((P) => {
      const sg = Math.sign(at - P.w) || 1;
      if (Math.abs(at - P.w) > exo) ln(P.u, P.w + sg * exo, P.u, at + sg * exe, "ext");
    });
    const arrow = (u, dir) => {
      const tip = xy(u, at), b1 = xy(u + dir * asz, at - asz / 5), b2 = xy(u + dir * asz, at + asz / 5);
      arrows.push([tip, b1, b2]);
    };
    let tc;
    if (fits) {
      const lo = A.u + asz + gap + along / 2, hi = B.u - asz - gap - along / 2;
      let cu = tpos != null ? tpos : (o.pos != null ? o.pos : (A.u + B.u) / 2);
      cu = Math.min(Math.max(cu, lo), hi);
      ln(A.u, at, cu - along / 2 - gap, at, "dim");
      ln(cu + along / 2 + gap, at, B.u, at, "dim");
      arrow(A.u, 1); arrow(B.u, -1);
      tc = xy(cu, at);
    } else {
      ln(A.u, at, B.u, at, "dim");
      arrow(A.u, -1); arrow(B.u, 1);
      const side = o.side || "hi";
      if (!v) {
        if (side === "lo") { ln(A.u - asz - 3, at, A.u, at, "dim"); tc = xy(A.u - asz - 3 - gap - along / 2, at); }
        else { ln(B.u, at, B.u + asz + 3, at, "dim"); tc = xy(B.u + asz + 3 + gap + along / 2, at); }
      } else {
        // a vertical dimension too small for its figure: the line runs on past
        // one end, turns, and the horizontal figure sits beside the turn
        const dir = side === "lo" ? -1 : 1, end = side === "lo" ? A.u : B.u;
        const uTurn = end + dir * (asz + txt * 0.9);
        ln(end, at, uTurn, at, "dim");
        const right = o.textSide === "right" ? 1 : -1, jog = 4;
        const pTurn = xy(uTurn, at), pJog = { x: pTurn.x + right * jog, y: pTurn.y };
        lines.push({ x1: pTurn.x, y1: pTurn.y, x2: pJog.x, y2: pJog.y, kind: "dim" });
        tc = { x: pJog.x + right * (gap / 2 + w / 2), y: pJog.y };
      }
    }
    if (tpos != null && !fits && tpos.x != null) tc = tpos;
    const box = { x1: tc.x - w / 2, x2: tc.x + w / 2, y1: tc.y - txt / 2, y2: tc.y + txt / 2 };
    const pa = xy(A.u, A.w), pb = xy(B.u, B.w), pd = xy(B.u, at);
    return { vertical: v, lines, arrows, text: { x: tc.x, y: tc.y, s, h: txt, w }, box, fits, L, pa, pb, pd, A, B, at, alongLen: along };
  }

  // ---- collision handling ------------------------------------------------------
  function entSegments(e) {
    const out = [];
    if (e.t === "line") out.push([e.x1, e.y1, e.x2, e.y2]);
    else if (e.t === "poly") {
      const n = e.pts.length;
      for (let i = 0; i < (e.closed ? n : n - 1); i += 1) {
        const p = e.pts[i], q = e.pts[(i + 1) % n];
        if (p.b) {   // an arc: a few chords
          const pts = arcPts(p, q, p.b, 6);
          for (let k = 0; k + 1 < pts.length; k += 1) out.push([pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y]);
        } else out.push([p.x, p.y, q.x, q.y]);
      }
    } else if (e.t === "circle") {
      for (let k = 0; k < 12; k += 1) {
        const a1 = (k / 12) * 2 * Math.PI, a2 = ((k + 1) / 12) * 2 * Math.PI;
        out.push([e.x + e.r * Math.cos(a1), e.y + e.r * Math.sin(a1), e.x + e.r * Math.cos(a2), e.y + e.r * Math.sin(a2)]);
      }
    }
    return out;
  }
  function arcPts(p, q, bulge, n) {
    const th = 4 * Math.atan(bulge), dx = q.x - p.x, dy = q.y - p.y, c = Math.hypot(dx, dy);
    if (c < 1e-9) return [p, q];
    const rad = c / (2 * Math.sin(Math.abs(th) / 2));
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, sgn = bulge > 0 ? 1 : -1;
    const hdist = rad * Math.cos(Math.abs(th) / 2);
    const cx = mx - sgn * (dy / c) * hdist, cy = my + sgn * (dx / c) * hdist;
    const a0 = Math.atan2(p.y - cy, p.x - cx);
    const out = [];
    for (let k = 0; k <= n; k += 1) { const a = a0 + (th * k) / n; out.push({ x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) }); }
    return out;
  }
  function textBox(e, margin) {
    const w = textW(e.s, e.h), h = e.h, m = margin || 0;
    const vertical = e.rot === 90 || e.rot === 270;
    const lw = vertical ? h : w, lh = vertical ? w : h;
    let x0 = e.x, y0 = e.y;
    if (!vertical) {
      x0 = e.ha === 1 ? e.x - w / 2 : e.ha === 2 ? e.x - w : e.x;
      y0 = e.va === 2 ? e.y - h / 2 : e.y;
      return { x1: x0 - m, x2: x0 + w + m, y1: y0 - m, y2: y0 + h + m };
    }
    // rotated 270: text runs downward from the insertion point
    const yTop = e.ha === 1 ? e.y + w / 2 : e.ha === 2 ? e.y + w : e.y;
    const xMid = e.va === 2 ? e.x : e.x - h / 2;
    return { x1: xMid - lw / 2 - m, x2: xMid + lw / 2 + m, y1: yTop - lh - m, y2: yTop + m };
  }
  const boxHit = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
  function segHitsBox(s, b) {
    const [x1, y1, x2, y2] = s;
    if (Math.max(x1, x2) < b.x1 || Math.min(x1, x2) > b.x2 || Math.max(y1, y2) < b.y1 || Math.min(y1, y2) > b.y2) return false;
    const inside = (x, y) => x > b.x1 && x < b.x2 && y > b.y1 && y < b.y2;
    if (inside(x1, y1) || inside(x2, y2)) return true;
    const edges = [[b.x1, b.y1, b.x2, b.y1], [b.x2, b.y1, b.x2, b.y2], [b.x2, b.y2, b.x1, b.y2], [b.x1, b.y2, b.x1, b.y1]];
    return edges.some((e) => segX([x1, y1, x2, y2], e));
  }
  function segX(p, q) {
    const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const A = [p[0], p[1]], B = [p[2], p[3]], C = [q[0], q[1]], D = [q[2], q[3]];
    const d1 = d(C, D, A), d2 = d(C, D, B), d3 = d(A, B, C), d4 = d(A, B, D);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  // Place every dimension figure where it touches no line and no other figure:
  // the preferred spot first, then along its own line, both ways.
  function layout(m) {
    const margin = 1.2;                 // figure to line
    const grow = (b, k) => ({ x1: b.x1 - k, x2: b.x2 + k, y1: b.y1 - k, y2: b.y2 + k });   // figure to figure: 1.2 + 2
    const geomSegs = [];
    m.ents.forEach((e) => entSegments(e).forEach((s) => geomSegs.push(s)));
    // labels that pick their own spot (e.auto) are placed after the figures
    const boxes = m.ents.filter((e) => e.t === "text" && !e.auto).map((e) => textBox(e, margin));
    const dimGs = m.dims.map((d) => dimGeom(d));
    // lines of every dimension (for the figures of the others)
    const dimSegs = dimGs.map((g) => g.lines.map((l) => [l.x1, l.y1, l.x2, l.y2]));
    const placed = [];
    m.dims.forEach((d, i) => {
      const base = dimGs[i];
      const others = [];
      dimSegs.forEach((segs, j) => { if (j !== i) segs.forEach((s) => others.push(s)); });
      const clear = (g) => {
        const b = { x1: g.box.x1 - margin, x2: g.box.x2 + margin, y1: g.box.y1 - margin, y2: g.box.y2 + margin };
        return !geomSegs.some((s) => segHitsBox(s, b)) && !others.some((s) => segHitsBox(s, b)) &&
          !boxes.some((q) => boxHit(q, b)) && !placed.some((q) => boxHit(q, grow(b, 2)));
      };
      let best = base;
      if (!clear(base) && base.fits) {
        const lo = base.A.u + DIM.asz * U + DIM.gap * U + base.alongLen / 2;
        const hi = base.B.u - DIM.asz * U - DIM.gap * U - base.alongLen / 2;
        const mid = base.vertical ? base.text.y : base.text.x;
        let found = null;
        for (let k = 1; k <= 400 && !found; k += 1) {
          for (const dir of [1, -1]) {
            const u = mid + dir * k * 0.5;
            if (u < lo || u > hi) continue;
            const g = dimGeom(d, u);
            if (clear(g)) { found = g; break; }
          }
        }
        if (found) best = found;
      }
      d.g = best;
      d.tpos = d.vertical ? best.text.y : best.text.x;
      placed.push(best.box);
    });
    // labels with a list of spots: the first spot clear of every line and figure
    const allSegs = geomSegs.slice();
    m.dims.forEach((d) => d.g.lines.forEach((l) => allSegs.push([l.x1, l.y1, l.x2, l.y2])));
    m.ents.filter((e) => e.t === "text" && e.auto).forEach((e) => {
      const others = m.ents.filter((q) => q.t === "text" && q !== e).map((q) => textBox(q, margin)).concat(placed);
      for (const [x, y] of e.auto) {
        const b = textBox({ ...e, x, y }, margin);
        if (!allSegs.some((sg) => segHitsBox(sg, b)) && !others.some((q) => boxHit(q, b))) { e.x = x; e.y = y; break; }
      }
    });
    return m;
  }

  // Concrete marks: small triangles and dots where nothing else is.
  function concreteMarks(m) {
    const box = m.meta.concreteBox;
    if (!box) return;
    const margin = 3;
    const segs = [];
    m.ents.forEach((e) => entSegments(e).forEach((s) => segs.push(s)));
    m.dims.forEach((d) => d.g.lines.forEach((l) => segs.push([l.x1, l.y1, l.x2, l.y2])));
    const boxes = m.ents.filter((e) => e.t === "text").map((e) => textBox(e, margin)).concat(m.dims.map((d) => d.g.box));
    let seed = 0;
    for (const ch of String(m.meta.code)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const W = box.x2 - box.x1, H = box.y2 - box.y1;
    const want = Math.max(4, Math.round((W * H) / 8500));
    let made = 0;
    for (let tries = 0; tries < 2000 && made < want; tries += 1) {
      const cx = box.x1 + 8 + rnd() * (W - 16), cy = box.y1 + 8 + rnd() * (H - 16), s = 8 + rnd() * 3, ang = rnd() * 2 * Math.PI;
      const pts = [0, 1, 2].map((k) => ({ x: cx + s * 0.58 * Math.cos(ang + (k * 2 * Math.PI) / 3), y: cy + s * 0.58 * Math.sin(ang + (k * 2 * Math.PI) / 3) }));
      const bb = { x1: Math.min(...pts.map((q) => q.x)) - margin, x2: Math.max(...pts.map((q) => q.x)) + margin, y1: Math.min(...pts.map((q) => q.y)) - margin, y2: Math.max(...pts.map((q) => q.y)) + margin };
      if (segs.some((sg) => segHitsBox(sg, bb)) || boxes.some((q) => boxHit(q, bb))) continue;
      m.poly(ROLE.concreteMark, pts, true);
      boxes.push(bb);
      made += 1;
    }
  }

  // ---- the check ---------------------------------------------------------------
  // Every figure and every text against every line (its own dimension's lines
  // excepted) and against every other figure / text.
  function overlaps(m) {
    const out = [];
    const items = [];
    m.ents.filter((e) => e.t === "text").forEach((e) => items.push({ box: textBox(e, 0.5), what: `text "${e.s}"`, own: null }));
    // a line on the edge of a figure counts: every box is grown by 0.5 mm
    m.dims.forEach((d, i) => items.push({ box: { x1: d.g.box.x1 - 0.5, x2: d.g.box.x2 + 0.5, y1: d.g.box.y1 - 0.5, y2: d.g.box.y2 + 0.5 }, what: `dimension ${d.g.text.s}`, own: i }));
    const segs = [];
    m.ents.forEach((e) => { if (e.t !== "text") entSegments(e).forEach((s) => segs.push({ s, own: null })); });
    m.dims.forEach((d, i) => d.g.lines.forEach((l) => segs.push({ s: [l.x1, l.y1, l.x2, l.y2], own: i })));
    items.forEach((it, i) => {
      segs.forEach((sg) => { if (sg.own !== it.own || it.own == null) { if (sg.own === it.own && it.own != null) return; if (segHitsBox(sg.s, it.box)) out.push(`${it.what} touches a line`); } });
      items.forEach((jt, j) => { if (j > i && boxHit(it.box, jt.box)) out.push(`${it.what} overlaps ${jt.what}`); });
    });
    return Array.from(new Set(out));
  }

  // ---- public: build -------------------------------------------------------------
  function detail(plate, section, options) {
    if (!plate || !section) throw new Error("A base plate type and a section are needed.");
    if (plate.family !== "U" && plate.family !== "L") throw new Error(`${plate.code}: no detail is drawn for this connection.`);
    if (section.type && section.type !== plate.family) throw new Error(`${plate.code} is for ${plate.family} posts, not ${section.name || section.type}.`);
    const m = plate.family === "L" ? lDetail(plate, section, options) : uDetail(plate, section, options);
    layout(m);
    concreteMarks(m);
    return m;
  }

  // ---- DXF (AC1015) -------------------------------------------------------------
  function num(v) {
    if (!Number.isFinite(v)) v = 0;
    let s = (Math.abs(v) < 5e-7 ? 0 : v).toFixed(6).replace(/0+$/, "");
    return s.endsWith(".") ? s + "0" : s;
  }
  function str(s) {
    return String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").replace(/×/g, "x")
      .replace(/[^\x20-\x7e]/g, (ch) => "\\U+" + ("0000" + ch.charCodeAt(0).toString(16).toUpperCase()).slice(-4));
  }
  function toDxf(m) {
    const ents = [], blocks = [];
    const ext = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    const see = (x, y) => { ext.x1 = Math.min(ext.x1, x); ext.y1 = Math.min(ext.y1, y); ext.x2 = Math.max(ext.x2, x); ext.y2 = Math.max(ext.y2, y); };
    const E = (type, layer, sub, data, o) => ({ type, layer, sub, data, color: o && o.color, lt: o && o.lt });
    const textData = (e) => {
      const d = [[10, e.x], [20, e.y], [30, 0], [40, e.h], [1, str(e.s)]];
      if (e.rot) d.push([50, e.rot]);
      d.push([7, e.style]);
      if (e.ha || e.va) d.push([72, e.ha], [11, e.x], [21, e.y], [31, 0]);
      d.push([100, "AcDbText"]);
      if (e.va) d.push([73, e.va]);
      return d;
    };
    m.ents.forEach((e) => {
      if (e.t === "line") { ents.push(E("LINE", e.layer, "AcDbLine", [[10, e.x1], [20, e.y1], [30, 0], [11, e.x2], [21, e.y2], [31, 0]], { lt: e.lt })); see(e.x1, e.y1); see(e.x2, e.y2); }
      else if (e.t === "poly") { ents.push(E("LWPOLYLINE", e.layer, "AcDbPolyline", [[90, e.pts.length], [70, e.closed ? 1 : 0]].concat(e.pts.flatMap((p) => [[10, p.x], [20, p.y], [42, p.b || 0]])), { lt: e.lt })); e.pts.forEach((p) => see(p.x, p.y)); }
      else if (e.t === "circle") { ents.push(E("CIRCLE", e.layer, "AcDbCircle", [[10, e.x], [20, e.y], [30, 0], [40, e.r]])); see(e.x - e.r, e.y - e.r); see(e.x + e.r, e.y + e.r); }
      else if (e.t === "text") { ents.push(E("TEXT", e.layer, "AcDbText", textData(e))); const b = textBox(e, 0); see(b.x1, b.y1); see(b.x2, b.y2); }
    });
    m.dims.forEach((d) => {
      const g = d.g, be = [];
      g.lines.forEach((l) => be.push(E("LINE", "0", "AcDbLine", [[10, l.x1], [20, l.y1], [30, 0], [11, l.x2], [21, l.y2], [31, 0]], { color: l.kind === "ext" ? DIM.clre : DIM.clrd })));
      g.arrows.forEach((a) => be.push(E("SOLID", "0", "AcDbTrace", [[10, a[0].x], [20, a[0].y], [30, 0], [11, a[1].x], [21, a[1].y], [31, 0], [12, a[2].x], [22, a[2].y], [32, 0], [13, a[2].x], [23, a[2].y], [33, 0]], { color: DIM.clrd })));
      be.push(E("TEXT", "0", "AcDbText", textData({ x: g.text.x, y: g.text.y, h: g.text.h, s: g.text.s, style: "Standard", ha: 1, va: 2 }), { color: DIM.clrt }));
      [g.pa, g.pb, g.pd].forEach((p) => be.push(E("POINT", "Defpoints", "AcDbPoint", [[10, p.x], [20, p.y], [30, 0]])));
      g.lines.forEach((l) => { see(l.x1, l.y1); see(l.x2, l.y2); });
      see(g.box.x1, g.box.y1); see(g.box.x2, g.box.y2);
      const name = "*D" + (blocks.length + 1);
      blocks.push({ name, ents: be });
      const moved = Math.abs((d.vertical ? g.text.y : g.text.x) - (d.vertical ? (g.A.u + g.B.u) / 2 : (g.A.u + g.B.u) / 2)) > 0.01 || !g.fits;
      ents.push(E("DIMENSION", ROLE.dim, "AcDbDimension", [[2, name], [10, g.pd.x], [20, g.pd.y], [30, 0], [11, g.text.x], [21, g.text.y], [31, 0],
        [70, 32 + (moved ? 128 : 0)], [71, 5], [42, g.L], [3, DIM.name],
        [100, "AcDbAlignedDimension"], [13, g.pa.x], [23, g.pa.y], [33, 0], [14, g.pb.x], [24, g.pb.y], [34, 0], [50, d.vertical ? 90 : 0], [100, "AcDbRotatedDimension"]]));
    });
    return write(ents, blocks, ext);
  }

  function write(ents, blocks, ext) {
    let hnd = 0x30; const H = () => (hnd++).toString(16).toUpperCase();
    const L = [];
    const g = (c, v) => { L.push(String(c), typeof v === "number" ? (Number.isInteger(v) && !((c >= 10 && c < 60) || (c >= 140 && c < 148) || (c >= 210 && c < 240)) ? String(v) : num(v)) : String(v)); };
    const T = { vport: H(), ltype: H(), layer: H(), style: H(), view: H(), ucs: H(), appid: H(), dimstyle: H(), rec: H() };
    const layers = LAYERS.concat([["Defpoints", 7, -3]]), styleH = { Standard: H(), Writing: H() };
    const recMS = H(), recPS = H(), recTick = H(), recD = blocks.map(() => H());
    const root = H(), grp = H(), psn = H(), normal = H(), lays = H(), layM = H(), layP = H();
    const ok = Number.isFinite(ext.x1) && ext.x2 > ext.x1;
    const x1 = ok ? ext.x1 : 0, y1 = ok ? ext.y1 : 0, x2 = ok ? ext.x2 : 100, y2 = ok ? ext.y2 : 100;
    const head = (name) => { g(0, "SECTION"); g(2, name); }, end = () => g(0, "ENDSEC");
    const table = (name, h, n, extra) => { g(0, "TABLE"); g(2, name); g(5, h); g(330, 0); g(100, "AcDbSymbolTable"); g(70, n); if (extra) g(100, extra); };
    const rec = (type, h, owner, sub, name, hc) => { g(0, type); g(hc || 5, h); g(330, owner); g(100, "AcDbSymbolTableRecord"); g(100, sub); g(2, name); };
    const ent = (e, owner) => { g(0, e.type); g(5, H()); g(330, owner); g(100, "AcDbEntity"); g(8, e.layer); if (e.lt) g(6, e.lt); if (e.color != null) g(62, e.color); g(100, e.sub); e.data.forEach((d) => g(d[0], d[1])); };
    head("HEADER");
    g(9, "$ACADVER"); g(1, "AC1015");
    g(9, "$DWGCODEPAGE"); g(3, "ANSI_1252");
    g(9, "$INSBASE"); g(10, 0); g(20, 0); g(30, 0);
    g(9, "$EXTMIN"); g(10, x1); g(20, y1); g(30, 0);
    g(9, "$EXTMAX"); g(10, x2); g(20, y2); g(30, 0);
    g(9, "$LTSCALE"); g(40, 1); g(9, "$PSLTSCALE"); g(70, 0);
    g(9, "$TEXTSTYLE"); g(7, "Standard");
    g(9, "$CLAYER"); g(8, "0");
    g(9, "$DIMSCALE"); g(40, U); g(9, "$DIMASZ"); g(40, DIM.asz); g(9, "$DIMEXO"); g(40, DIM.exo); g(9, "$DIMEXE"); g(40, DIM.exe);
    g(9, "$DIMTXT"); g(40, DIM.txt); g(9, "$DIMGAP"); g(40, DIM.gap); g(9, "$DIMLFAC"); g(40, 1);
    g(9, "$DIMTIH"); g(70, 1); g(9, "$DIMTOH"); g(70, 1); g(9, "$DIMTAD"); g(70, 0); g(9, "$DIMZIN"); g(70, 8);
    g(9, "$DIMCLRD"); g(70, DIM.clrd); g(9, "$DIMCLRE"); g(70, DIM.clre); g(9, "$DIMCLRT"); g(70, DIM.clrt);
    g(9, "$DIMSTYLE"); g(2, DIM.name);
    g(9, "$DIMDEC"); g(70, 0); g(9, "$DIMLUNIT"); g(70, 2); g(9, "$DIMDSEP"); g(70, 46); g(9, "$DIMATFIT"); g(70, 3); g(9, "$DIMTMOVE"); g(70, 2);
    g(9, "$DIMTXSTY"); g(7, "Standard");
    g(9, "$LUNITS"); g(70, 2); g(9, "$LUPREC"); g(70, 0); g(9, "$AUNITS"); g(70, 0); g(9, "$AUPREC"); g(70, 0);
    g(9, "$INSUNITS"); g(70, 4);
    g(9, "$MEASUREMENT"); g(70, 1);
    g(9, "$LWDISPLAY"); g(290, 1);
    g(9, "$HANDSEED"); g(5, "@@SEED@@");
    end();
    head("CLASSES");
    [["ACDBDICTIONARYWDFLT", "AcDbDictionaryWithDefault"], ["ACDBPLACEHOLDER", "AcDbPlaceHolder"]].forEach((q) => { g(0, "CLASS"); g(1, q[0]); g(2, q[1]); g(3, "ObjectDBX Classes"); g(90, 0); g(280, 0); g(281, 0); });
    end();
    head("TABLES");
    table("VPORT", T.vport, 1);
    rec("VPORT", H(), T.vport, "AcDbViewportTableRecord", "*Active"); g(70, 0);
    g(10, 0); g(20, 0); g(11, 1); g(21, 1); g(12, (x1 + x2) / 2); g(22, (y1 + y2) / 2); g(13, 0); g(23, 0); g(14, 10); g(24, 10); g(15, 10); g(25, 10);
    g(16, 0); g(26, 0); g(36, 1); g(17, 0); g(27, 0); g(37, 0); g(40, Math.max((y2 - y1) * 1.08, ((x2 - x1) * 1.08) / 1.6)); g(41, 1.6); g(42, 50); g(43, 0); g(44, 0); g(50, 0); g(51, 0);
    g(71, 0); g(72, 1000); g(73, 1); g(74, 3); g(75, 0); g(76, 0); g(77, 0); g(78, 0);
    g(0, "ENDTAB");
    const ltypes = [["ByBlock", "", []], ["ByLayer", "", []], ["Continuous", "Solid line", []],
      ["DASHED", "Dashed __ __ __ __", [12.7, -6.35]], ["HIDDEN", "Hidden __ __ __ __", [6.35, -3.175]]];
    table("LTYPE", T.ltype, ltypes.length);
    ltypes.forEach((q) => {
      rec("LTYPE", H(), T.ltype, "AcDbLinetypeTableRecord", q[0]); g(70, 0); g(3, q[1]); g(72, 65); g(73, q[2].length);
      g(40, q[2].reduce((s, v) => s + Math.abs(v), 0)); q[2].forEach((v) => { g(49, v); g(74, 0); });
    });
    g(0, "ENDTAB");
    table("LAYER", T.layer, layers.length);
    layers.forEach((q) => { rec("LAYER", H(), T.layer, "AcDbLayerTableRecord", q[0]); g(70, 0); g(62, q[1]); g(6, "Continuous"); if (q[0] === "Defpoints") g(290, 0); g(370, q[2]); g(390, normal); });
    g(0, "ENDTAB");
    table("STYLE", T.style, 2);
    ["Standard", "Writing"].forEach((n) => { rec("STYLE", styleH[n], T.style, "AcDbTextStyleTableRecord", n); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, TXT.dim); g(3, "arial.ttf"); g(4, ""); });
    g(0, "ENDTAB");
    table("VIEW", T.view, 0); g(0, "ENDTAB");
    table("UCS", T.ucs, 0); g(0, "ENDTAB");
    table("APPID", T.appid, 1);
    rec("APPID", H(), T.appid, "AcDbRegAppTableRecord", "ACAD"); g(70, 0);
    g(0, "ENDTAB");
    table("DIMSTYLE", T.dimstyle, 3, "AcDbDimStyleTable");
    rec("DIMSTYLE", H(), T.dimstyle, "AcDbDimStyleTableRecord", "Standard", 105); g(70, 0); g(340, styleH.Standard);
    // the office style, oblique ticks (as the beam details)
    rec("DIMSTYLE", H(), T.dimstyle, "AcDbDimStyleTableRecord", OFFICE_DIM.name, 105); g(70, 0);
    g(40, U); g(41, OFFICE_DIM.asz); g(42, OFFICE_DIM.exo); g(44, OFFICE_DIM.exe); g(73, 0); g(74, 0); g(77, 0); g(78, 8);
    g(140, OFFICE_DIM.txt); g(144, 1); g(147, OFFICE_DIM.gap); g(176, DIM.clrd); g(177, DIM.clre); g(178, DIM.clrt);
    g(271, 0); g(277, 2); g(278, 46); g(289, 2); g(340, styleH.Standard); g(342, recTick); g(343, recTick); g(344, recTick);
    // the details' style: same colours and text, filled arrows, horizontal figures
    rec("DIMSTYLE", H(), T.dimstyle, "AcDbDimStyleTableRecord", DIM.name, 105); g(70, 0);
    g(40, U); g(41, DIM.asz); g(42, DIM.exo); g(44, DIM.exe); g(73, 1); g(74, 1); g(77, 0); g(78, 8);
    g(140, DIM.txt); g(144, 1); g(147, DIM.gap); g(176, DIM.clrd); g(177, DIM.clre); g(178, DIM.clrt);
    g(271, 0); g(277, 2); g(278, 46); g(279, 2); g(289, 3); g(340, styleH.Standard);
    g(0, "ENDTAB");
    table("BLOCK_RECORD", T.rec, 3 + blocks.length);
    rec("BLOCK_RECORD", recMS, T.rec, "AcDbBlockTableRecord", "*Model_Space"); g(340, layM);
    rec("BLOCK_RECORD", recPS, T.rec, "AcDbBlockTableRecord", "*Paper_Space"); g(340, layP);
    rec("BLOCK_RECORD", recTick, T.rec, "AcDbBlockTableRecord", "_OBLIQUE");
    blocks.forEach((b, i) => rec("BLOCK_RECORD", recD[i], T.rec, "AcDbBlockTableRecord", b.name));
    g(0, "ENDTAB");
    end();
    head("BLOCKS");
    const block = (name, owner, flags, paper, body) => {
      g(0, "BLOCK"); g(5, H()); g(330, owner); g(100, "AcDbEntity"); if (paper) g(67, 1); g(8, "0"); g(100, "AcDbBlockBegin"); g(2, name); g(70, flags); g(10, 0); g(20, 0); g(30, 0); g(3, name); g(1, "");
      if (body) body();
      g(0, "ENDBLK"); g(5, H()); g(330, owner); g(100, "AcDbEntity"); if (paper) g(67, 1); g(8, "0"); g(100, "AcDbBlockEnd");
    };
    block("*Model_Space", recMS, 0, false);
    block("*Paper_Space", recPS, 0, true);
    block("_OBLIQUE", recTick, 0, false, () => ent({ type: "LINE", layer: "0", sub: "AcDbLine", color: 0, data: [[10, -0.5], [20, -0.5], [30, 0], [11, 0.5], [21, 0.5], [31, 0]] }, recTick));
    blocks.forEach((b, i) => block(b.name, recD[i], 1, false, () => b.ents.forEach((e) => ent(e, recD[i]))));
    end();
    head("ENTITIES");
    ents.forEach((e) => ent(e, recMS));
    end();
    head("OBJECTS");
    g(0, "DICTIONARY"); g(5, root); g(330, 0); g(100, "AcDbDictionary"); g(281, 1); g(3, "ACAD_GROUP"); g(350, grp); g(3, "ACAD_LAYOUT"); g(350, lays); g(3, "ACAD_PLOTSTYLENAME"); g(350, psn);
    g(0, "DICTIONARY"); g(5, grp); g(330, root); g(100, "AcDbDictionary"); g(281, 1);
    g(0, "ACDBDICTIONARYWDFLT"); g(5, psn); g(330, root); g(100, "AcDbDictionary"); g(281, 1); g(3, "Normal"); g(350, normal); g(100, "AcDbDictionaryWithDefault"); g(340, normal);
    g(0, "ACDBPLACEHOLDER"); g(5, normal); g(330, psn);
    g(0, "DICTIONARY"); g(5, lays); g(330, root); g(100, "AcDbDictionary"); g(281, 1); g(3, "Model"); g(350, layM); g(3, "Layout1"); g(350, layP);
    [[layM, "Model", 1024, 0, recMS], [layP, "Layout1", 0, 1, recPS]].forEach((q) => {
      g(0, "LAYOUT"); g(5, q[0]); g(330, lays); g(100, "AcDbPlotSettings"); g(1, ""); g(4, "A3"); g(6, ""); g(40, 7.5); g(41, 20); g(42, 7.5); g(43, 20); g(44, 420); g(45, 297); g(46, 0); g(47, 0); g(48, 0); g(49, 0);
      g(140, 0); g(141, 0); g(142, 1); g(143, 1); g(70, q[2]); g(72, 1); g(73, 0); g(74, 5); g(7, ""); g(75, 16); g(76, 0); g(77, 2); g(78, 300); g(147, 1); L.push("148", "0.0", "149", "0.0");
      g(100, "AcDbLayout"); g(1, q[1]); g(70, 1); g(71, q[3]); g(10, 0); g(20, 0); g(11, 420); g(21, 297); g(12, 0); g(22, 0); g(32, 0); L.push("14", "1e+20", "24", "1e+20", "34", "1e+20", "15", "-1e+20", "25", "-1e+20", "35", "-1e+20");
      L.push("146", "0.0"); g(13, 0); g(23, 0); g(33, 0); g(16, 1); g(26, 0); g(36, 0); g(17, 0); g(27, 1); g(37, 0); g(76, 1); g(330, q[4]);
    });
    end();
    g(0, "EOF");
    return L.join("\r\n").replace("@@SEED@@", (hnd + 16).toString(16).toUpperCase()) + "\r\n";
  }

  // ---- SVG preview -----------------------------------------------------------
  const ACI = { 7: "#111111", 50: "#7a6a00", 124: "#2a8a8a", 252: "#7a7a7a", 1: "#c00000", 115: "#1f5aa8", 42: "#8a5a00", 8: "#6a6a6a", 253: "#555555", 0: "#111111" };
  // toSvg(m)               fixed size (preview files)
  // toSvg(m, {page: true}) fills its container: strokes in screen pixels
  function toSvg(m, opts) {
    const page = !!(opts && typeof opts === "object" && opts.page);
    const k = page ? 1 : (typeof opts === "number" ? opts : 1.6);
    const nss = page ? ' vector-effect="non-scaling-stroke"' : "";
    const items = [];
    const ext = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    const see = (x, y) => { ext.x1 = Math.min(ext.x1, x); ext.y1 = Math.min(ext.y1, y); ext.x2 = Math.max(ext.x2, x); ext.y2 = Math.max(ext.y2, y); };
    const colorOf = (layer) => { const l = LAYERS.find((q) => q[0] === layer); return ACI[l ? l[1] : 7] || "#111"; };
    const widthOf = (layer) => { const l = LAYERS.find((q) => q[0] === layer); return l && l[2] > 0 ? Math.max(0.6, l[2] / 25) : 0.6; };
    const dash = (lt) => (lt === "DASHED" ? ' stroke-dasharray="12.7 6.35"' : lt === "HIDDEN" ? ' stroke-dasharray="6.35 3.175"' : "");
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    m.ents.forEach((e) => {
      if (e.t === "line") { items.push(`<line x1="${e.x1}" y1="${-e.y1}" x2="${e.x2}" y2="${-e.y2}" stroke="${colorOf(e.layer)}" stroke-width="${page ? Math.max(0.8, widthOf(e.layer)) : widthOf(e.layer) / k}"${dash(e.lt)}${nss}/>`); see(e.x1, e.y1); see(e.x2, e.y2); }
      else if (e.t === "poly") {
        const n = e.pts.length; let dd = `M ${e.pts[0].x} ${-e.pts[0].y}`;
        for (let i = 1; i <= (e.closed ? n : n - 1); i += 1) {
          const p = e.pts[i - 1], q = e.pts[i % n];
          if (p.b) { const th = 4 * Math.atan(p.b), c = Math.hypot(q.x - p.x, q.y - p.y), rad = c / (2 * Math.sin(Math.abs(th) / 2)); dd += ` A ${rad} ${rad} 0 ${Math.abs(th) > Math.PI ? 1 : 0} ${p.b > 0 ? 0 : 1} ${q.x} ${-q.y}`; }
          else dd += ` L ${q.x} ${-q.y}`;
        }
        if (e.closed) dd += " Z";
        items.push(`<path d="${dd}" fill="none" stroke="${colorOf(e.layer)}" stroke-width="${page ? Math.max(0.8, widthOf(e.layer)) : widthOf(e.layer) / k}"${dash(e.lt)}${nss}/>`);
        e.pts.forEach((p) => see(p.x, p.y));
      } else if (e.t === "circle") { items.push(`<circle cx="${e.x}" cy="${-e.y}" r="${e.r}" fill="none" stroke="${colorOf(e.layer)}" stroke-width="${page ? 0.9 : widthOf(e.layer) / k}"${nss}/>`); see(e.x - e.r, e.y - e.r); see(e.x + e.r, e.y + e.r); }
      else if (e.t === "text") {
        const anchor = e.ha === 1 ? "middle" : e.ha === 2 ? "end" : "start", base = e.va === 2 ? "central" : "alphabetic";
        items.push(`<text x="${e.x}" y="${-e.y}" font-family="Arial" font-size="${e.h * 1.4}" fill="${colorOf(e.layer)}" text-anchor="${anchor}" dominant-baseline="${base}"${e.rot ? ` transform="rotate(${-e.rot} ${e.x} ${-e.y})"` : ""}>${esc(e.s)}</text>`);
        const b = textBox(e, 0); see(b.x1, b.y1); see(b.x2, b.y2);
      }
    });
    m.dims.forEach((d) => {
      const g = d.g;
      g.lines.forEach((l) => { items.push(`<line x1="${l.x1}" y1="${-l.y1}" x2="${l.x2}" y2="${-l.y2}" stroke="#555" stroke-width="${page ? 0.6 : 0.5 / k}"${nss}/>`); see(l.x1, l.y1); see(l.x2, l.y2); });
      g.arrows.forEach((a) => items.push(`<polygon points="${a.map((p) => `${p.x},${-p.y}`).join(" ")}" fill="#555"/>`));
      items.push(`<text x="${g.text.x}" y="${-g.text.y}" font-family="Arial" font-size="${g.text.h * 1.4}" fill="#111" text-anchor="middle" dominant-baseline="central">${esc(g.text.s)}</text>`);
      see(g.box.x1, g.box.y1); see(g.box.x2, g.box.y2);
    });
    const pad = 20, W = ext.x2 - ext.x1 + 2 * pad, Hh = ext.y2 - ext.y1 + 2 * pad;
    const size = page
      ? `width="100%" preserveAspectRatio="xMidYMin meet" role="img" aria-label="${esc(m.meta.code)} base connection, elevation and plan"`
      : `width="${Math.round(W * k)}" height="${Math.round(Hh * k)}"`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ext.x1 - pad} ${-ext.y2 - pad} ${W} ${Hh}" ${size} style="background:#fff">${items.join("")}</svg>`;
  }

  // The detail of the connection the selection chose for a cantilever post:
  // {ok, base, plate, model} or {ok: false, reason: "none" | "special"}.
  // The last drawing is kept, so the page and its record share one.
  let memo = null;
  function forSelection(connections, section) {
    const engine = windpost.connectionSelectionEngine;
    const base = engine && engine.baseTypeSummary ? engine.baseTypeSummary(connections) : null;
    if (!base) return { ok: false, reason: "none" };
    if (base.special) return { ok: false, reason: "special", base };
    const db = windpost.connectionsDatabase;
    const plate = db && db.basePlates.find((p) => p.code === base.code);
    if (!plate || !section || (section.type !== "U" && section.type !== "L") || plate.family !== section.type) return { ok: false, reason: "none", base };
    const key = JSON.stringify([plate, section.name, section.a_mm, section.b_mm, section.t_mm, section.innerRadius_mm, clearance(), lEmbedment(), turned]);
    if (!memo || memo.key !== key) memo = { key, model: detail(plate, section) };
    return { ok: true, base, plate, model: memo.model };
  }

  windpost.baseConnectionDetail = Object.freeze({ clearance, lEmbedment, setUTurned, uTurned, LAYERS, ROLE, DIM, STD, detail, forSelection, toDxf, toSvg, overlaps, dimGeom, textW });
  if (typeof module !== "undefined" && module.exports) module.exports = windpost.baseConnectionDetail;
})(typeof window !== "undefined" ? window : globalThis);
