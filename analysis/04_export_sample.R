# 04_export_sample.R
# A thinned, self-weighting sample of NHANES adults for the site's population view
# (issue #14). Bodies only: sex, age, height, weight. The site computes every
# limit itself with its own engine, so no limits or results are exported here.
#
# Run from the repo root, after 01_prep_nhanes.R:
#   Rscript analysis/04_export_sample.R
# Output: analysis/data/nhanes_sample.json   (ignored by git until the page ships)
#
# Sampling: systematic PPS, i.e. probability proportional to the exam weight (wt_mec),
# within sex. Each sampled person then stands for about the same number of US adults,
# so the dots can be drawn unweighted and the cloud's density is still honest.
# (Someone with a very large weight can be drawn twice; that is correct for PPS and
# rare at this sample size. The console reports how many.)
#
# Packages: dplyr, readr (as in 01/02). No JSON package needed.

if (!file.exists("registry/index.js") && file.exists("../registry/index.js")) setwd("..")
if (!file.exists("registry/index.js")) stop("Run this from the aoroot repo root. Current: ", getwd())

suppressPackageStartupMessages({ library(dplyr); library(readr) })

N_PER_SEX <- 1500
set.seed(20261129)   # fixed, so the same sample comes out every run

people <- read_csv("analysis/data/nhanes_adults.csv", show_col_types = FALSE)

pps <- function(df, n) {
  df <- df[sample(nrow(df)), ]                     # random order, then systematic draw
  cw <- cumsum(df$wt_mec) / sum(df$wt_mec)
  picks <- (runif(1) + 0:(n - 1)) / n              # n equally spaced points on (0, 1]
  df[findInterval(picks, cw, left.open = TRUE) + 1, ]
}

samp <- people |>
  group_by(sex) |>
  group_modify(~ pps(.x, N_PER_SEX)) |>
  ungroup()

# ── Checks: the unweighted sample should look like the weighted population ──
wq <- function(x, w, p) { o <- order(x); x <- x[o]; w <- w[o]; cw <- (cumsum(w) - .5 * w) / sum(w); approx(cw, x, p, rule = 2, ties = "ordered")$y }
check <- people |>
  group_by(sex) |>
  summarise(height_med = wq(height_cm, wt_mec, .5), weight_med = wq(weight_kg, wt_mec, .5),
            bmi_med = wq(bmi, wt_mec, .5), pct_obese = 100 * sum(wt_mec[bmi >= 30]) / sum(wt_mec),
            .groups = "drop") |>
  mutate(source = "population (weighted)") |>
  bind_rows(samp |>
    group_by(sex) |>
    summarise(height_med = median(height_cm), weight_med = median(weight_kg),
              bmi_med = median(bmi), pct_obese = 100 * mean(bmi >= 30), .groups = "drop") |>
    mutate(source = "sample (unweighted)")) |>
  arrange(sex, source) |>
  mutate(across(where(is.double), ~ round(.x, 1)))
cat("Sample vs population (these should be close):\n"); print(check, width = Inf)
dups <- samp |> count(id) |> filter(n > 1)
cat(sprintf("\nPeople drawn more than once: %d\n", nrow(dups)))

# ── Write compact JSON: [age, height_cm, weight_kg] per person, by sex ──
rows <- function(d) paste0("[", d$age, ",", sprintf("%.1f", d$height_cm), ",", sprintf("%.1f", d$weight_kg), "]", collapse = ",")
json <- paste0(
  '{"source":"NHANES August 2021-August 2023, adults 18+ (age top-coded at 80), pregnant at exam excluded; ',
  'systematic PPS sample by exam weight, ', N_PER_SEX, ' per sex, seed 20261129",',
  '"fields":["age","height_cm","weight_kg"],',
  '"female":[', rows(filter(samp, sex == "female")), '],',
  '"male":[', rows(filter(samp, sex == "male")), ']}')
writeLines(json, "analysis/data/nhanes_sample.json")
cat(sprintf("Wrote analysis/data/nhanes_sample.json (%.0f KB)\n", file.size("analysis/data/nhanes_sample.json") / 1024))
