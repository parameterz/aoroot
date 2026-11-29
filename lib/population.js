// @ts-check
// Where real adults are: x-axis limits for the curve charts, so a sweep stays inside the
// human range. US adults (18+), NHANES 2021–2023, survey-weighted 1st and 99th percentiles.
//
// TODO(Dan): placeholder values until the NHANES script output is in. Replace with the
// svyquantile results (height cm and BMI by sex), and cite the script version here.

/** Height (cm), 1st–99th percentile, by sex. */
export const HEIGHT_RANGE = { female: [145, 177], male: [157, 192] };
/** BMI (kg/m²), 1st–99th percentile, by sex. */
export const BMI_RANGE = { female: [17, 56], male: [18, 52] };
export const POPULATION_SOURCE = "NHANES 2021–2023 adults, 1st–99th percentiles (placeholder values)";
