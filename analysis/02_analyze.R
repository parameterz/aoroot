# 02_analyze.R
# "Same aorta, different verdict": how much do published adult references disagree
# about the upper limit of normal for the same body?
#
# Run from the repo root, after:
#   Rscript analysis/01_prep_nhanes.R
#   node analysis/score_population.mjs analysis/data/nhanes_adults.csv analysis/data/limits.csv
# then:
#   Rscript analysis/02_analyze.R
#
# Outputs go to analysis/output/ (CSV tables + PNG figures), headline numbers to the console.
#
# Key idea: limits.csv holds each model's ULN for each person. For any diameter d,
# a model calls it dilated iff d > ULN. So everything below is built from ULNs;
# no diameters are invented except in the fixed-diameter section (a grid).
#
# Disagreement counts MODELS, not references (some references disagree with themselves).
# Size-adjusted = any body-size term; unadjusted = sex-only (± age group) ranges.
#
# Estimates use NHANES exam weights (wt_mec) so they describe US adults. Point estimates
# only; for CIs use the survey package with psu/strata (svydesign(ids=~psu, strata=~strata,
# weights=~wt_mec, nest=TRUE)).
#
# Packages: dplyr, tidyr, readr, ggplot2, survey (section 11)

# Work from the repo root even if R was started inside analysis/ (RStudio, VS Code R extension).
if (!file.exists("registry/index.js") && file.exists("../registry/index.js")) setwd("..")
if (!file.exists("registry/index.js")) stop("Run this from the aoroot repo root (the folder with registry/ and analysis/). Current: ", getwd())

suppressPackageStartupMessages({
  library(dplyr); library(tidyr); library(readr); library(ggplot2)
})

dir.create("analysis/output", showWarnings = FALSE, recursive = TRUE)
out <- function(x, name) write_csv(x, file.path("analysis/output", name))
png_save <- function(p, name, w = 9, h = 6) ggsave(file.path("analysis/output", name), p, width = w, height = h, dpi = 200, bg = "white")

# Weighted quantile (type-7-like interpolation on the weighted CDF).
wq <- function(x, w, p) {
  ok <- !is.na(x) & !is.na(w); x <- x[ok]; w <- w[ok]
  if (!length(x)) return(NA_real_)
  if (length(x) == 1) return(x)
  o <- order(x); x <- x[o]; w <- w[o]
  cw <- (cumsum(w) - 0.5 * w) / sum(w)
  approx(cw, x, xout = p, rule = 2, ties = "ordered")$y
}
wpct <- function(flag, w) 100 * sum(w[flag], na.rm = TRUE) / sum(w[!is.na(flag)], na.rm = TRUE)

SITE_NAMES <- c(annulus = "Annulus", sov = "Sinuses of Valsalva", stj = "Sinotubular junction", aao = "Ascending aorta")

# ── Load ────────────────────────────────────────────────────────────────────
people <- read_csv("analysis/data/nhanes_adults.csv", show_col_types = FALSE) |>
  mutate(bmi_class = factor(bmi_class, levels = c("<18.5", "18.5-24.9", "25-29.9", "30-34.9", "35-39.9", ">=40")),
         age_group = factor(age_group))

limits_all <- read_csv("analysis/data/limits.csv", show_col_types = FALSE,
                       col_types = cols(id = col_double(), sd_variant = col_character(),
                                        extrapolated = col_character(), missing = col_character(),
                                        .default = col_guess())) |>
  mutate(extrapolated = coalesce(extrapolated, ""),
         sd_variant   = coalesce(sd_variant, ""),
         # One "family" per model across age-band variants (Patel >65 / ≤65, Mirea decades):
         family_id = sub("-(under|over)\\d+$|-\\d+to\\d+$", "", model_id),
         family    = paste0(ref, ": ", scaling, if_else(grepl("nomogram", model), " nomogram", "")),
         kind      = if_else(unadjusted, "unadjusted", "size-adjusted"),
         site      = factor(site, levels = names(SITE_NAMES)))

# Main analysis: the site's defaults, models with a normal range, no missing input.
L <- limits_all |>
  filter(is_default, is.na(missing) | missing == "", !is.na(uln_mm)) |>
  inner_join(people, by = "id")

cat(sprintf("People: %d   Rows (default models with a range): %d\n", n_distinct(L$id), nrow(L)))
cat("Models per site (default, with a range):\n")
print(L |> distinct(site, kind, family) |> count(site, kind))

# ── 1. Population ───────────────────────────────────────────────────────────
pop <- people |>
  group_by(sex) |>
  summarise(n = n(),
            age_median = wq(age, wt_mec, .5),
            height_median = wq(height_cm, wt_mec, .5),
            weight_median = wq(weight_kg, wt_mec, .5),
            bmi_median = wq(bmi, wt_mec, .5),
            pct_obese = wpct(bmi >= 30, wt_mec),
            pct_bmi40 = wpct(bmi >= 40, wt_mec), .groups = "drop")
out(pop, "01_population.csv")

# ── 2. The gray zone: spread of size-adjusted ULNs for the same person ──────
# For diameters between the lowest and highest ULN, the models give conflicting verdicts.
gz <- L |>
  filter(kind == "size-adjusted") |>
  group_by(id, site, sex, bmi_class, age_group, wt_mec, height_cm, bmi) |>
  summarise(n_models = n(),
            uln_min = min(uln_mm), uln_max = max(uln_mm),
            fam_min = family[which.min(uln_mm)], fam_max = family[which.max(uln_mm)],
            .groups = "drop") |>
  filter(n_models >= 2) |>
  mutate(width = uln_max - uln_min)

gz_overall <- gz |>
  group_by(site, sex) |>
  summarise(n = n(), models_median = median(n_models),
            width_median = wq(width, wt_mec, .5), width_q25 = wq(width, wt_mec, .25), width_q75 = wq(width, wt_mec, .75),
            uln_min_median = wq(uln_min, wt_mec, .5), uln_max_median = wq(uln_max, wt_mec, .5), .groups = "drop")
out(gz_overall, "02_grayzone_by_site_sex.csv")

gz_bmi <- gz |>
  group_by(site, sex, bmi_class) |>
  summarise(n = n(), width_median = wq(width, wt_mec, .5),
            width_q25 = wq(width, wt_mec, .25), width_q75 = wq(width, wt_mec, .75), .groups = "drop")
out(gz_bmi, "02_grayzone_by_bmi.csv")

gz_age <- gz |>
  group_by(site, sex, age_group) |>
  summarise(n = n(), width_median = wq(width, wt_mec, .5), .groups = "drop")
out(gz_age, "02_grayzone_by_age.csv")

# Which models set the extremes (weighted share of people)?
extremes <- bind_rows(
  gz |> group_by(site, sex, family = fam_min) |> summarise(w = sum(wt_mec), .groups = "drop") |> mutate(end = "lowest ULN"),
  gz |> group_by(site, sex, family = fam_max) |> summarise(w = sum(wt_mec), .groups = "drop") |> mutate(end = "highest ULN")
) |>
  group_by(site, sex, end) |> mutate(pct_people = 100 * w / sum(w)) |> ungroup() |>
  select(-w) |> arrange(site, sex, end, desc(pct_people))
out(extremes, "02_who_sets_the_extremes.csv")

p_gz <- ggplot(gz_bmi, aes(bmi_class, width_median, colour = sex, group = sex)) +
  geom_pointrange(aes(ymin = width_q25, ymax = width_q75), position = position_dodge(.4)) +
  geom_line(position = position_dodge(.4)) +
  facet_wrap(~site, labeller = as_labeller(SITE_NAMES)) +
  labs(x = "BMI (kg/m2)", y = "Spread of upper limits across size-adjusted models (mm)\nmedian and IQR",
       title = "Same body, different upper limit of normal",
       subtitle = "Width of the diameter range where published references disagree; NHANES 2021-2023 adults, weighted") +
  theme_minimal(base_size = 12) + theme(axis.text.x = element_text(angle = 30, hjust = 1))
png_save(p_gz, "fig1_grayzone_by_bmi.png")

# ── 3. ULN against body size, per model ─────────────────────────────────────
# Shows which models run away with body size (BSA ratios in obesity) and which flatten.
# Weighted median ULN in narrow bins (no smoothing: unadjusted rows are flat or step by age band).
binned <- function(df, var, width) {
  df |>
    filter(site %in% c("sov", "aao")) |>
    mutate(bin = width * floor(.data[[var]] / width) + width / 2) |>
    group_by(site, sex, family, kind, bin) |>
    summarise(n = n(), uln = wq(uln_mm, wt_mec, .5), .groups = "drop") |>
    filter(n >= 20)
}
uln_plot <- function(df, xlab, title) {
  ggplot(df, aes(bin, uln, colour = family, linetype = kind)) +
    geom_line(linewidth = .7) +
    facet_grid(sex ~ site, labeller = labeller(site = SITE_NAMES)) +
    labs(x = xlab, y = "Upper limit of normal (mm), weighted median", colour = NULL, linetype = NULL, title = title) +
    theme_minimal(base_size = 11) + theme(legend.position = "bottom", legend.text = element_text(size = 7)) +
    guides(colour = guide_legend(ncol = 3))
}
by_bmi <- binned(L, "bmi", 2);       out(by_bmi, "03_uln_by_bmi_bins.csv")
by_ht  <- binned(L, "height_cm", 3); out(by_ht, "03_uln_by_height_bins.csv")
png_save(uln_plot(by_bmi, "BMI (kg/m2)", "Upper limit of normal vs BMI, by reference model"), "fig2_uln_vs_bmi.png", w = 11, h = 8)
png_save(uln_plot(by_ht, "Height (cm)", "Upper limit of normal vs height, by reference model"), "fig3_uln_vs_height.png", w = 11, h = 8)

# ── 4. Unadjusted (sex-only) limits vs the size-adjusted range ──────────────
# Unadjusted ULN below every adjusted ULN → diameters it calls dilated that all adjusted models call normal (overcall zone).
# Unadjusted ULN above every adjusted ULN → dilations it misses (missed zone).
ua <- L |>
  filter(kind == "unadjusted") |>
  select(id, site, family, uln_unadj = uln_mm) |>
  inner_join(gz, by = c("id", "site")) |>
  mutate(position = case_when(uln_unadj < uln_min ~ "below all adjusted (overcalls)",
                              uln_unadj > uln_max ~ "above all adjusted (misses)",
                              TRUE ~ "within adjusted range"),
         zone_mm = case_when(uln_unadj < uln_min ~ uln_min - uln_unadj,
                             uln_unadj > uln_max ~ uln_unadj - uln_max, TRUE ~ 0))

ua_tab <- ua |>
  group_by(site, family, sex, bmi_class) |>
  summarise(n = n(),
            pct_overcall = wpct(position == "below all adjusted (overcalls)", wt_mec),
            pct_miss     = wpct(position == "above all adjusted (misses)", wt_mec),
            zone_median_mm = wq(zone_mm[zone_mm > 0], wt_mec[zone_mm > 0], .5), .groups = "drop")
out(ua_tab, "04_unadjusted_vs_adjusted.csv")

p_ua <- ua_tab |>
  pivot_longer(c(pct_overcall, pct_miss), names_to = "what", values_to = "pct") |>
  mutate(what = recode(what, pct_overcall = "overcalls vs every adjusted model", pct_miss = "misses vs every adjusted model")) |>
  ggplot(aes(bmi_class, pct, colour = family, group = family)) +
  geom_line() + geom_point() +
  facet_grid(what ~ site + sex, labeller = labeller(site = SITE_NAMES)) +
  labs(x = "BMI (kg/m2)", y = "% of adults", colour = "Unadjusted range",
       title = "When sex-only limits fall outside the whole size-adjusted range") +
  theme_minimal(base_size = 10) + theme(axis.text.x = element_text(angle = 45, hjust = 1), legend.position = "bottom")
png_save(p_ua, "fig4_unadjusted.png", w = 12, h = 7)

# ── 5. Fixed diameters: who calls it dilated? ───────────────────────────────
grid <- tibble(d = seq(28, 50, by = 1))
fixed <- L |>
  filter(site %in% c("sov", "aao")) |>
  select(id, site, family, kind, uln_mm, sex, bmi_class, wt_mec) |>
  cross_join(grid) |>
  mutate(above = d > uln_mm)

flag_rates <- fixed |>
  group_by(site, sex, family, kind, d) |>
  summarise(pct_flagged = wpct(above, wt_mec), .groups = "drop")
out(flag_rates, "05_pct_flagged_by_model.csv")

# Per person at each diameter: do the size-adjusted models split?
split_rates <- fixed |>
  filter(kind == "size-adjusted") |>
  group_by(id, site, sex, bmi_class, wt_mec, d) |>
  summarise(k = sum(above), n = n(), .groups = "drop") |>
  filter(n >= 2) |>
  mutate(split = k > 0 & k < n, unanimous_dilated = k == n, any_dilated = k > 0)

split_tab <- split_rates |>
  group_by(site, sex, d) |>
  summarise(pct_split = wpct(split, wt_mec), pct_any = wpct(any_dilated, wt_mec),
            pct_all = wpct(unanimous_dilated, wt_mec), .groups = "drop")
out(split_tab, "05_pct_split_by_diameter.csv")
out(split_rates |> group_by(site, sex, bmi_class, d) |>
      summarise(pct_split = wpct(split, wt_mec), .groups = "drop"), "05_pct_split_by_diameter_bmi.csv")

p_flag <- ggplot(flag_rates, aes(d, pct_flagged, colour = family, linetype = kind)) +
  geom_line() +
  facet_grid(sex ~ site, labeller = labeller(site = SITE_NAMES)) +
  labs(x = "Measured diameter (mm)", y = "% of US adults in whom this diameter is above the ULN",
       colour = NULL, linetype = NULL, title = "The same diameter, called dilated in very different shares of adults") +
  theme_minimal(base_size = 11) + theme(legend.position = "bottom", legend.text = element_text(size = 7)) +
  guides(colour = guide_legend(ncol = 3))
png_save(p_flag, "fig5_pct_flagged.png", w = 11, h = 8)

p_split <- split_tab |>
  pivot_longer(c(pct_any, pct_all, pct_split), names_to = "what", values_to = "pct") |>
  mutate(what = recode(what, pct_any = "≥1 model: dilated", pct_all = "all models: dilated", pct_split = "models split")) |>
  ggplot(aes(d, pct, colour = what)) + geom_line(linewidth = .9) +
  facet_grid(sex ~ site, labeller = labeller(site = SITE_NAMES)) +
  labs(x = "Measured diameter (mm)", y = "% of US adults", colour = NULL,
       title = "Size-adjusted models only: agreement and disagreement by diameter") +
  theme_minimal(base_size = 12) + theme(legend.position = "bottom")
png_save(p_split, "fig6_split.png")

# ── 6. Sensitivity analyses ─────────────────────────────────────────────────
sens <- function(df, label) {
  df |> filter(kind == "size-adjusted") |>
    group_by(id, site, sex, wt_mec) |>
    summarise(n = n(), width = max(uln_mm) - min(uln_mm), .groups = "drop") |>
    filter(n >= 2) |>
    group_by(site, sex) |>
    summarise(width_median = wq(width, wt_mec, .5), .groups = "drop") |>
    mutate(analysis = label)
}
base_rows <- L
no_extrap <- L |> filter(extrapolated == "")
no_caution <- L |> filter(status != "caution")
corrected <- limits_all |>
  filter(is.na(missing) | missing == "", !is.na(uln_mm)) |>
  group_by(id, site, ref_id, model_id) |>
  # prefer the consistency-corrected SD where offered, else the default
  arrange(is_default, .by_group = TRUE) |> slice(1) |> ungroup() |>
  inner_join(people, by = "id")

sens_tab <- bind_rows(sens(base_rows, "main (site defaults)"),
                      sens(no_extrap, "excluding extrapolated rows"),
                      sens(no_caution, "excluding caution models"),
                      sens(corrected, "Devereux consistency-corrected SD")) |>
  pivot_wider(names_from = analysis, values_from = width_median)
out(sens_tab, "06_sensitivity_grayzone.csv")

# How often are rows extrapolated (outside the study's own range)? By BMI class.
extrap_tab <- L |>
  mutate(extrap = extrapolated != "") |>
  group_by(site, bmi_class) |>
  summarise(pct_rows_extrapolated = wpct(extrap, wt_mec), .groups = "drop")
out(extrap_tab, "06_extrapolation_by_bmi.csv")

# ── 7. Current practice vs the newer references ─────────────────────────────
# "Practice" = the ASE/EACVI 2015 values many labs still use (Lang 2015: absolute,
# and BSA-indexed after Roman 1989). "Modern" = every other size-adjusted model.
# Per person: shift = practice ULN − median modern ULN.
#   shift < 0 → practice calls dilated what most modern models call normal (overcall zone)
#   shift > 0 → practice calls normal what most modern models call dilated (missed zone)
# Verdicts differ for any diameter between the two limits, so |shift| is that zone's width in mm.
practice <- L |>
  filter(ref_id == "lang2015") |>
  transmute(id, site, practice = if_else(unadjusted, "ASE 2015 absolute", "ASE 2015 BSA-indexed (Roman)"), uln_practice = uln_mm)

modern <- L |>
  filter(kind == "size-adjusted", ref_id != "lang2015") |>
  group_by(id, site, sex, bmi_class, age_group, height_cm, bmi, wt_mec) |>
  summarise(n_modern = n(), uln_modern_median = median(uln_mm), .groups = "drop") |>
  filter(n_modern >= 3)

pv <- inner_join(practice, modern, by = c("id", "site")) |>
  mutate(shift = uln_practice - uln_modern_median,
         height_band = cut(height_cm, c(-Inf, 155, 165, 175, 185, Inf), right = FALSE,
                           labels = c("<155", "155-164", "165-174", "175-184", ">=185")))

pv_tab <- function(by) {
  pv |>
    group_by(site, practice, sex, .data[[by]]) |>
    summarise(n = n(),
              shift_median = wq(shift, wt_mec, .5), shift_q25 = wq(shift, wt_mec, .25), shift_q75 = wq(shift, wt_mec, .75),
              pct_overcall_1mm = wpct(shift <= -1, wt_mec), pct_miss_1mm = wpct(shift >= 1, wt_mec),
              pct_overcall_3mm = wpct(shift <= -3, wt_mec), pct_miss_3mm = wpct(shift >= 3, wt_mec), .groups = "drop")
}
out(pv_tab("bmi_class"),   "07_practice_vs_modern_by_bmi.csv")
out(pv_tab("height_band"), "07_practice_vs_modern_by_height.csv")
out(pv_tab("age_group"),   "07_practice_vs_modern_by_age.csv")

pv_plot <- function(df, xvar, xlab, title) {
  ggplot(df, aes(.data[[xvar]], shift_median, colour = sex, group = sex)) +
    geom_hline(yintercept = 0, colour = "grey50") +
    geom_pointrange(aes(ymin = shift_q25, ymax = shift_q75), position = position_dodge(.4)) +
    geom_line(position = position_dodge(.4)) +
    facet_grid(practice ~ site, labeller = labeller(site = SITE_NAMES)) +
    labs(x = xlab, y = "ASE 2015 ULN minus median modern ULN (mm)\n< 0 overcalls, > 0 misses", title = title,
         subtitle = "NHANES 2021-2023 adults, weighted; median and IQR") +
    theme_minimal(base_size = 11) + theme(axis.text.x = element_text(angle = 30, hjust = 1))
}
png_save(pv_plot(pv_tab("bmi_class"), "bmi_class", "BMI (kg/m2)", "Where current practice parts ways with newer references"),
         "fig7_practice_vs_modern_bmi.png", w = 12, h = 7)
png_save(pv_plot(pv_tab("height_band"), "height_band", "Height (cm)", "Current practice vs newer references, by height"),
         "fig8_practice_vs_modern_height.png", w = 12, h = 7)

pv_overall <- pv |>
  group_by(site, practice, sex) |>
  summarise(pct_overcall_1mm = wpct(shift <= -1, wt_mec), pct_miss_1mm = wpct(shift >= 1, wt_mec),
            pct_overcall_3mm = wpct(shift <= -3, wt_mec), pct_miss_3mm = wpct(shift >= 3, wt_mec), .groups = "drop")
out(pv_overall, "07_practice_vs_modern_overall.csv")

# ── 8. Ratio indexing vs equations ──────────────────────────────────────────
# Size-adjusted models split into two classes:
#   ratio    = diameter ÷ BSA (or height) compared with a fixed indexed range
#   equation = regression / allometric / nomogram models (non-ratio)
# 8a. Gray zone within each class: do the equation models converge where the ratios fan out?
# 8b. Section 7 repeated against the median of EQUATION models only (no ratio models in the yardstick).
L <- L |> mutate(model_class = case_when(unadjusted ~ "unadjusted", ratio_index ~ "ratio", TRUE ~ "equation"))
cat("\nSize-adjusted models by class (default, with a range):\n")
print(L |> filter(model_class != "unadjusted") |> distinct(site, model_class, family) |> count(site, model_class))

gz_class <- L |>
  filter(model_class != "unadjusted") |>
  group_by(id, site, model_class, sex, bmi_class, wt_mec) |>
  summarise(n_models = n(), width = max(uln_mm) - min(uln_mm), .groups = "drop") |>
  filter(n_models >= 2)

gz_class_bmi <- gz_class |>
  group_by(site, model_class, sex, bmi_class) |>
  summarise(n = n(), models_median = median(n_models),
            width_median = wq(width, wt_mec, .5), width_q25 = wq(width, wt_mec, .25), width_q75 = wq(width, wt_mec, .75), .groups = "drop")
out(gz_class_bmi, "08_grayzone_by_class_bmi.csv")

p_gzc <- ggplot(gz_class_bmi, aes(bmi_class, width_median, colour = sex, linetype = model_class,
                                  group = interaction(sex, model_class))) +
  geom_pointrange(aes(ymin = width_q25, ymax = width_q75), position = position_dodge(.5), show.legend = FALSE) +
  geom_line(position = position_dodge(.5), linewidth = .8, key_glyph = "path") +
  facet_wrap(~site, labeller = as_labeller(SITE_NAMES)) +
  labs(x = "BMI (kg/m2)", y = "Spread of upper limits within class (mm)\nmedian and IQR", linetype = "Model class",
       title = "Do the models disagree because of ratio indexing?",
       subtitle = "Spread among ratio models vs among equation models; NHANES 2021-2023 adults, weighted") +
  theme_minimal(base_size = 12) + theme(axis.text.x = element_text(angle = 30, hjust = 1))
p_gzc <- p_gzc + theme(legend.key.width = unit(1.6, "cm")) +
  scale_linetype_manual(values = c(equation = "solid", ratio = "22"),
                        labels = c(equation = "equation models (solid)", ratio = "ratio models (dashed)"))
png_save(p_gzc, "fig9_grayzone_ratio_vs_equation.png")

modern_eq <- L |>
  filter(model_class == "equation", ref_id != "lang2015") |>
  group_by(id, site, sex, bmi_class, age_group, height_cm, bmi, wt_mec) |>
  summarise(n_modern = n(), uln_modern_median = median(uln_mm), .groups = "drop") |>
  filter(n_modern >= 2)   # AAo has only 2 equation models (median = their mean); STJ has none and drops out

pv_eq <- inner_join(practice, modern_eq, by = c("id", "site")) |>
  mutate(shift = uln_practice - uln_modern_median,
         height_band = cut(height_cm, c(-Inf, 155, 165, 175, 185, Inf), right = FALSE,
                           labels = c("<155", "155-164", "165-174", "175-184", ">=185")))

pv_eq_tab <- function(by) {
  pv_eq |>
    group_by(site, practice, sex, .data[[by]]) |>
    summarise(n = n(), models_median = median(n_modern),
              shift_median = wq(shift, wt_mec, .5), shift_q25 = wq(shift, wt_mec, .25), shift_q75 = wq(shift, wt_mec, .75),
              pct_overcall_3mm = wpct(shift <= -3, wt_mec), pct_miss_3mm = wpct(shift >= 3, wt_mec), .groups = "drop")
}
out(pv_eq_tab("bmi_class"),   "08_practice_vs_equations_by_bmi.csv")
out(pv_eq_tab("height_band"), "08_practice_vs_equations_by_height.csv")
png_save(pv_plot(pv_eq_tab("bmi_class"), "bmi_class", "BMI (kg/m2)",
                 "Current practice vs equation-based references only (no ratio models in the comparison)") +
           labs(y = "ASE 2015 ULN minus median equation-model ULN (mm)\n< 0 overcalls, > 0 misses"),
         "fig10_practice_vs_equations_bmi.png", w = 12, h = 7)
png_save(pv_plot(pv_eq_tab("height_band"), "height_band", "Height (cm)",
                 "Current practice vs equation-based references only, by height") +
           labs(y = "ASE 2015 ULN minus median equation-model ULN (mm)"),
         "fig11_practice_vs_equations_height.png", w = 12, h = 7)

pv_eq_overall <- pv_eq |>
  group_by(site, practice, sex) |>
  summarise(models_median = median(n_modern),
            pct_overcall_3mm = wpct(shift <= -3, wt_mec), pct_miss_3mm = wpct(shift >= 3, wt_mec), .groups = "drop")
out(pv_eq_overall, "08_practice_vs_equations_overall.csv")

# ── 8c. Fairness check for fig 9: typical spread between PAIRS of models ────
# A range over more models is wider by construction. Pairwise differences don't depend on
# how many models are in a class: median |ULN_i − ULN_j| over all pairs within a class, per person.
pair_base <- L |>
  filter(model_class %in% c("ratio", "equation")) |>
  select(id, site, model_class, family, uln_mm)
pairs <- inner_join(pair_base, pair_base, by = c("id", "site", "model_class"), suffix = c("_a", "_b"),
                    relationship = "many-to-many") |>
  filter(family_a < family_b) |>
  group_by(id, site, model_class) |>
  summarise(n_pairs = n(), pair_diff = median(abs(uln_mm_a - uln_mm_b)), .groups = "drop") |>
  inner_join(people |> select(id, sex, bmi_class, wt_mec), by = "id")
pairs_bmi <- pairs |>
  group_by(site, model_class, sex, bmi_class) |>
  summarise(n = n(), pairs_median = median(n_pairs), pair_diff_median = wq(pair_diff, wt_mec, .5), .groups = "drop")
out(pairs_bmi, "08_pairwise_spread_by_class_bmi.csv")

# ── 9. Does weight belong in the yardstick? Height-only vs weight-including equations ──
# The equation class mixes height-only models with models that use weight (BSA or weight terms).
# If a normal aorta should NOT grow with weight (fat mass), the weight-including models are the
# wrong yardstick for obese adults. Repeat section 8b against each subclass separately.
# Under the ASE convention this is only well supported at the sinuses:
#   height-only  = Devereux 2012 height model, Patel 2022 height nomograms
#   with weight  = Devereux 2012 BSA, Campens 2014 BSA, Patel 2022 BSA nomograms, Yao 2026 OMAM
# (AAo has no height-only equation model; annulus has only Devereux's caution model.)
L <- L |> mutate(eq_subclass = case_when(
  model_class != "equation" ~ NA_character_,
  grepl("bsa|wt", size_vars) ~ "includes weight",
  TRUE ~ "height-only"))
cat("\nEquation models by subclass:\n")
print(L |> filter(!is.na(eq_subclass)) |> distinct(site, eq_subclass, family) |> arrange(site, eq_subclass), n = Inf, width = Inf)

pv_sub <- L |>
  filter(!is.na(eq_subclass), ref_id != "lang2015") |>
  group_by(id, site, eq_subclass, sex, bmi_class, height_cm, wt_mec) |>
  summarise(n_models = n(), uln_yard = median(uln_mm), .groups = "drop") |>
  inner_join(practice, by = c("id", "site"), relationship = "many-to-many") |>  # 2 yardsticks × 2 practices per person
  mutate(shift = uln_practice - uln_yard)

# All equation models, ONE VOTE PER REFERENCE: median within each reference
# (Devereux BSA + height → one vote; WASE BSA + height nomograms → one vote), then median across references.
pv_all <- L |>
  filter(model_class == "equation", ref_id != "lang2015") |>
  group_by(id, site, ref_id, sex, bmi_class, height_cm, wt_mec) |>
  summarise(uln_ref = median(uln_mm), .groups = "drop") |>
  group_by(id, site, sex, bmi_class, height_cm, wt_mec) |>
  summarise(n_models = n(), uln_yard = median(uln_ref), .groups = "drop") |>
  mutate(eq_subclass = "all equations") |>
  inner_join(practice, by = c("id", "site"), relationship = "many-to-many") |>
  mutate(shift = uln_practice - uln_yard)
pv_sub <- bind_rows(pv_sub, pv_all)

pv_sub_bmi <- pv_sub |>
  group_by(site, eq_subclass, practice, sex, bmi_class) |>
  summarise(n = n(), models_median = median(n_models),
            shift_median = wq(shift, wt_mec, .5), shift_q25 = wq(shift, wt_mec, .25), shift_q75 = wq(shift, wt_mec, .75),
            pct_overcall_3mm = wpct(shift <= -3, wt_mec), pct_miss_3mm = wpct(shift >= 3, wt_mec), .groups = "drop")
out(pv_sub_bmi, "09_practice_vs_height_or_weight_equations_by_bmi.csv")

pv_sub_overall <- pv_sub |>
  group_by(site, eq_subclass, practice, sex) |>
  summarise(models_median = median(n_models),
            pct_overcall_3mm = wpct(shift <= -3, wt_mec), pct_miss_3mm = wpct(shift >= 3, wt_mec), .groups = "drop")
out(pv_sub_overall, "09_practice_vs_height_or_weight_equations_overall.csv")

p_sub <- pv_sub_bmi |>
  filter(site == "sov", eq_subclass != "all equations") |>
  ggplot(aes(bmi_class, shift_median, colour = sex, linetype = eq_subclass, group = interaction(sex, eq_subclass))) +
  geom_hline(yintercept = 0, colour = "grey50") +
  geom_pointrange(aes(ymin = shift_q25, ymax = shift_q75), position = position_dodge(.5), show.legend = FALSE) +
  geom_line(position = position_dodge(.5), linewidth = .8, key_glyph = "path") +
  facet_wrap(~practice) +
  labs(x = "BMI (kg/m2)", y = "ASE 2015 ULN minus median yardstick ULN (mm)\n< 0 overcalls, > 0 misses",
       linetype = "Yardstick", title = "Sinuses: does the verdict on ASE 2015 depend on letting weight into the yardstick?",
       subtitle = "Height-only equation models vs weight-including equation models; NHANES 2021-2023 adults, weighted") +
  theme_minimal(base_size = 11) + theme(axis.text.x = element_text(angle = 30, hjust = 1))
p_sub <- p_sub + theme(legend.key.width = unit(1.6, "cm")) +
  scale_linetype_manual(values = c(`height-only` = "solid", `includes weight` = "22"),
                        labels = c(`height-only` = "height-only (solid)", `includes weight` = "includes weight (dashed)"))
png_save(p_sub, "fig12_sov_height_vs_weight_yardstick.png", w = 11, h = 6)

# Agreement between the two subclasses themselves, per person (sinuses): how far apart are they?
sub_gap <- pv_sub |>
  filter(site == "sov", eq_subclass != "all equations") |>
  distinct(id, eq_subclass, uln_yard, sex, bmi_class, wt_mec) |>
  pivot_wider(names_from = eq_subclass, values_from = uln_yard) |>
  filter(!is.na(`height-only`), !is.na(`includes weight`)) |>
  mutate(gap = `includes weight` - `height-only`) |>
  group_by(sex, bmi_class) |>
  summarise(n = n(), gap_median = wq(gap, wt_mec, .5), gap_q25 = wq(gap, wt_mec, .25), gap_q75 = wq(gap, wt_mec, .75), .groups = "drop")
out(sub_gap, "09_sov_weight_minus_height_yardstick_gap.csv")

# ── 10. The three questions ────────────────────────────────────────────────
#   Q1  When does the ASE absolute threshold fail, and in whom?
#   Q2  When does the ASE BSA-ratio threshold fail, and in whom?
#   Q3  If BSA is not an appropriate scalar in obesity, how many Americans are affected?
# Primary yardstick: height-only equation models at the sinuses (the only site that has them).
# Sensitivity: weight-including equation models. "Fails" = ASE ULN off by >= 3 mm from the yardstick.
# "When" = the band of diameters between the ASE ULN and the yardstick ULN: diameters in it get
# a different verdict (above the yardstick but below ASE → missed; the reverse → overcalled).
# Counts: NHANES exam weights sum to the number of US adults each sampled person represents, so
# sum(weights) gives estimated US adults. Adults missing height/weight are excluded, so counts are
# a slight underestimate; quote them as "about" and alongside the %.

# Sex-specific height quintiles (weighted), labelled with their cm range.
hq_breaks <- people |>
  group_by(sex) |>
  summarise(b = list(c(-Inf, wq(height_cm, wt_mec, c(.2, .4, .6, .8)), Inf)), .groups = "drop")
people_hq <- people |>
  inner_join(hq_breaks, by = "sex") |>
  rowwise() |>
  mutate(hq = findInterval(height_cm, b, left.open = FALSE)) |>
  ungroup() |> select(-b) |>
  group_by(sex, hq) |>
  mutate(hq_label = sprintf("Q%d (%.0f-%.0f cm)", hq, min(height_cm), max(height_cm))) |>
  ungroup()
hq_lab <- people_hq |> distinct(sex, hq, hq_label) |> arrange(sex, hq)
out(hq_lab, "10_height_quintiles.csv")

q <- pv_sub |>
  filter(site == "sov") |>
  inner_join(people_hq |> select(id, hq, hq_label, bmi, age), by = "id") |>
  mutate(fail = case_when(shift >= 3 ~ "misses (ASE ULN >= 3 mm too high)",
                          shift <= -3 ~ "overcalls (ASE ULN >= 3 mm too low)",
                          TRUE ~ "within 3 mm"),
         obese = bmi >= 30)

# Q1/Q2 "in whom": grid of sex × height quintile × BMI class.
grid <- q |>
  group_by(eq_subclass, practice, sex, hq, bmi_class) |>
  summarise(n = n(),
            shift_median = wq(shift, wt_mec, .5),
            pct_miss3 = wpct(shift >= 3, wt_mec), pct_over3 = wpct(shift <= -3, wt_mec),
            uln_ase = wq(uln_practice, wt_mec, .5), uln_yardstick = wq(uln_yard, wt_mec, .5),
            .groups = "drop") |>
  mutate(zone = if_else(abs(shift_median) >= 1,
                        sprintf("%.0f-%.0f mm", pmin(uln_ase, uln_yardstick), pmax(uln_ase, uln_yardstick)), ""))
out(grid, "10_grid_height_x_bmi.csv")

heat <- function(sub) {
  grid |>
    filter(eq_subclass == sub) |>
    mutate(fill = if_else(n < 30, NA_real_, pmax(pmin(shift_median, 10), -10)),
           lab = if_else(n < 30, sprintf("n=%d", n),
                         sprintf("%+.1f mm\n%.0f%% / %.0f%%", shift_median, pct_miss3, pct_over3)),
           hq = factor(hq, labels = paste0("Q", 1:5))) |>
    ggplot(aes(bmi_class, hq, fill = fill)) +
    geom_tile(colour = "white") +
    geom_text(aes(label = lab), size = 2.5, lineheight = .9) +
    scale_fill_gradient2(low = "#2166ac", mid = "white", high = "#b2182b", midpoint = 0,
                         limits = c(-10, 10), na.value = "grey85",
                         name = "ASE ULN minus\nyardstick ULN (mm)\nred = misses dilation\nblue = overcalls") +
    facet_grid(sex ~ practice) +
    labs(x = "BMI (kg/m2)", y = "Height quintile within sex (Q1 shortest)",
         title = sprintf("Sinuses: where ASE 2015 limits fail, by height and BMI (yardstick: %s)",
                         c(`height-only` = "height-only equation models",
                           `includes weight` = "weight-including equation models",
                           `all equations` = "all equation models, one vote per reference")[[sub]]),
         subtitle = "Cell: median shift (mm), then % of the adults IN THAT CELL whose ASE limit is >= 3 mm too high (misses) / >= 3 mm too low (overcalls).\nGrey = fewer than 30 people. NHANES 2021-2023 adults, weighted") +
    theme_minimal(base_size = 10) + theme(panel.grid = element_blank(), axis.text.x = element_text(angle = 30, hjust = 1))
}
png_save(heat("height-only"), "fig13_where_ase_fails_heightonly.png", w = 12, h = 7)
png_save(heat("includes weight"), "fig13b_where_ase_fails_weight.png", w = 12, h = 7)
png_save(heat("all equations"), "fig13c_where_ase_fails_all_equations.png", w = 12, h = 7)

# By height quintile alone (the height question without BMI), both yardsticks.
hq_tab <- q |>
  group_by(eq_subclass, practice, sex, hq) |>
  summarise(n = n(), shift_median = wq(shift, wt_mec, .5), shift_q25 = wq(shift, wt_mec, .25), shift_q75 = wq(shift, wt_mec, .75),
            pct_miss3 = wpct(shift >= 3, wt_mec), pct_over3 = wpct(shift <= -3, wt_mec), .groups = "drop") |>
  left_join(hq_lab, by = c("sex", "hq"))
out(hq_tab, "10_by_height_quintile.csv")
p_hq <- ggplot(hq_tab |> filter(eq_subclass != "all equations"), aes(factor(hq), shift_median, colour = sex, linetype = eq_subclass, group = interaction(sex, eq_subclass))) +
  geom_hline(yintercept = 0, colour = "grey50") +
  geom_pointrange(aes(ymin = shift_q25, ymax = shift_q75), position = position_dodge(.5), show.legend = FALSE) +
  geom_line(position = position_dodge(.5), linewidth = .8, key_glyph = "path") +
  facet_wrap(~practice) +
  scale_linetype_manual(values = c(`height-only` = "solid", `includes weight` = "22"),
                        labels = c(`height-only` = "height-only (solid)", `includes weight` = "includes weight (dashed)")) +
  labs(x = "Height quintile within sex (1 = shortest fifth; cm ranges in 10_height_quintiles.csv)",
       y = "ASE 2015 ULN minus yardstick ULN (mm)\n< 0 overcalls, > 0 misses", linetype = "Yardstick",
       title = "Sinuses: ASE 2015 limits by height", subtitle = "NHANES 2021-2023 adults, weighted; median and IQR") +
  theme_minimal(base_size = 11) + theme(legend.key.width = unit(1.6, "cm"))
png_save(p_hq, "fig14_sov_by_height_quintile.png", w = 11, h = 6)

# Q3 "how many": weighted % and estimated US adults (millions), overall and by obesity.
us_total <- sum(people$wt_mec)
count_tab <- function(df) {
  df |>
    summarise(n = n(), us_adults_m = sum(wt_mec) / 1e6,
              pct_miss3 = wpct(shift >= 3, wt_mec), miss3_m = sum(wt_mec[shift >= 3]) / 1e6,
              pct_over3 = wpct(shift <= -3, wt_mec), over3_m = sum(wt_mec[shift <= -3]) / 1e6, .groups = "drop")
}
counts <- bind_rows(
  q |> group_by(eq_subclass, practice, sex) |> count_tab() |> mutate(group = "all adults"),
  q |> group_by(eq_subclass, practice, sex, obese) |> count_tab() |>
    mutate(group = if_else(obese, "BMI >= 30", "BMI < 30")) |> select(-obese)
) |> arrange(eq_subclass, practice, sex, group)
out(counts, "10_how_many_americans.csv")

counts_both <- bind_rows(
  q |> group_by(eq_subclass, practice) |> count_tab() |> mutate(group = "all adults"),
  q |> filter(obese) |> group_by(eq_subclass, practice) |> count_tab() |> mutate(group = "BMI >= 30")
)
out(counts_both, "10_how_many_americans_both_sexes.csv")

# ── 11. Confidence intervals for the headline numbers (survey design) ───────
# Point estimates above use the exam weights only. Proper 95% CIs need the NHANES design:
# PSUs nested in strata (Taylor linearization). Each headline is a per-person yes/no flag,
# estimated as a weighted % (and a weighted total of US adults) within a domain (subset).
# Package: survey. If it isn't installed: install.packages("survey")
suppressPackageStartupMessages(library(survey))
options(survey.lonely.psu = "adjust")

# Per-person flags, one column each (NA where the person isn't in that comparison).
flag_q3 <- q |>
  mutate(key = paste0(if_else(grepl("BSA", practice), "bsa", "abs"), "_",
                      case_when(eq_subclass == "height-only" ~ "ht",
                                eq_subclass == "includes weight" ~ "wt",
                                TRUE ~ "all"))) |>
  transmute(id, key, miss3 = shift >= 3, over3 = shift <= -3) |>
  pivot_wider(names_from = key, values_from = c(miss3, over3))
flag_d <- L |>
  filter(site == "sov", family %in% c("Lang 2015: ratio to BSA", "Saura 2017: ratio to BSA")) |>
  transmute(id, key = if_else(grepl("^Lang", family), "ase_bsa", "saura_bsa"),
            normal45 = 45 <= uln_mm, normal50 = 50 <= uln_mm) |>
  pivot_wider(names_from = key, values_from = c(normal45, normal50))

dat <- people |>
  left_join(flag_q3, by = "id") |>
  left_join(flag_d, by = "id") |>
  mutate(obese = bmi >= 30, male = sex == "male")
des <- svydesign(ids = ~psu, strata = ~strata, weights = ~wt_mec, nest = TRUE, data = dat)

est <- function(var, domain = "TRUE", label = var) {
  d <- subset(des, eval(parse(text = sprintf("!is.na(%s) & (%s)", var, domain))))
  f <- as.formula(sprintf("~as.numeric(%s)", var))
  m <- svymean(f, d); ci <- confint(m)
  t <- svytotal(f, d); cit <- confint(t)
  tibble(estimate = label, domain = domain, n = nrow(d$variables),
         pct = 100 * coef(m), pct_lo = 100 * ci[1], pct_hi = 100 * ci[2],
         millions = coef(t) / 1e6, millions_lo = cit[1] / 1e6, millions_hi = cit[2] / 1e6)
}

ci_tab <- bind_rows(
  est("miss3_bsa_ht", label = "ASE BSA-indexed ULN >= 3 mm above height-only equations (sinuses)"),
  est("miss3_bsa_ht", "obese", label = "... same, adults with BMI >= 30"),
  est("miss3_bsa_wt", label = "ASE BSA-indexed ULN >= 3 mm above weight-including equations (sinuses)"),
  est("miss3_bsa_wt", "obese", label = "... same, adults with BMI >= 30"),
  est("miss3_bsa_all", label = "ASE BSA-indexed ULN >= 3 mm above all equations, 1 vote/reference (sinuses)"),
  est("miss3_bsa_all", "obese", label = "... same, adults with BMI >= 30"),
  est("over3_bsa_all", label = "ASE BSA-indexed ULN >= 3 mm below all equations, 1 vote/reference (sinuses)"),
  est("miss3_abs_all", label = "ASE absolute ULN >= 3 mm above all equations, 1 vote/reference (sinuses)"),
  est("over3_abs_all", label = "ASE absolute ULN >= 3 mm below all equations, 1 vote/reference (sinuses)"),
  est("over3_abs_all", "obese", label = "... same, adults with BMI >= 30"),
  est("over3_bsa_ht", label = "ASE BSA-indexed ULN >= 3 mm below height-only equations (sinuses)"),
  est("miss3_abs_ht", label = "ASE absolute ULN >= 3 mm above height-only equations (sinuses)"),
  est("over3_abs_ht", label = "ASE absolute ULN >= 3 mm below height-only equations (sinuses)"),
  est("over3_abs_wt", label = "ASE absolute ULN >= 3 mm below weight-including equations (sinuses)"),
  est("over3_abs_wt", "obese", label = "... same, adults with BMI >= 30"),
  est("normal45_ase_bsa", "male", label = "45 mm sinus within normal limits, ASE BSA-indexed (men)"),
  est("normal50_ase_bsa", "male", label = "50 mm sinus within normal limits, ASE BSA-indexed (men)"),
  est("normal45_saura_bsa", "male", label = "45 mm sinus within normal limits, Saura 2017 BSA ratio (men)"),
  est("normal50_saura_bsa", "male", label = "50 mm sinus within normal limits, Saura 2017 BSA ratio (men)")
)
out(ci_tab, "11_headlines_with_95ci.csv")

# ── 12. Who is in the sample: Table 1 and the population behind fig 13 ─────
# Hard descriptive data. Unweighted: the actual people measured (n, min, max).
# Weighted: what US civilian noninstitutionalized adults look like (median, IQR, 5th-95th percentile).
# BSA here is DuBois, the site's adult default.
people_d <- people |> mutate(bsa = 0.007184 * weight_kg^0.425 * height_cm^0.725)
desc_var <- function(df, v, label, unit) {
  x <- df[[v]]; w <- df$wt_mec
  tibble(variable = label, unit = unit, n = sum(!is.na(x)),
         min = min(x, na.rm = TRUE), max = max(x, na.rm = TRUE),
         p5 = wq(x, w, .05), p25 = wq(x, w, .25), median = wq(x, w, .5), p75 = wq(x, w, .75), p95 = wq(x, w, .95))
}
table1 <- people_d |>
  group_by(sex) |>
  group_modify(~ bind_rows(
    desc_var(.x, "age", "Age", "years (80 = 80 or older)"),
    desc_var(.x, "height_cm", "Height", "cm"),
    desc_var(.x, "weight_kg", "Weight", "kg"),
    desc_var(.x, "bmi", "BMI", "kg/m2"),
    desc_var(.x, "bsa", "BSA (DuBois)", "m2"))) |>
  ungroup()
out(table1, "12_table1_continuous.csv")

cat_tab <- function(var) {
  people_d |>
    group_by(sex, level = .data[[var]]) |>
    summarise(n = n(), us_adults_m = sum(wt_mec) / 1e6, .groups = "drop_last") |>
    mutate(weighted_pct = 100 * us_adults_m / sum(us_adults_m)) |>
    ungroup() |> mutate(variable = var, .before = 1)
}
table1_cat <- bind_rows(cat_tab("bmi_class"), cat_tab("age_group"))
out(table1_cat, "12_table1_categories.csv")

# Fig 15: how many US adults sit in each fig 13 cell (same grid).
pop_grid <- people_hq |>
  group_by(sex, hq, bmi_class) |>
  summarise(n = n(), us_m = sum(wt_mec) / 1e6, .groups = "drop") |>
  group_by(sex) |> mutate(pct_of_sex = 100 * us_m / sum(us_m)) |> ungroup()
out(pop_grid, "12_population_grid.csv")
p_pop <- pop_grid |>
  mutate(hq = factor(hq, labels = paste0("Q", 1:5)),
         lab = sprintf("%.1f M\n%.0f%%, n=%d", us_m, pct_of_sex, n)) |>
  ggplot(aes(bmi_class, hq, fill = us_m)) +
  geom_tile(colour = "white") +
  geom_text(aes(label = lab), size = 2.6, lineheight = .9) +
  scale_fill_gradient(low = "white", high = "grey45", name = "US adults\n(millions)") +
  facet_wrap(~sex, ncol = 1, strip.position = "right") +
  labs(x = "BMI (kg/m2)", y = "Height quintile within sex (Q1 shortest)",
       title = "Who is in each cell: estimated US adults (same grid as fig 13)",
       subtitle = "Cell: millions of US adults, % of that sex,\nand people actually measured (n). NHANES 2021-2023, weighted") +
  theme_minimal(base_size = 10) + theme(panel.grid = element_blank(), axis.text.x = element_text(angle = 30, hjust = 1))
png_save(p_pop, "fig15_population_grid.png", w = 7, h = 8)

# ── Headline numbers for the abstract ───────────────────────────────────────
cat("\n── Headlines ──\n")
for (s in c("sov", "aao")) for (sx in c("male", "female")) {
  g <- gz_overall |> filter(site == s, sex == sx)
  cat(sprintf("%s, %s: median spread of size-adjusted ULNs %.1f mm (IQR %.1f–%.1f); median ULN range %.1f–%.1f mm across %g models\n",
              SITE_NAMES[s], sx, g$width_median, g$width_q25, g$width_q75, g$uln_min_median, g$uln_max_median, g$models_median))
}
for (s in c("sov", "aao")) for (sx in c("male", "female")) {
  m <- split_tab |> filter(site == s, sex == sx) |> slice_max(pct_split, n = 1, with_ties = FALSE)
  cat(sprintf("%s, %s: models split most at %d mm, in %.0f%% of adults\n", SITE_NAMES[s], sx, m$d, m$pct_split))
}
ob <- gz_bmi |> filter(site == "sov") |> select(sex, bmi_class, width_median)
cat("\nSoV spread (mm) by BMI class:\n"); print(pivot_wider(ob, names_from = bmi_class, values_from = width_median))
cat("\nASE 2015 vs modern references: % of US adults whose ULN is off by >= 3 mm\n")
print(pv_overall |> select(site, practice, sex, pct_overcall_3mm, pct_miss_3mm), n = Inf)
cat("\nSoV and AAo spread (mm) within model class, by BMI:\n")
print(gz_class_bmi |> filter(site %in% c("sov", "aao")) |>
        select(site, model_class, sex, bmi_class, width_median) |>
        pivot_wider(names_from = bmi_class, values_from = width_median), n = Inf, width = Inf)
cat("\nASE 2015 vs EQUATION models only: % of US adults whose ULN is off by >= 3 mm\n")
print(pv_eq_overall, n = Inf)
cat("\nSinuses: weight-including minus height-only yardstick ULN (mm), by BMI:\n")
print(sub_gap |> select(sex, bmi_class, n, gap_median) |> pivot_wider(id_cols = sex, names_from = bmi_class, values_from = gap_median), width = Inf)
cat("\nSinuses: ASE 2015 vs each yardstick, % of US adults off by >= 3 mm\n")
print(pv_sub_overall |> filter(site == "sov"), n = Inf, width = Inf)
cat("\nFig 9 fairness check: median pairwise ULN difference within class (mm), sinuses:\n")
print(pairs_bmi |> filter(site == "sov") |> select(model_class, sex, bmi_class, pair_diff_median) |>
        pivot_wider(names_from = bmi_class, values_from = pair_diff_median), width = Inf)
cat(sprintf("\nUS adults represented: %.1f million (sum of exam weights)\n", us_total / 1e6))
cat("\nThe three questions, sinuses, both sexes, by yardstick. Millions of US adults whose ASE ULN is off by >= 3 mm:\n")
print(counts_both |> select(eq_subclass, practice, group, us_adults_m, pct_miss3, miss3_m, pct_over3, over3_m) |>
        mutate(across(where(is.double), ~ round(.x, 1))), n = Inf, width = Inf)
cat("\nHeadlines with 95% CIs (NHANES survey design; millions = estimated US adults):\n")
print(ci_tab |> transmute(estimate, n,
                          pct = sprintf("%.1f%% (%.1f-%.1f)", pct, pct_lo, pct_hi),
                          us_adults = sprintf("%.1f M (%.1f-%.1f)", millions, millions_lo, millions_hi)),
      n = Inf, width = Inf)
cat("\nTable 1: unweighted n/min/max; weighted percentiles (US adults):\n")
print(table1 |> mutate(across(min:p95, ~ round(.x, 1))), n = Inf, width = Inf)
cat("\nBMI classes and age groups: people measured (n) and weighted % of US adults of that sex:\n")
print(table1_cat |> mutate(us_adults_m = round(us_adults_m, 1), weighted_pct = round(weighted_pct, 1)), n = Inf, width = Inf)
cat("\nHeight quintile cut points (cm):\n"); print(hq_lab, n = Inf)
cat("\nTables and figures in analysis/output/\n")
