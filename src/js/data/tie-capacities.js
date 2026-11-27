// GENERATED FILE — DO NOT EDIT BY HAND.
// Rebuilt from windpost-database.xlsx by tools/build-database.js.
// To change the tie capacities, edit the workbook and run UPDATE-FROM-EXCEL.cmd.
// Capacity of one tie LEVEL (kN) for each outer tie by post family and case:
// SS = simply supported, Cant = cantilever UDL, Point = cantilever top point
// load (a high value means the ties do not govern); null = not applicable.
(function initialiseTieCapacities(global) {
  "use strict";

  const windpost = global.Windpost = global.Windpost || {};

  windpost.tieCapacities = Object.freeze({
    cases: Object.freeze(["U_SS","U_Cant","U_Point","L_SS","L_Cant","L_Point","DU_SS","DU_Cant","DU_Point"]),
    rows: Object.freeze({
    "EDC25-U Tie-WP": Object.freeze({ nominal_mm: 74, actual_mm: 84, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-100-WP": Object.freeze({ nominal_mm: 100, actual_mm: 108, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-125-WP": Object.freeze({ nominal_mm: 125, actual_mm: 133, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-150-WP": Object.freeze({ nominal_mm: 150, actual_mm: 158, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-175-WP": Object.freeze({ nominal_mm: 175, actual_mm: 183, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-200-WP": Object.freeze({ nominal_mm: 200, actual_mm: 208, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-225-WP": Object.freeze({ nominal_mm: 225, actual_mm: 233, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 2.42667, L_Cant: 2.427, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-250-WP": Object.freeze({ nominal_mm: 250, actual_mm: 258, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 1.713, L_Cant: 1.713, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-275-WP": Object.freeze({ nominal_mm: 275, actual_mm: 283, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 1.713, L_Cant: 1.713, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-300-WP": Object.freeze({ nominal_mm: 300, actual_mm: 308, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 1.713, L_Cant: 1.713, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-325-WP": Object.freeze({ nominal_mm: 325, actual_mm: 333, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 1.713, L_Cant: 1.713, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-350-WP": Object.freeze({ nominal_mm: 350, actual_mm: 358, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 1.713, L_Cant: 1.713, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null }),
    "EDC25-375-WP": Object.freeze({ nominal_mm: 375, actual_mm: 383, U_SS: 1.713, U_Cant: 1.713, U_Point: 100, L_SS: 1.713, L_Cant: 1.713, L_Point: 100, DU_SS: 3.427, DU_Cant: null, DU_Point: null })
    })
  });
})(typeof window !== "undefined" ? window : globalThis);
