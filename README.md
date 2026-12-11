# WP Specifier

Windpost selection and tie schedule for cavity-wall masonry support, by
[CED Engineers](https://www.cedengineers.com).

Live:
- **https://ced-windpost-specifier.vercel.app** — embedded on the CED Google Site
- https://captain-802.github.io/wp-specifier/ — same build on GitHub Pages

---

## Use it on another computer: one file, nothing to install

**[`index.html`](index.html)** is the whole application in a single file —
345 KB, no server, no build step, no internet. Open it and it works.

**To copy it:**

1. Open the raw file:
   **https://raw.githubusercontent.com/Captain-802/wp-specifier/main/index.html**
2. `Ctrl+A`, `Ctrl+C`
3. On the other machine: paste into Notepad, save as `Windpost.html`
   (in Notepad set *Save as type* to **All Files**, or it becomes `.html.txt`)
4. Double-click it

Or skip the copying: on that raw page use `Ctrl+S` to save it straight to disk,
or download the repository as a ZIP from the green **Code** button and take
`index.html` out of it.

It runs entirely in the browser, so it works offline, on a locked-down machine,
from a USB stick or a network drive. Nothing is uploaded anywhere.

---

## What it does

Pick a windpost and its ties:

- **Post families** — U, L, DU (two channels welded web to web) and I (flat
  plate in the inner leaf). DU and I are simply supported only.
- **Three ways to design** — enter the required ULS load and let it choose the
  lightest section that fits the wall and carries it (by post weight; equal
  weights keep the catalogue order); calculate a catalogue section you choose; or
  enter a **custom section** by its geometry (a, b, t and the inner fold
  radius) and have the properties worked out.
- **Exact heights** — any project height, no table rounding.
- **Wall build-up** — inner leaf, cavity and outer leaf verify the post fits
  and select the outer-leaf tie.
- **Ties** — inner-leaf tie by family (`EDC25-U Tie-WP` for U/DU, shear tie for
  L/I) and, for the outer leaf, the `EDC25-U Tie-WP` first — it is the shortest
  EDC25 product, so it is the one that reaches in a tight cavity — then the
  EDC sizes, shortest that reaches without burying itself past the back of the
  leaf. It is one product serving either leaf, so the tie table lists it once,
  under **Either leaf**.
- **Output** — section, final ULS capacity, governing check, utilisation, the
  next suitable sections, the tie schedule, post weights and a printable
  calculation record.
- **Cantilever base connection type** — for a cantilever U or L post, the
  base connection type to use (U-A … U-G, L-A … L-F, or special design past
  the last one) and its moment capacity, chosen as the first type whose
  capacity covers M = W·H/2 (UDL) or W·H (top point load), W the final ULS
  capacity. For a U or L post the page also shows the **connection view**
  (elevation and plan of that type for the selected post, laid out as the
  office's U-F / U-G / L details) and downloads it as a **DXF** on the
  office CAD layers with true dimensions; the drawing prints in the
  calculation record. **Download STEP (3D)** gives the same connection as a
  3D model (an assembly of solids: the post as a 500 mm stub, the base plate with
  its holes, the stiffener(s), an M12 stud, washer and hex nut in every hole,
  and the concrete) that opens in any CAD program.

Detailing, base-plate design, bolts and connection details are not in this
release, and none of that code is in the file: it is parked in the working
repository until those details are settled.

## Editable design data

Step 6 opens the workbook's editable figures in the page:

- **Design constants** — allowable stress, E, secant fy and exponent, tie
  spacings, the 10 mm deflection cap, and the wall geometry: clear gap to the
  inner leaf, L-post embedment, minimum gap to the outer leaf (**15 mm**),
  minimum outer embedment, the tie slot lengths and the `EDC25-U Tie-WP`'s length
  and embedment. The U tie's length is this one figure: edit it here or in the
  tie table, it is the same value.
- **Ties** — the tie table: for every outer tie, the capacity of one tie
  level by post and case (U / L / DU × simply supported / cantilever UDL /
  cantilever top point load). The outer tie sizes themselves can be added,
  removed or re-measured; actual length drives selection.

The outer tie the wall selects picks the row of the tie table, the post and
case pick the column, and that cell is the capacity of one tie level:

| Outer tie | U SS / Cant | L SS | L Cant | DU SS | any Point |
|---|---|---|---|---|---|
| EDC25-U Tie-WP, EDC25-100-WP … 225-WP | 1.713 | 2.42667 | 2.427 | 3.427 | 100 |
| EDC25-250-WP … 375-WP | 1.713 | 1.713 | 1.713 | 3.427 | 100 |

A shorter tie carries more on an L post. A DU's two ties on each face are
inside its 3.427. A top point load is not carried by the ties, so its column
holds a high figure that never governs. An I post has no outer tie and takes
the shear tie's 2.25. The table lives in `src/windpost-database.xlsx`
(sheet `Tie_Capacity`). The `EDC25-U Tie-WP` is checked first for the outer
leaf and is taken wherever the clear gap is 15.23 mm or less; past that it
cannot reach and an EDC size is used. Edits are highlighted, kept in the
browser, saved inside the project JSON and printed on the calculation record;
*Reset* returns to the catalogue.

## Repository

| Path | What it is |
|---|---|
| `index.html` | The application — one self-contained file. This is what the site serves and what you copy. |
| `src/` | Modular source: engines, section data, tests |
| `dist/` | The same build under its original name |
| `site-build/` | Build and deploy for Vercel and GitHub Pages |

## Working on it

    cd src
    node tests/run-tests.js      # 484 checks
    node build-standalone.js     # rebuild index.html

`src/js/engines/` holds one engine per file, each an IIFE registering on
`window.Windpost`. Edit `src/`, run the tests, rebuild, then copy
`src/Windpost-Selector-Full.html` to `index.html`.

The switched-off work — base plates, production drawings, DXF export and the
3D cavity-wall assembly — sits under `src/parked/`. Nothing loads it and
nothing builds it into `index.html`; `src/parked/README.md` says how to switch
a feature back on.

Publish to both hosts with one command:

    pwsh site-build/deploy.ps1

It builds the obfuscated page, deploys it to Vercel and commits it to the
`gh-pages` branch, so the two hosts cannot drift. `-NoVercel` / `-NoPages`
publish to one only.

## Notes

The final design value is rounded **down** to 2 dp, so a displayed figure is
never more capacity than the post has.

Design output is subject to the engineer's own checking. Published section and
tie data belongs to the respective manufacturers.
