# 03_elasticity.R — effective allometric exponent (elasticity) of every registry model
#
# Run from the repo root, after:
#   node analysis/elasticity.mjs                                  # grid only
#   node analysis/elasticity.mjs --people <nhanes_adults.csv>     # + per-person rows (optional)
# Then:
#   Rscript analysis/03_elasticity.R
#
# Definitions (all computed by the site's own engine, lib/evaluator.js):
#   e_W   = d ln(y)/d ln(weight) at fixed height, age, sex
#   e_H   = d ln(y)/d ln(height) at fixed weight, age, sex
#   e_BSA = e_W / 0.425  (DuBois: d ln BSA / d ln W = 0.425 exactly)
#           = d ln(y)/d ln(BSA) for any model that uses body size only through DuBois BSA;
#           for OMAM it is the BSA-equivalent exponent for weight change at fixed height.
#   y = predicted median ("mean") or the upper limit of normal ("uln").
# Closed forms the receipts below check against:
#   ratio  y = k·BSA                       e = 1
#   linear y = a + b·BSA (+ age, sex)      e = b·BSA / y        (rises toward 1 as BSA grows)
#   Campens log10 y = a + c·BSA (+ age)    e = ln(10)·c·BSA     (rises linearly with BSA)
#   OMAM   y = A·H^h·W^w (+ age, sex)      e_H = h, e_W = w     (constant)
#
# Packages: ggplot2 only. Survey-weighted summaries use point estimates (no SEs).

# Work from the repo root even if R was started inside analysis/ (RStudio opens
# analysis.Rproj there); otherwise "analysis/..." paths land in analysis/analysis/.
if (!file.exists("registry/index.js") && file.exists("../registry/index.js")) setwd("..")
if (!file.exists("registry/index.js")) stop("Run this from the aoroot repo root (the folder with registry/ and analysis/). Current: ", getwd())

suppressPackageStartupMessages(library(ggplot2))

# ── config ──────────────────────────────────────────────────────────────────
IN_DIR   <- "analysis/output/elasticity"
OUT_DIR  <- IN_DIR
WT_COL   <- "WTMEC2YR"   # survey weight column passed through from the people file; set NULL to ignore
REF_AGE  <- 50           # age for the main figures (grid ages are 30, 50, 70 by default)
REF_BSA  <- c(male = 2.05, female = 1.80)   # body size for the elasticity-plane points; replaced by
                                             # weighted NHANES medians when the people file exists
BSA_LIM  <- c(1.4, 2.8)

grid_file   <- file.path(IN_DIR, "elasticity_grid.csv")
people_file <- file.path(IN_DIR, "elasticity_people.csv")
stopifnot(file.exists(grid_file))
g <- read.csv(grid_file, stringsAsFactors = FALSE)
g <- g[g$choice_default %in% c(TRUE, "true", "TRUE"), ]        # one equation per reference choice group
has_people <- file.exists(people_file)
p <- if (has_people) read.csv(people_file, stringsAsFactors = FALSE) else NULL
if (has_people) p <- p[p$choice_default %in% c(TRUE, "true", "TRUE"), ]

wq <- function(x, w, probs) {               # weighted quantile (type-7-like via cumulative weights)
  o <- order(x); x <- x[o]; w <- w[o]; cw <- cumsum(w) / sum(w)
  sapply(probs, function(q) x[which(cw >= q)[1]])
}
pw <- function(d) if (!is.null(WT_COL) && WT_COL %in% names(d)) d[[WT_COL]] else rep(1, nrow(d))

# ── 1. receipts: engine output vs closed forms (coefficient-free checks) ────
tol <- 1e-3
chk <- function(name, ok) { cat(sprintf("%s %s\n", if (all(ok, na.rm = TRUE)) "PASS" else "FAIL", name)); invisible(all(ok, na.rm = TRUE)) }
r <- g[g$kind == "ratio" & g$scaler == "bsa", ];    chk("BSA ratios: e_BSA = 1 (mean and ULN)", abs(r$eBSA_mean - 1) < tol & abs(r$eBSA_uln - 1) < tol)
r <- g[g$kind == "ratio" & g$scaler == "height", ]; chk("height ratios: e_H = 1, e_W = 0", abs(r$eH_mean - 1) < tol & abs(r$eW_mean) < tol)
r <- g[g$kind == "absolute", ];                      chk("absolute: e = 0", abs(r$eH_mean) < tol & abs(r$eW_mean) < tol)
r <- g[g$kind == "allometric", ]
chk("OMAM: e_W, e_H constant across BSA within model",
    tapply(r$eW_mean, paste(r$model, r$sex, r$age), function(x) diff(range(x)) < tol) &
    tapply(r$eH_mean, paste(r$model, r$sex, r$age), function(x) diff(range(x)) < tol))
r <- g[g$ref == "campens2014" & g$bsa_formula == "bsa_dubois", ]
chk("Campens: e_BSA / BSA constant (= ln10·c)",
    tapply(r$eBSA_mean / r$bsa, paste(r$model, r$sex), function(x) diff(range(x)) < tol))
r <- g[g$kind == "equation" & g$scaler == "bsa" & g$ref != "campens2014", ]
chk("linear BSA equations: e_BSA · pred / BSA constant (= b)",
    tapply(r$eBSA_mean * r$pred_mm / r$bsa, paste(r$model, r$sex, r$age), function(x) diff(range(x)) / mean(x) < tol))
chk("linear BSA equations: e_BSA rises with BSA",
    tapply(seq_len(nrow(r)), paste(r$model, r$sex, r$age), function(i) all(diff(r$eBSA_mean[i][order(r$bsa[i])]) > 0)))

# ── 2. label set for the figures (SoV unless noted) ─────────────────────────
pretty <- c(
  "devereux2012:sov-bsa"        = "Devereux 2012 (BSA eq.)",
  "campens2014:sov-dubois"      = "Campens 2014 (log BSA eq.)",
  "patel2022:sov-fig-bsa-18to40" = "WASE nomogram 18-40",
  "patel2022:sov-fig-bsa-41to65" = "WASE nomogram 41-65",
  "patel2022:sov-fig-bsa-over65" = "WASE nomogram >65",
  "yao2026:sov-combined"        = "Yao 2026 OMAM (weight path)",
  "devereux2012:aao-bsa"        = "Devereux 2012 (BSA eq.)",
  "campens2014:aao-dubois"      = "Campens 2014 (log BSA eq.)",
  "yao2026:aao-combined"        = "Yao 2026 OMAM (weight path)")
g$key <- paste0(g$ref, ":", g$model)

# Roman 1989 nomograms as printed in ASE/EACVI 2015 Figure 13 (not sex-specific; not in the registry,
# which carries Table 14's ratios). Same guideline, same cohort: the figure has an intercept, the table doesn't.
roman <- function(bsa, age) {
  ab <- if (age < 40) c(0.97, 1.12) else c(1.92, 0.74)
  ab[2] * bsa / (ab[1] + ab[2] * bsa)
}

# Published allometric BSA exponents (marginal log-log fits in healthy samples, not age/sex-partial).
bench <- data.frame(
  site  = c("sov", "aao", "aao", "aao", "aao", "aao", "sov", "annulus", "stj"),
  sex   = c("both", "both", "female", "male", "female", "male", "both", "both", "both"),
  e     = c(0.68, 0.63, 0.15, 0.30, 0.31, 0.56, 0.87, 0.52, 0.62),
  label = c("Oxborough 2014", "Oxborough 2014", "Tavolinejad UKB", "Tavolinejad UKB",
            "Tavolinejad PMBB", "Tavolinejad PMBB", "Abuli (athletes)", "Oxborough 2014", "Oxborough 2014"),
  stringsAsFactors = FALSE)
bench_h <- data.frame(e = c(0.52, 0.56), label = c("Tavolinejad UKB (diam/height)", "Tavolinejad PMBB"))

pal <- c("#257de0", "#f47230", "#00b894", "#6a4ce2", "#ee7fac")   # fixed categorical order (no yellow: thin lines)
theme_e <- theme_minimal(base_size = 11) +
  theme(panel.grid.minor = element_blank(), panel.grid.major = element_line(colour = "grey92"),
        strip.text = element_text(face = "bold", hjust = 0), legend.position = "bottom",
        plot.title.position = "plot", plot.caption = element_text(colour = "grey40", hjust = 0, size = 8))

# NHANES BSA band (5th–95th, weighted) when the people file exists
band <- NULL
if (has_people) {
  id <- if ("SEQN" %in% names(p)) p$SEQN else paste(p$sex, p$age, p$height_cm, p$weight_kg)
  one <- p[!duplicated(id), ]
  band <- do.call(rbind, lapply(c("male", "female"), function(s) {
    d <- one[one$sex == s, ]; q <- wq(d$bsa, pw(d), c(.05, .5, .95))
    data.frame(sex = s, lo = q[1], med = q[2], hi = q[3])
  }))
  REF_BSA <- setNames(band$med, band$sex)
  cat("NHANES weighted BSA (5th / 50th / 95th):\n"); print(band, row.names = FALSE)
}

# ── 3. Figure 1: e_BSA vs BSA, SoV, age REF_AGE, by sex ─────────────────────
fig1_data <- function(site, age) {
  keys <- names(pretty)[startsWith(names(pretty), paste0(sub(":.*", "", names(pretty)), ":", site))]
  d <- g[g$site == site & g$age == age & g$key %in% keys & g$bsa >= BSA_LIM[1] - 1e-9 & g$bsa <= BSA_LIM[2] + 1e-9, ]
  d$label <- pretty[d$key]
  if (site == "sov") {
    rr <- expand.grid(bsa = seq(BSA_LIM[1], BSA_LIM[2], 0.02), sex = c("male", "female"), stringsAsFactors = FALSE)
    rr$eBSA_mean <- roman(rr$bsa, age); rr$label <- sprintf("ASE 2015 Fig 13 (Roman %s)", if (age < 40) "20-39" else ">=40")
    d <- rbind(d[, c("sex", "bsa", "eBSA_mean", "label")], rr[, c("sex", "bsa", "eBSA_mean", "label")])
  }
  d$sex <- factor(d$sex, c("male", "female"), c("Men", "Women"))
  d
}
plot_e_bsa <- function(site, age, title) {
  d <- fig1_data(site, age)
  labs_ <- unique(d$label)
  cols <- setNames(pal[seq_along(labs_)], labs_)
  b <- bench[bench$site == site, ]
  b <- rbind(transform(b[b$sex %in% c("both", "male"), ], sex = "Men"),
             transform(b[b$sex %in% c("both", "female"), ], sex = "Women"))
  b$sex <- factor(b$sex, c("Men", "Women"))
  ends <- do.call(rbind, lapply(split(d, list(d$sex, d$label), drop = TRUE), function(x) x[which.max(x$bsa), ]))
  ends <- do.call(rbind, lapply(split(ends, ends$sex, drop = TRUE), function(x) {   # keep end labels >= 0.045 apart
    x <- x[order(x$eBSA_mean), ]; x$ly <- x$eBSA_mean
    for (i in seq_len(nrow(x))[-1]) x$ly[i] <- max(x$ly[i], x$ly[i - 1] + 0.045)
    x }))
  pl <- ggplot(d, aes(bsa, eBSA_mean))
  if (!is.null(band)) {
    bb <- band; bb$sex <- factor(bb$sex, c("male", "female"), c("Men", "Women"))
    pl <- pl + geom_rect(data = bb, aes(xmin = lo, xmax = hi, ymin = -Inf, ymax = Inf), inherit.aes = FALSE,
                         fill = "grey95") +
      geom_vline(data = bb, aes(xintercept = med), colour = "grey80", linewidth = 0.4)
  }
  pl + geom_hline(yintercept = 1, colour = "grey20", linewidth = 0.8) +
    annotate("text", x = BSA_LIM[1], y = 1.025, hjust = 0, vjust = 0, size = 2.7, colour = "grey20",
             label = "Every BSA ratio, e = 1: ASE Table 14, WASE, NORRE, Muraru, Mirea, MATEAR") +
    geom_line(aes(colour = label), linewidth = 0.9) +
    geom_text(data = ends, aes(y = ly, label = label, colour = label), hjust = 0, nudge_x = 0.03, size = 2.9, show.legend = FALSE) +
    geom_segment(data = b, aes(x = BSA_LIM[2] + 0.62, xend = BSA_LIM[2] + 0.70, y = e, yend = e),
                 colour = "grey35", linewidth = 0.6, inherit.aes = FALSE) +
    geom_text(data = b, aes(x = BSA_LIM[2] + 0.72, y = e, label = sprintf("%s %.2f", label, e)),
              hjust = 0, size = 2.5, colour = "grey35", inherit.aes = FALSE) +
    scale_colour_manual(values = cols, name = NULL) +
    scale_x_continuous(limits = c(BSA_LIM[1], BSA_LIM[2] + 1.25), breaks = seq(1.4, 2.8, 0.2)) +
    scale_y_continuous(limits = c(0, 1.08), breaks = seq(0, 1, 0.2)) +
    facet_wrap(~sex) + guides(colour = guide_legend(nrow = 2)) +
    labs(title = title, x = "BSA, DuBois (m^2)", y = "Effective exponent  e = d ln D / d ln BSA",
         caption = paste0("Age ", age, "; weight varied at sex-median height. Grey ticks: published allometric BSA exponents ",
                          "(marginal log-log fits).", if (!is.null(band)) " Shaded: NHANES 2021-23 BSA 5th-95th (weighted)." else "")) +
    theme_e
}
f1 <- plot_e_bsa("sov", REF_AGE, "Sinuses of Valsalva: an intercept turns a ratio (e = 1) into an allometric scaler")
ggsave(file.path(OUT_DIR, "fig1_eBSA_sov.png"), f1, width = 10, height = 5.2, dpi = 300, bg = "white")
ggsave(file.path(OUT_DIR, "fig1_eBSA_sov.pdf"), f1, width = 10, height = 5.2, device = cairo_pdf)
f1a <- plot_e_bsa("aao", REF_AGE, "Ascending aorta: effective BSA exponent")
ggsave(file.path(OUT_DIR, "figS1_eBSA_aao.png"), f1a, width = 10, height = 5.2, dpi = 300, bg = "white")

# Supplement: age dependence (Devereux/OMAM level shifts; WASE nomograms change band)
fs2 <- do.call(rbind, lapply(sort(unique(g$age)), function(a) transform(fig1_data("sov", a), age = paste("Age", a))))
ps2 <- ggplot(fs2, aes(bsa, eBSA_mean, colour = label)) + geom_hline(yintercept = 1, colour = "grey20") +
  geom_line(linewidth = 0.8) + facet_grid(sex ~ age) +
  scale_colour_manual(values = setNames(rep(pal, 2)[seq_along(unique(fs2$label))], unique(fs2$label)), name = NULL) +
  scale_y_continuous(limits = c(0, 1.05)) + guides(colour = guide_legend(nrow = 3)) +
  labs(title = "Sinuses of Valsalva: effective BSA exponent by age", x = "BSA, DuBois (m^2)", y = "e") + theme_e
ggsave(file.path(OUT_DIR, "figS2_eBSA_sov_by_age.png"), ps2, width = 11, height = 6.5, dpi = 300, bg = "white")

# ── 4. Figure 2: the elasticity plane (e_H, e_W), SoV, age REF_AGE ──────────
plane <- function() {
  d <- g[g$site == "sov" & g$age == REF_AGE, ]
  d$sexl <- factor(d$sex, c("male", "female"), c("Men", "Women"))
  at_ref <- do.call(rbind, lapply(split(d, d$sex), function(x) {
    x$dist <- abs(x$bsa - REF_BSA[x$sex[1]]); x[ave(x$dist, x$key, FUN = function(v) v == min(v)) == 1, ]
  }))
  at_ref <- at_ref[!duplicated(paste(at_ref$key, at_ref$sex)), ]
  # collapse classes that land on one point
  cls <- ifelse(at_ref$kind == "ratio" & at_ref$scaler == "bsa", "BSA ratios",
         ifelse(at_ref$kind == "ratio" & at_ref$scaler == "height", "Height ratios",
         ifelse(at_ref$kind == "absolute", "Absolute (sex only)", NA)))
  grp <- at_ref[!is.na(cls), ]; grp$cls <- cls[!is.na(cls)]
  grp <- do.call(rbind, lapply(split(grp, list(grp$cls, grp$sexl), drop = TRUE), function(x)
    data.frame(sexl = x$sexl[1], eH = mean(x$eH_mean), eW = mean(x$eW_mean),
               lab = sprintf("%s (%d models)", x$cls[1], nrow(x)))))
  eq <- at_ref[is.na(cls), ]
  eq$lab <- ifelse(eq$key %in% names(pretty), sub(" \\(weight path\\)", "", pretty[eq$key]), eq$model_label)
  eq$lab[eq$key == "devereux2012:sov-height"] <- "Devereux 2012 (height eq.)"
  eq$lab <- gsub("\xe2\x80\x93", "-", eq$lab, fixed = TRUE, useBytes = TRUE)   # en dash -> hyphen
  eq$lab <- sub("^WASE SoV nomogram \\(height\\), ", "WASE height nomogram ", eq$lab)
  nud <- list("devereux2012:sov-bsa" = c(0, 1.7), "campens2014:sov-dubois" = c(0, 1.7),
              "yao2026:sov-combined" = c(1.15, 0.5), "devereux2012:sov-height" = c(1.05, 1.9))
  eq$hj <- sapply(eq$key, function(k) if (k %in% names(nud)) nud[[k]][1] else if (grepl("fig-bsa", k)) 1.1 else 0.6)
  eq$vj <- sapply(eq$key, function(k) if (k %in% names(nud)) nud[[k]][2] else if (grepl("fig-bsa", k)) 1.6 else -1.2)
  # segments: each equation over the NHANES BSA 5th–95th (or 1.6–2.6 / 1.45–2.3)
  rng <- if (!is.null(band)) setNames(lapply(seq_len(nrow(band)), function(i) c(band$lo[i], band$hi[i])), band$sex)
         else list(male = c(1.6, 2.6), female = c(1.45, 2.3))
  seg <- do.call(rbind, lapply(split(d[d$kind == "equation" & d$scaler == "bsa", ], list(d$key[d$kind == "equation" & d$scaler == "bsa"], d$sex[d$kind == "equation" & d$scaler == "bsa"]), drop = TRUE), function(x) {
    r <- rng[[x$sex[1]]]; lo <- x[which.min(abs(x$bsa - r[1])), ]; hi <- x[which.min(abs(x$bsa - r[2])), ]
    data.frame(sexl = x$sexl[1], x0 = lo$eH_mean, y0 = lo$eW_mean, x1 = hi$eH_mean, y1 = hi$eW_mean)
  }))
  ray <- data.frame(e = c(0.25, 0.5, 0.75, 1)); ray$x <- 0.725 * ray$e; ray$y <- 0.425 * ray$e
  ggplot() +
    geom_abline(slope = 0.425 / 0.725, intercept = 0, colour = "grey75", linetype = "dashed") +
    geom_point(data = ray, aes(x, y), shape = 3, colour = "grey55") +
    geom_text(data = ray, aes(x, y, label = sprintf("BSA^%.2g", e)), colour = "grey60", size = 2.4, hjust = 1.15, vjust = -0.4) +
    annotate("point", x = 0.52 * c(1, 0.68 / 0.52) * c(1, 0.725), y = c(0, 0.425 * 0.68), shape = 4, size = 2.5, colour = "grey30") +
    annotate("text", x = 0.535, y = -0.02, label = "Tavolinejad height^0.52", size = 2.4, colour = "grey30", hjust = 0, vjust = 1) +
    annotate("text", x = 0.725 * 0.68, y = 0.425 * 0.68, label = "Oxborough BSA^0.68", size = 2.4, colour = "grey30", hjust = -0.12, vjust = 1.2) +
    geom_segment(data = seg, aes(x = x0, y = y0, xend = x1, yend = y1), colour = pal[1], linewidth = 1.6, alpha = 0.35,
                 arrow = arrow(length = unit(1.6, "mm"), type = "closed")) +
    geom_point(data = grp, aes(eH, eW), size = 3.2, colour = "grey15") +
    geom_text(data = grp, aes(eH, eW, label = lab), size = 2.7, colour = "grey15", hjust = -0.08, vjust = -0.9) +
    geom_point(data = eq, aes(eH_mean, eW_mean, shape = scaler), size = 2.6, colour = pal[1], stroke = 0.9) +
    geom_text(data = eq, aes(eH_mean, eW_mean, label = lab, hjust = hj, vjust = vj), size = 2.4, colour = "grey20") +
    scale_shape_manual(values = c(bsa = 16, height = 17, "height+weight" = 15),
                       labels = c(bsa = "BSA equation", height = "height equation", "height+weight" = "OMAM (height x weight)"), name = NULL) +
    coord_equal(xlim = c(-0.02, 1.4), ylim = c(-0.06, 0.5)) + facet_wrap(~sexl, ncol = 1) +
    labs(title = "Where each model sits: response to height vs weight",
         x = "e_H = d ln D / d ln height (weight fixed)", y = "e_W = d ln D / d ln weight (height fixed)",
         caption = sprintf("Sinuses of Valsalva, age %d, at the sex-median BSA. Dashed ray: pure DuBois-BSA models, D ~ BSA^e. Arrows: BSA equations, 5th to 95th BSA percentile.", REF_AGE)) +
    theme_e
}
f2 <- plane()
ggsave(file.path(OUT_DIR, "fig2_elasticity_plane_sov.png"), f2, width = 8.5, height = 8, dpi = 300, bg = "white")
ggsave(file.path(OUT_DIR, "fig2_elasticity_plane_sov.pdf"), f2, width = 8.5, height = 8, device = cairo_pdf)

# ── 5. Table: e (mean and ULN) at fixed BSA points, every body-size model, all sites ──
pts <- list(male = c(1.7, 2.0, 2.4, 2.7), female = c(1.5, 1.8, 2.1, 2.4))
tab <- do.call(rbind, lapply(c("male", "female"), function(s) {
  d <- g[g$sex == s & g$age == REF_AGE & g$kind %in% c("equation", "allometric"), ]
  do.call(rbind, lapply(pts[[s]], function(b) {
    x <- d[abs(d$bsa - b) < 0.011, ]
    data.frame(site = x$site, sex = s, ref = x$ref, model = x$model, kind = x$kind, scaler = x$scaler,
               bsa = b, eBSA_mean = round(x$eBSA_mean, 3), eBSA_uln = round(x$eBSA_uln, 3),
               eH_mean = round(x$eH_mean, 3), eW_mean = round(x$eW_mean, 3))
  }))
}))
tab <- tab[order(tab$site, tab$ref, tab$model, tab$sex, tab$bsa), ]
write.csv(tab, file.path(OUT_DIR, "table_elasticity_equations.csv"), row.names = FALSE)
cat("\nSoV, equation/allometric models, age", REF_AGE, "(ratios are 1, height ratios 0, by construction):\n")
print(tab[tab$site == "sov", c("sex", "ref", "model", "bsa", "eBSA_mean", "eBSA_uln", "eH_mean")], row.names = FALSE)

# ── 6. NHANES-weighted distribution of e across US adults (people file) ─────
if (has_people) {
  q <- p[p$kind %in% c("equation", "allometric"), ]
  q$bmi_cat <- cut(q$bmi, c(-Inf, 25, 30, 40, Inf), right = FALSE, labels = c("<25", "25-29.9", "30-39.9", ">=40"))
  # height-only equations are summarized by e_H; BSA equations and OMAM by e_BSA
  q$wrt   <- ifelse(q$scaler == "height", "height", "BSA")
  q$e     <- ifelse(q$scaler == "height", q$eH_mean, q$eBSA_mean)
  q$e_uln <- ifelse(q$scaler == "height", q$eH_uln,  q$eBSA_uln)
  q$w     <- pw(q)
  summ <- function(by) do.call(rbind, lapply(split(q, q[by], drop = TRUE), function(d) {
    qq <- wq(d$e, d$w, c(.05, .5, .95))
    cbind(d[1, by, drop = FALSE], wrt = d$wrt[1], n = nrow(d),
          e_p5 = round(qq[1], 3), e_med = round(qq[2], 3), e_p95 = round(qq[3], 3),
          e_uln_med = round(wq(d$e_uln, d$w, .5), 3))
  }))
  sm  <- summ(c("site", "sex", "ref", "model"))
  smb <- summ(c("site", "sex", "ref", "model", "bmi_cat"))
  sm  <- sm[order(sm$site, sm$sex, sm$ref, sm$model), ]
  smb <- smb[order(smb$site, smb$sex, smb$ref, smb$model, smb$bmi_cat), ]
  write.csv(sm,  file.path(OUT_DIR, "nhanes_elasticity_summary.csv"), row.names = FALSE)
  write.csv(smb, file.path(OUT_DIR, "nhanes_elasticity_by_bmi.csv"),  row.names = FALSE)
  cat("\nNHANES-weighted effective exponent (each person's own covariates; age bands apply by age):\n")
  print(sm, row.names = FALSE)
}
cat("\nOutputs in", OUT_DIR, "\n")
