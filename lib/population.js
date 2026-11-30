// @ts-check
// Where real adults are: x-axis limits for the curve charts, so a sweep stays inside the
// human range. US adults (18+, pregnant at exam excluded), NHANES August 2021–August 2023,
// exam-weighted 1st and 99th percentiles, from analysis/01_prep_nhanes.R and the weighted
// quantile wq() in analysis/02_analyze.R (n = 3,377 women, 2,817 men). Axis limits only:
// nothing here changes a result. Heights to the nearest cm.

/** Height (cm), 1st–99th percentile, by sex. */
export const HEIGHT_RANGE = { female: [145, 177], male: [156, 192] };
/** BMI (kg/m²), 1st–99th percentile, by sex. */
export const BMI_RANGE = { female: [17.5, 54.2], male: [17.9, 48.9] };
export const POPULATION_SOURCE = "1st–99th percentiles of US adults, NHANES 2021–2023";
