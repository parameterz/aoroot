# 01_prep_nhanes.R
# Build the input population for score_population.mjs from public NHANES data
# (August 2021 - August 2023 cycle). No IRB needed: public, de-identified data.
#
# Run from the repo root:   Rscript analysis/01_prep_nhanes.R
# Output: analysis/data/nhanes_adults.csv
#   id, sex, age, height_cm, weight_kg, bmi, bmi_class, age_group, wt_mec, psu, strata
#
# Packages: haven, dplyr, readr

# Work from the repo root even if R was started inside analysis/ (RStudio opens
# analysis.Rproj there); otherwise "analysis/..." paths land in analysis/analysis/.
if (!file.exists("registry/index.js") && file.exists("../registry/index.js")) setwd("..")
if (!file.exists("registry/index.js")) stop("Run this from the aoroot repo root (the folder with registry/ and analysis/). Current: ", getwd())

suppressPackageStartupMessages({
  library(haven); library(dplyr); library(readr)
})

dir.create("analysis/data", showWarnings = FALSE, recursive = TRUE)
base <- "https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2021/DataFiles/"
files <- c("DEMO_L.xpt", "BMX_L.xpt")
for (f in files) {
  dest <- file.path("analysis/data", f)
  if (!file.exists(dest)) download.file(paste0(base, f), dest, mode = "wb")
}

demo <- read_xpt("analysis/data/DEMO_L.xpt")
bmx  <- read_xpt("analysis/data/BMX_L.xpt")

# RIAGENDR: 1 = male, 2 = female. RIDAGEYR: age in years, TOP-CODED AT 80.
# RIDEXPRG: 1 = pregnant at exam (excluded). WTMEC2YR: exam weight.
# BMXHT standing height (cm), BMXWT weight (kg).
adults <- demo |>
  select(SEQN, RIAGENDR, RIDAGEYR, any_of("RIDEXPRG"), WTMEC2YR, SDMVPSU, SDMVSTRA) |>
  inner_join(select(bmx, SEQN, BMXHT, BMXWT), by = "SEQN") |>
  filter(RIDAGEYR >= 18, !is.na(BMXHT), !is.na(BMXWT), WTMEC2YR > 0)

if ("RIDEXPRG" %in% names(adults)) adults <- filter(adults, is.na(RIDEXPRG) | RIDEXPRG != 1)

adults <- adults |>
  transmute(
    id        = SEQN,
    sex       = if_else(RIAGENDR == 1, "male", "female"),
    age       = RIDAGEYR,
    height_cm = BMXHT,
    weight_kg = BMXWT,
    bmi       = weight_kg / (height_cm / 100)^2,
    bmi_class = cut(bmi, c(-Inf, 18.5, 25, 30, 35, 40, Inf), right = FALSE,
                    labels = c("<18.5", "18.5-24.9", "25-29.9", "30-34.9", "35-39.9", ">=40")),
    age_group = cut(age, c(18, 30, 40, 50, 60, 70, Inf), right = FALSE,
                    labels = c("18-29", "30-39", "40-49", "50-59", "60-69", "70+")),
    wt_mec    = WTMEC2YR,
    psu       = SDMVPSU,
    strata    = SDMVSTRA
  )

write_csv(adults, "analysis/data/nhanes_adults.csv")

cat(sprintf("Adults written: %d (men %d, women %d)\n", nrow(adults),
            sum(adults$sex == "male"), sum(adults$sex == "female")))
cat("Unweighted BMI classes:\n"); print(table(adults$bmi_class))
cat("Note: age is top-coded at 80 in NHANES, so '80' means 80 or older.\n")
