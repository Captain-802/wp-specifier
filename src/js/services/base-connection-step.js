(function initialiseBaseConnectionStep(global) {
  "use strict";

  // Cantilever base connection as a STEP file (owner, 11 Dec 2026): the
  // connection drawn on the page as a 3D model that opens in any CAD program
  // (an AP214 assembly of solids): the post (500 mm stub), the base plate with
  // its holes, the stiffener(s), the anchors (owner, 11 Dec 2026: stud, washer
  // and hex nut in every hole) and the concrete under the plate, each a named
  // part, coloured. Same geometry as the 2D details:
  //   X along the plate, X = 0 the INSIDE LEAF line (the concrete edge)
  //   Y up, Y = 0 the top of the plate
  //   Z across the plate (Z = - the plan's y)
  //
  //   parts(plate, section, options)  -> [{name, colour, prisms}]
  //   toStep(parts, title)            -> STEP text (ISO 10303-21)
  //   forConnection(plate, section)   -> {name, text, parts}
  //   check(parts)                    -> topology and volume of every solid
  // Pure: no DOM.

  const windpost = global.Windpost = global.Windpost || {};

  const POST_LENGTH = 500;          // post stub, mm
  const CONC_DEPTH = 150;           // concrete under the plate, as the elevations
  const CONC_SIDE = 100;            // concrete beyond each long edge of the plate
  const REAR = 6;                   // plate behind the post
  const HOLE_R = 7;                 // 14 mm holes
  const COLOURS = { post: [0.62, 0.66, 0.72], plate: [0.45, 0.52, 0.62], stiffener: [0.45, 0.52, 0.62], anchors: [0.30, 0.32, 0.36], concrete: [0.78, 0.78, 0.75] };
  // the anchors as the 2D details draw them (M12 stud 160 long, 10 above the nut)
  const ANCHOR = { d: 12, washerD: 24, washerT: 2.5, nutW: 20, nutH: 10, protrude: 10, length: 160 };

  // ---- 2D loops of lines and arcs ----------------------------------------------
  const L = (a, b) => ({ arc: false, a, b });
  const A = (a, b, c, ccw) => ({ arc: true, a, b, c, ccw });

  function poly(points) {
    return points.map((p, i) => L(p, points[(i + 1) % points.length]));
  }
  // signed sweep of an arc, radians (counter-clockwise positive)
  function sweep(s) {
    const a0 = Math.atan2(s.a[1] - s.c[1], s.a[0] - s.c[0]), a1 = Math.atan2(s.b[1] - s.c[1], s.b[0] - s.c[0]);
    let d = a1 - a0;
    if (s.ccw) { while (d <= 0) d += 2 * Math.PI; } else { while (d >= 0) d -= 2 * Math.PI; }
    return d;
  }
  const radius = (s) => Math.hypot(s.a[0] - s.c[0], s.a[1] - s.c[1]);
  // signed area of a loop (counter-clockwise positive), arcs exact
  function area(loop) {
    let sum = 0;
    loop.forEach((s) => {
      sum += (s.a[0] * s.b[1] - s.b[0] * s.a[1]) / 2;
      if (s.arc) { const th = sweep(s), r = radius(s); sum += (r * r / 2) * (th - Math.sin(th)); }
    });
    return sum;
  }
  function reversed(loop) {
    return loop.slice().reverse().map((s) => (s.arc ? A(s.b, s.a, s.c, !s.ccw) : L(s.b, s.a)));
  }
  // the outer loop counter-clockwise, holes clockwise
  const ccw = (loop) => (area(loop) < 0 ? reversed(loop) : loop);
  const cw = (loop) => (area(loop) > 0 ? reversed(loop) : loop);
  function circle(cx, cy, r) {
    const p0 = [cx + r, cy], p1 = [cx - r, cy];
    return [A(p0, p1, [cx, cy], false), A(p1, p0, [cx, cy], false)];
  }

  // ---- the connection's solids -------------------------------------------------
  const PLAN = { e1: [1, 0, 0], e2: [0, 0, -1] };     // plan (x, y): u = +Y
  const ELEV = { e1: [1, 0, 0], e2: [0, 1, 0] };      // elevation (x, z): u = +Z

  function rowsOf(p) {
    const rows = [Number(p.firstRow_mm)];
    (p.rowPitches_mm || []).forEach((s) => rows.push(rows[rows.length - 1] + Number(s)));
    return rows;
  }
  function settings(options) {
    const D = windpost.baseConnectionDetail;
    const o = options || {};
    return {
      c: o.clearance != null ? o.clearance : (D && D.clearance ? D.clearance() : 6),
      emb: o.embedment != null ? o.embedment : (D && D.lEmbedment ? D.lEmbedment() : 90),
      post: o.postLength || POST_LENGTH,
      anchor: (D && D.STD && D.STD.anchor) || ANCHOR,
      // the U post turned 180 degrees, as the page's tick turns the drawings
      turned: o.turned != null ? !!o.turned : !!(D && D.uTurned && D.uTurned())
    };
  }

  function uPostLoop(s, c) {
    const a = s.a, b = s.b, t = s.t, ri = s.ri, ro = ri + t;
    const xR = -(c + a), xF = -c, yW = b / 2, yT = -b / 2;
    return [
      L([xR, yT], [xR, yW - ro]), A([xR, yW - ro], [xR + ro, yW], [xR + ro, yW - ro], false),
      L([xR + ro, yW], [xF - ro, yW]), A([xF - ro, yW], [xF, yW - ro], [xF - ro, yW - ro], false),
      L([xF, yW - ro], [xF, yT]), L([xF, yT], [xF - t, yT]), L([xF - t, yT], [xF - t, yW - t - ri]),
      A([xF - t, yW - t - ri], [xF - t - ri, yW - t], [xF - t - ri, yW - t - ri], true),
      L([xF - t - ri, yW - t], [xR + t + ri, yW - t]),
      A([xR + t + ri, yW - t], [xR + t, yW - t - ri], [xR + t + ri, yW - t - ri], true),
      L([xR + t, yW - t - ri], [xR + t, yT]), L([xR + t, yT], [xR, yT])
    ];
  }
  // the loop mirrored across the plate's centre line (y -> -y), arcs turned the other way
  const mirrorLoop = (loop) => loop.map((g) => {
    const m = (q) => [q[0], -q[1]];
    return g.arc ? A(m(g.a), m(g.b), m(g.c), !g.ccw) : L(m(g.a), m(g.b));
  });
  function lPostLoop(s, emb, ts) {
    const a = s.a, b = s.b, t = s.t, ri = s.ri, ro = ri + t;
    const xE = emb, xR = emb - a, yI = ts / 2, yO = ts / 2 + t, yT = yO - b;
    return [
      L([xR, yT], [xR, yO - ro]), A([xR, yO - ro], [xR + ro, yO], [xR + ro, yO - ro], false),
      L([xR + ro, yO], [xE, yO]), L([xE, yO], [xE, yI]), L([xE, yI], [xR + t + ri, yI]),
      A([xR + t + ri, yI], [xR + t, yI - ri], [xR + t + ri, yI - ri], true),
      L([xR + t, yI - ri], [xR + t, yT]), L([xR + t, yT], [xR, yT])
    ];
  }
  function sectionOf(section) {
    const t = Number(section.t_mm);
    const ri = Number.isFinite(Number(section.innerRadius_mm)) ? Number(section.innerRadius_mm) : 1.5 * t;
    return { a: Number(section.a_mm), b: Number(section.b_mm), t, ri, name: section.name || "" };
  }

  // prism: loops in a frame's (s, t) plane from origin o, extruded `depth` along e1 x e2
  const prism = (frame, origin, depth, outer, holes, label) => ({ e1: frame.e1, e2: frame.e2, origin, depth, outer: ccw(outer), holes: (holes || []).map(cw), label });

  // one anchor in a hole at plan (x, y): the stud through the plate into the
  // concrete, the washer on the plate and the hex nut (flats facing X, as the
  // elevation shows them 20 wide), washer and nut bored for the stud
  function anchorPrisms(A, x, y, k) {
    const top = A.washerT + A.nutH + A.protrude, R = A.nutW / Math.sqrt(3);
    const hex = [0, 1, 2, 3, 4, 5].map((i) => {
      const t = (30 + 60 * i) * Math.PI / 180;
      return [x + R * Math.cos(t), y + R * Math.sin(t)];
    });
    return [
      prism(PLAN, [0, top - A.length, 0], A.length, circle(x, y, A.d / 2), [], `stud ${k}`),
      prism(PLAN, [0, 0, 0], A.washerT, circle(x, y, A.washerD / 2), [circle(x, y, A.d / 2)], `washer ${k}`),
      prism(PLAN, [0, A.washerT, 0], A.nutH, poly(hex), [circle(x, y, A.d / 2)], `nut ${k}`)
    ];
  }

  function parts(plate, section, options) {
    const p = plate, s = sectionOf(section), o = settings(options);
    const name = p.name || p.code;
    const tp = Number(p.plateThk_mm), B = Number(p.plateWid_mm), R = Number(p.plateLen_mm);
    const h = Number(p.stiffH1_mm), ts = Number(p.stiffThk_mm), flat = Number(p.stiffL1_mm) || 50;
    const isL = p.family === "L";
    const two = !isL && Number(p.stiffeners) === 2;
    const rows = rowsOf(p), Yb = B / 2 - Number(p.boltEdge_mm);
    const x0 = isL ? o.emb - s.a - REAR : -(o.c + s.a + REAR);
    const out = [];
    // the post, standing on the plate
    out.push({ role: "post", name: `${name} post ${s.name}`.trim(), colour: COLOURS.post,
      prisms: [prism(PLAN, [0, 0, 0], o.post, isL ? lPostLoop(s, o.emb, ts) : (o.turned ? mirrorLoop(uPostLoop(s, o.c)) : uPostLoop(s, o.c)))] });
    // the base plate, under Y = 0, with its holes
    const holes = [];
    rows.forEach((x) => { holes.push(circle(x, Yb, HOLE_R)); holes.push(circle(x, -Yb, HOLE_R)); });
    out.push({ role: "plate", name: `${name} plate`, colour: COLOURS.plate,
      prisms: [prism(PLAN, [0, -tp, 0], tp, poly([[x0, -B / 2], [R, -B / 2], [R, B / 2], [x0, B / 2]]), holes)] });
    // the stiffener(s)
    let stiff;
    if (isL) {
      stiff = [prism(ELEV, [0, 0, -ts / 2], ts, poly([[o.emb - flat, 0], [o.emb - flat, h], [o.emb, h], [R, 0]]))];
    } else if (!two) {
      stiff = [prism(ELEV, [0, 0, -ts / 2], ts, poly([[-o.c, 0], [-o.c, h], [-o.c + flat, h], [R, 0]]))];
    } else {
      // U-G: two, from the post's rear face, along the web back and the flange tips
      const prof = poly([[-(o.c + s.a), 0], [-(o.c + s.a), h], [-o.c + flat, h], [R, 0]]);
      stiff = [prism(ELEV, [0, 0, s.b / 2], ts, prof), prism(ELEV, [0, 0, -s.b / 2 - ts], ts, prof)];
    }
    out.push({ role: "stiffener", name: `${name} ${two ? "stiffeners" : "stiffener"}`, colour: COLOURS.stiffener, prisms: stiff });
    // the anchors, one in every hole
    const anchors = [];
    rows.forEach((x) => [Yb, -Yb].forEach((y) => anchors.push(...anchorPrisms(o.anchor, x, y, anchors.length / 3 + 1))));
    out.push({ role: "anchors", name: `${name} anchors`, colour: COLOURS.anchors, prisms: anchors });
    // the concrete under the plate, from the INSIDE LEAF line
    const beyond = isL ? 180 : 15;
    out.push({ role: "concrete", name: `${name} concrete`, colour: COLOURS.concrete,
      prisms: [prism(ELEV, [0, 0, -(B / 2 + CONC_SIDE)], B + 2 * CONC_SIDE,
        poly([[0, -tp], [R + beyond, -tp], [R + beyond, -tp - CONC_DEPTH], [0, -tp - CONC_DEPTH]]))] });
    return out;
  }

  // ---- vectors -------------------------------------------------------------------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

  // ---- the STEP writer -------------------------------------------------------------
  function num(v) {
    let s = String(Number(Number(v).toFixed(6)));
    if (s === "-0") s = "0";
    return /[.eE]/.test(s) ? s : s + ".";
  }
  const str = (s) => "'" + String(s).replace(/[^\x20-\x7e]/g, "?").replace(/'/g, "''") + "'";

  function writer() {
    const lines = [];
    let n = 0;
    const add_ = (body) => { n += 1; lines.push(`#${n}=${body};`); return `#${n}`; };
    const cache = new Map();
    const once = (key, body) => { if (!cache.has(key)) cache.set(key, add_(body)); return cache.get(key); };
    const point = (p) => add_(`CARTESIAN_POINT('',(${p.map(num).join(",")}))`);
    const dir = (d) => once("d" + d.map(num).join(","), `DIRECTION('',(${d.map(num).join(",")}))`);
    const axis = (o, z, x) => add_(`AXIS2_PLACEMENT_3D('',${point(o)},${dir(z)},${dir(x)})`);
    return { add: add_, point, dir, axis, lines, count: () => n };
  }

  // One extruded solid as a closed shell. Edges are shared by two faces with
  // opposite senses; side faces are planes (lines) or cylinders (arcs).
  function brep(w, pr, name, stats) {
    const u = unit(cross(pr.e1, pr.e2));
    const at = (q, hgt) => add(add(add(pr.origin, mul(pr.e1, q[0])), mul(pr.e2, q[1])), mul(u, hgt));
    const H = pr.depth;
    const faces = [];
    const loopsData = [pr.outer].concat(pr.holes);
    const built = loopsData.map((loop) => {
      const vb = loop.map((sg) => w.add(`VERTEX_POINT('',${w.point(at(sg.a, 0))})`));
      const vt = loop.map((sg) => w.add(`VERTEX_POINT('',${w.point(at(sg.a, H))})`));
      const n = loop.length;
      const curve = (sg, hgt) => {
        if (!sg.arc) {
          const d = sub(at(sg.b, hgt), at(sg.a, hgt));
          const vec = w.add(`VECTOR('',${w.dir(unit(d))},${num(Math.hypot(d[0], d[1], d[2]))})`);
          return w.add(`LINE('',${w.point(at(sg.a, hgt))},${vec})`);
        }
        return w.add(`CIRCLE('',${w.axis(at(sg.c, hgt), u, pr.e1)},${num(radius(sg))})`);
      };
      const bottom = loop.map((sg, i) => w.add(`EDGE_CURVE('',${vb[i]},${vb[(i + 1) % n]},${curve(sg, 0)},${sg.arc && !sg.ccw ? ".F." : ".T."})`));
      const top = loop.map((sg, i) => w.add(`EDGE_CURVE('',${vt[i]},${vt[(i + 1) % n]},${curve(sg, H)},${sg.arc && !sg.ccw ? ".F." : ".T."})`));
      const vert = loop.map((sg, i) => {
        const vec = w.add(`VECTOR('',${w.dir(u)},${num(H)})`);
        const line = w.add(`LINE('',${w.point(at(sg.a, 0))},${vec})`);
        return w.add(`EDGE_CURVE('',${vb[i]},${vt[i]},${line},.T.)`);
      });
      const oe = (e, sense) => w.add(`ORIENTED_EDGE('',*,*,${e},${sense ? ".T." : ".F."})`);
      // the side faces
      loop.forEach((sg, i) => {
        const j = (i + 1) % n;
        const el = w.add(`EDGE_LOOP('',(${[oe(bottom[i], true), oe(vert[j], true), oe(top[i], false), oe(vert[i], false)].join(",")}))`);
        const bound = w.add(`FACE_OUTER_BOUND('',${el},.T.)`);
        let surf, same = true;
        if (!sg.arc) {
          const t = unit(sub(at(sg.b, 0), at(sg.a, 0)));
          surf = w.add(`PLANE('',${w.axis(at(sg.a, 0), cross(t, u), t)})`);
        } else {
          surf = w.add(`CYLINDRICAL_SURFACE('',${w.axis(at(sg.c, 0), u, pr.e1)},${num(radius(sg))})`);
          same = sg.ccw;
        }
        faces.push(w.add(`ADVANCED_FACE('',(${bound}),${surf},${same ? ".T." : ".F."})`));
      });
      stats.vertices += 2 * n;
      stats.edges += 3 * n;
      stats.loops += n;
      stats.faces += n;
      return { bottom, top, oe };
    });
    // bottom (normal -u, loops reversed) and top (normal +u)
    const capBounds = (side) => built.map((b, k) => {
      const edges = side === "top" ? b.top.map((e) => b.oe(e, true)) : b.bottom.slice().reverse().map((e) => b.oe(e, false));
      const el = w.add(`EDGE_LOOP('',(${edges.join(",")}))`);
      return w.add(`${k === 0 ? "FACE_OUTER_BOUND" : "FACE_BOUND"}('',${el},.T.)`);
    });
    const bottomPlane = w.add(`PLANE('',${w.axis(pr.origin, mul(u, -1), pr.e1)})`);
    faces.push(w.add(`ADVANCED_FACE('',(${capBounds("bottom").join(",")}),${bottomPlane},.T.)`));
    const topPlane = w.add(`PLANE('',${w.axis(add(pr.origin, mul(u, H)), u, pr.e1)})`);
    faces.push(w.add(`ADVANCED_FACE('',(${capBounds("top").join(",")}),${topPlane},.T.)`));
    stats.faces += 2;
    stats.loops += 2 * built.length;
    stats.genus += pr.holes.length;
    stats.solids += 1;
    const shell = w.add(`CLOSED_SHELL('',(${faces.join(",")}))`);
    return w.add(`MANIFOLD_SOLID_BREP(${str(name)},${shell})`);
  }

  // a solid's name: the part's, numbered when the part holds several solids
  const solidName = (part, q, k) => (q.label ? `${part.name} ${q.label}` : part.prisms.length > 1 ? `${part.name} ${k + 1}` : part.name);

  function toStep(list, title, options) {
    if (options && options.singlePart) return toStepPart(list, title);
    const w = writer();
    const now = new Date().toISOString().slice(0, 19);
    const appCtx = w.add("APPLICATION_CONTEXT('automotive design')");
    w.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${appCtx})`);
    const prodCtx = w.add(`PRODUCT_CONTEXT('',${appCtx},'mechanical')`);
    const pdCtx = w.add(`PRODUCT_DEFINITION_CONTEXT('part definition',${appCtx},'design')`);
    const mm = w.add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
    const rad = w.add("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
    const ster = w.add("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
    const unc = w.add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),${mm},'distance_accuracy_value','confusion accuracy')`);
    const ctx = w.add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${ster}))REPRESENTATION_CONTEXT('Context3D','3D context with units'))`);
    const product = (name, id) => {
      const p = w.add(`PRODUCT(${str(id)},${str(name)},'',(${prodCtx}))`);
      w.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${p}))`);
      const pdf = w.add(`PRODUCT_DEFINITION_FORMATION('','',${p})`);
      const pd = w.add(`PRODUCT_DEFINITION('design','',${pdf},${pdCtx})`);
      const pds = w.add(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
      return { pd, pds };
    };
    const O = [0, 0, 0], Z = [0, 0, 1], X = [1, 0, 0];
    // the assembly
    const asm = product(title, title);
    const asmOrigin = w.axis(O, Z, X);
    const placements = list.map(() => w.axis(O, Z, X));
    const asmRep = w.add(`SHAPE_REPRESENTATION(${str(title)},(${[asmOrigin].concat(placements).join(",")}),${ctx})`);
    w.add(`SHAPE_DEFINITION_REPRESENTATION(${asm.pds},${asmRep})`);
    const styled = [];
    const stats = { solids: 0, faces: 0, edges: 0, vertices: 0, loops: 0, genus: 0 };
    list.forEach((part, i) => {
      const pr = product(part.name, part.name);
      const breps = part.prisms.map((q, k) => brep(w, q, solidName(part, q, k), stats));
      const origin = w.axis(O, Z, X);
      const rep = w.add(`ADVANCED_BREP_SHAPE_REPRESENTATION(${str(part.name)},(${breps.concat([origin]).join(",")}),${ctx})`);
      w.add(`SHAPE_DEFINITION_REPRESENTATION(${pr.pds},${rep})`);
      // placed at the assembly origin: every part is drawn in the assembly's axes
      const nauo = w.add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE(${str(String(i + 1))},${str(part.name)},'',${asm.pd},${pr.pd},$)`);
      const npds = w.add(`PRODUCT_DEFINITION_SHAPE('Placement','',${nauo})`);
      const idt = w.add(`ITEM_DEFINED_TRANSFORMATION('','',${origin},${placements[i]})`);
      const rel = w.add(`(REPRESENTATION_RELATIONSHIP('','',${rep},${asmRep})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${idt})SHAPE_REPRESENTATION_RELATIONSHIP())`);
      w.add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${rel},${npds})`);
      // colour
      const c = part.colour || [0.6, 0.6, 0.6];
      const rgb = w.add(`COLOUR_RGB('',${c.map(num).join(",")})`);
      const fill = w.add(`FILL_AREA_STYLE('',(${w.add(`FILL_AREA_STYLE_COLOUR('',${rgb})`)}))`);
      const side = w.add(`SURFACE_SIDE_STYLE('',(${w.add(`SURFACE_STYLE_FILL_AREA(${fill})`)}))`);
      const psa = w.add(`PRESENTATION_STYLE_ASSIGNMENT((${w.add(`SURFACE_STYLE_USAGE(.BOTH.,${side})`)}))`);
      breps.forEach((b) => styled.push(w.add(`STYLED_ITEM('colour',(${psa}),${b})`)));
    });
    w.add(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${styled.join(",")}),${ctx})`);
    const file = (title || "connection").replace(/[^A-Za-z0-9.]+/g, "-");
    const head = [
      "ISO-10303-21;",
      "HEADER;",
      `FILE_DESCRIPTION(('Cantilever base connection: post, base plate, stiffener, anchors and concrete'),'2;1');`,
      `FILE_NAME(${str(file + ".step")},${str(now)},(''),(''),'Windpost Select','Windpost Select','');`,
      "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
      "ENDSEC;",
      "DATA;"
    ];
    const text = head.concat(w.lines, ["ENDSEC;", "END-ISO-10303-21;", ""]).join("\r\n");
    return { text, stats, entities: w.count() };
  }

  // One part holding every solid (a multibody part)
  function toStepPart(list, title) {
    const w = writer();
    const now = new Date().toISOString().slice(0, 19);
    const appCtx = w.add("APPLICATION_CONTEXT('automotive design')");
    w.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${appCtx})`);
    const prodCtx = w.add(`PRODUCT_CONTEXT('',${appCtx},'mechanical')`);
    const pdCtx = w.add(`PRODUCT_DEFINITION_CONTEXT('part definition',${appCtx},'design')`);
    const mm = w.add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
    const rad = w.add("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
    const ster = w.add("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
    const unc = w.add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),${mm},'distance_accuracy_value','confusion accuracy')`);
    const ctx = w.add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${ster}))REPRESENTATION_CONTEXT('Context3D','3D context with units'))`);
    const p = w.add(`PRODUCT(${str(title)},${str(title)},'',(${prodCtx}))`);
    w.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${p}))`);
    const pdf = w.add(`PRODUCT_DEFINITION_FORMATION('','',${p})`);
    const pd = w.add(`PRODUCT_DEFINITION('design','',${pdf},${pdCtx})`);
    const pds = w.add(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
    const stats = { solids: 0, faces: 0, edges: 0, vertices: 0, loops: 0, genus: 0 };
    const breps = [];
    list.forEach((part) => part.prisms.forEach((q, k) => breps.push(brep(w, q, solidName(part, q, k), stats))));
    const rep = w.add(`ADVANCED_BREP_SHAPE_REPRESENTATION(${str(title)},(${breps.concat([w.axis([0, 0, 0], [0, 0, 1], [1, 0, 0])]).join(",")}),${ctx})`);
    w.add(`SHAPE_DEFINITION_REPRESENTATION(${pds},${rep})`);
    const head = ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('Cantilever base connection'),'2;1');",
      `FILE_NAME(${str(title + ".step")},${str(now)},(''),(''),'Windpost Select','Windpost Select','');`,
      "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", "ENDSEC;", "DATA;"];
    return { text: head.concat(w.lines, ["ENDSEC;", "END-ISO-10303-21;", ""]).join("\r\n"), stats, entities: w.count() };
  }

  // Volumes and topology of every solid, for the tests: a closed manifold shell
  // satisfies V - E + F - (L - F) = 2 (1 - G), G its number of through holes.
  function check(list) {
    return list.map((part) => ({
      name: part.name,
      solids: part.prisms.map((pr) => {
        const outer = area(pr.outer), holes = pr.holes.reduce((s, h) => s + area(h), 0);
        return { volume: (outer + holes) * pr.depth, outerArea: outer, holeArea: -holes };
      })
    }));
  }

  function forConnection(plate, section, options) {
    const list = parts(plate, section, options);
    const turned = plate.family === "U" && settings(options).turned;
    const title = `${plate.name || plate.code} ${section.name || ""} base connection${turned ? " turned" : ""}`.replace(/\s+/g, " ").trim();
    const r = toStep(list, title);
    return { name: title.replace(/[^A-Za-z0-9.]+/g, "-") + ".step", text: r.text, parts: list, stats: r.stats };
  }

  windpost.baseConnectionStep = Object.freeze({ POST_LENGTH, ANCHOR, parts, toStep, check, forConnection, area, rowsOf });
  if (typeof module !== "undefined" && module.exports) module.exports = windpost.baseConnectionStep;
})(typeof window !== "undefined" ? window : globalThis);
