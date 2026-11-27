# Windpost Select — Automatic Selector

Chooses a windpost section and its wall ties for a given cavity build, height,
support condition and load. One self-contained HTML file, no server, no
internet connection.

Base plate design, production drawings, DXF export and the 3D cavity-wall
assembly are finished but **not released** — they are parked under
[`parked/`](parked/README.md) and form no part of the shipped file.

## Open it

Double-click `OPEN-WINDPOST-SELECTOR.cmd`, or open
`Windpost-Selector-Full.html` in Chrome or Edge. That one file holds every
style, section table and calculation script.

To work on the engines instead, open `index.html`, which loads them as
separate files. Rebuild the single file with:

```bash
node build-standalone.js
```

## Workflow

1. Choose a U, L, DU (double-U) or I (flat plate, inner leaf) windpost. DU and
   I posts are simply supported only.
2. Choose simply supported or cantilever.
3. Choose a total ULS UDL, or a top point load for a cantilever.
4. Enter any exact windpost height.
5. Choose how the section is picked:
   - **Automatic** — enter the required load and let it select;
   - **Manual** — choose a catalogue section and see its capacity;
   - **Custom section** — enter `a`, `b`, `t` and `r` and it works out the area,
     `Ixx`, `Zxx` and `ȳ` itself, by the same geometry used to build the
     catalogue, so a custom U/L/DU/I matches the catalogue figures exactly.
     An I post is a flat plate, so it takes `a` and `t` only.
6. Enter the inner-leaf thickness, cavity width and outer-leaf thickness.
7. Run the selection. The result gives the section, the final governing ULS
   capacity, the governing criterion, the tie schedule with the inner and
   outer tie for every level, and the post weight.

Any design figure can be changed before running: open **Design constants** at
the foot of the form. Constants and the whole tie list are editable — add,
remove or re-measure a tie, or change a tie capacity. Edits are listed in the
printed calculation so a record never passes an edited value off as a
catalogue one. **Reset** puts the catalogue values back.

## How the capacity is decided

Flexural capacity, deflection capacity and tie capacity are each worked out;
the lowest governs. **The governing value is then rounded down to 2 decimal
places, and that is the final figure** — it is never rounded up.

A level's tie capacity is the cell of the owner's tie table
(`windpost-database.xlsx`, sheet `Tie_Capacity` → `js/data/tie-capacities.js`)
for the selected outer tie, in the column of the post and case:

| Outer tie | U SS | U Cant | U Point | L SS | L Cant | L Point | DU SS |
|---|---|---|---|---|---|---|---|
| EDC25-U Tie-WP, EDC25-100-WP … 225-WP | 1.713 | 1.713 | 100 | 2.42667 | 2.427 | 100 | 3.427 |
| EDC25-250-WP … 375-WP | 1.713 | 1.713 | 100 | 1.713 | 1.713 | 100 | 3.427 |

| Post | Ties per level (supply) | Level capacity |
|---|---|---|
| U, L | 1 inner + 1 outer | the table cell |
| DU | 2 inner + 2 outer | the table cell (3.427 counts both ties per face) |
| I | inner (shear) tie only | the shear tie, `2.25 kN` |

A top point load is not carried by the ties, hence 100 (never governs).

## Design defaults

| | |
|---|---|
| Allowable stress | `127.27 N/mm²` |
| Initial elastic modulus | `200 kN/mm²` |
| Secant-model proof strength | `210 N/mm²` |
| Ramberg–Osgood exponent | `7` |
| Tie capacity per level | the tie table (above) |
| I-post level (shear tie) | `2.25 kN` |
| First tie spacing | `225 mm` |
| Standard tie spacing | `225 mm c/c` |
| Parapet free-top tie clearance | `50 mm` |
| 10 mm deflection cap | not applied |

Every one of these is editable in the Design constants panel.

## Tie rules

- U/DU inner-leaf tie: the `EDC25-U Tie-WP`, `84 mm` actual with `65.23 mm`
  embedment into the inner leaf; the post is held `6 mm` clear of the inner
  leaf.
- L/I inner-leaf tie: the shear tie.
- Outer-leaf tie: the **`EDC25-U Tie-WP` is checked first** — it is an EDC25
  product like the rest and, being the shortest, it is the one that reaches in
  a tight cavity. The `EDC25-100-WP` to `EDC25-375-WP` sizes follow, shortest that
  reaches. It is one product with one name, so the tie table lists it once,
  under **Either leaf**.

  In the tie table the EDC25-U Tie-WP carries the same figures as EDC25-100 …
  225, so taking it costs no capacity.
- Minimum outer-leaf embedment: `50 mm`. Minimum clear gap to the outer leaf:
  `15 mm`.

  The U tie projects `84 − 18.77 = 65.23 mm` from the post face, and reaching
  the outer leaf needs `gap + 50`, so it is taken where the gap is `15.23 mm`
  or less — the tightest band the 15 mm minimum allows. Beyond that it cannot
  reach and an EDC size is used.
- Tie geometry from the EDC drawings: actual length = nominal + `8 mm`
  (`EDC25-125-WP` is 133 mm overall). The windpost slot consumes the `7.6 mm`
  notch plus the `11.17 mm` tail beyond it (`18.77 mm`), so the length
  available from the post face is `nominal + 8 − 18.77 = nominal − 10.77`.
- L and I posts are embedded `90 mm` into the inner leaf.

## Tie quantities

- Simply supported, with a top connection: `floor((L − 225) / 225)`.
- Cantilever or parapet, no top connection: `floor((L − 50) / 225)`.
- Always a whole number, never below zero.

## Source layout

```text
index.html                           the application (loads the engines below)
css/app.css                          presentation
js/data/                             U, L, DU and I catalogues, ties, fixings
js/engines/                          design engines and the selectors
js/engines/custom-section-properties-engine.js   custom U/L/DU/I properties
js/engines/design-data-engine.js     the editable constants and tie list
js/engines/fold-width-engine.js      blank width, for the post weight
js/engines/connection-selection-engine.js        weights and tie counts
js/services/design-report-service.js the printable calculation
js/ui/app.js                         the guided interface
js/ui/design-data-editor.js          the Design constants panel
tests/                               the regression suites
tools/                               database build from the Excel workbook
parked/                              switched-off features (see its README)
```

## Updating the section data

The catalogues are generated from `windpost-database.xlsx`. Edit the workbook,
then double-click `UPDATE-FROM-EXCEL.cmd`: it rebuilds the data files, runs
every suite in `tests\`, and rebuilds the single-file edition only if they all
pass.

## Tests

```bash
node tests/run-tests.js
```

`tests/` holds the suites for what ships; `parked/tests/` holds the suites for
the parked features and still runs. Every suite passes.
