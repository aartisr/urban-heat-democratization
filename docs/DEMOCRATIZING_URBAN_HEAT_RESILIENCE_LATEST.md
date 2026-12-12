# Democratizing Urban Heat Resilience

## An auditable spatial-graph framework for turning heat evidence into public questions

**Author:** Aarti Sri Ravikumar  
**Manuscript ID:** `DEMOCRATIZING_URBAN_HEAT_RESILIENCE_LATEST`  
**Date:** 2026-12-12  
**Status:** Open technical manuscript. Not peer reviewed. Not a causal impact study.  
**Evidence basis:** The code, tests, data contracts, and research documents in this repository, checked against the implementation on the date above.

> **How to read this paper.** Every claim carries one of five evidence states: *observed*, *derived*, *planning hypothesis*, *observed change*, or *estimated causal effect* (Section 2). This paper supports claims in the first three states only, and only within declared inputs. It does not claim an award, peer review, field validation, or universal correctness.

## Abstract

A hotspot map shows where a satellite measured a warm surface. It does not show how that value was normalized, what is connected to what, which places have little modeled linkage to vegetated or cooler cells, or what would have to be measured before an intervention could be called effective. **Urban Heat Democratization** addresses a narrow question: *how can a person inspect, question, correct, and reuse the chain from spatial evidence to a planning question?*

The repository implements a city-agnostic, evidence-gated workflow. A registered city package supplies a municipal boundary, declared source artifacts, provenance, and capability status. Valid land-surface-temperature (LST) cells, plus an optional aligned vegetation layer, form a weighted grid graph with edge conductance $w_{ij}=\max(10^{-9},\,e^{-\alpha g_{ij}}(1+\beta n_{ij}))$. The graph supports a normalized-Laplacian second eigenpair, a Fiedler-ordered conductance *sweep* that returns a candidate low-conductance boundary, a least-cost "cooling-access" field to inferred sink cells, seeded Monte Carlo robustness experiments, and a planning-only scenario ledger. The web atlas keeps these layers separate instead of merging them into one unexplained score.

We report one reproducible computational test. Two $3\times3$ grids contain the same nine values (identical mean and histogram) arranged differently. Under the repository's code, at $\alpha=3$ the sweep conductance rises from $0.3927$ (smooth) to $0.4396$ (scattered), and the exact minimum over all $2^{8}-1=255$ distinct cuts rises from $0.3290$ to $0.3941$. The graph therefore carries arrangement information that a mean cannot, and the sweep exceeds the exact optimum in all six runs (gaps $0.033$–$0.066$), so the output must be called a *candidate*, never *the* bottleneck.

The contribution is not a new spectral theorem and not a claim that satellite data measures human exposure. It is an **auditable civic translation layer** whose limits are encoded in the product. It can show that a declared computation was run on declared inputs. It cannot, without field data and a registered counterfactual design, show that an intervention cools a street, improves health, or benefits a population. That boundary is what makes the output contestable, and what lets later field science build on it.

**Keywords:** urban heat; land surface temperature; spectral graph theory; Cheeger constant; Fiedler vector; provenance; participatory planning; reproducibility; evidence taxonomy.

## 1. The proposition

> Heat resilience becomes more democratic when residents, researchers, and public agencies can inspect the evidence chain, distinguish observation from inference, challenge an assumption, and see what would have to be measured before a planning hypothesis becomes a public claim.

This concerns **decision infrastructure**. It does not claim that an algorithm can replace local knowledge or public administration. It is consistent with the long-standing view in participatory planning that the quality of participation depends on whether people hold real influence over, and access to, the evidence that shapes decisions (Arnstein, 1969).

The product organizes the evidence around three questions:

1. **Where is help needed?** A planning view combining heat priority with a modeled cooling-access constraint.
2. **What does the satellite see?** An observation view showing land-surface evidence only.
3. **What could improve it?** An Action Readiness screening signal paired with next checks. It is not an approval or an impact forecast.

A surface-temperature observation, a graph bottleneck, a modeled cooling-access constraint, a funded quantity, and a measured post-installation change are different kinds of knowledge. A truthful tool must not make them look interchangeable.

### 1.1 Why this matters now

Exposure to surface urban heat is unequal across U.S. cities (Hsu et al., 2021), and the IPCC describes how urban climate risk interacts with poverty, infrastructure, and justice (IPCC, 2022). Thermal remote sensing measures *surface* radiometric temperature, which differs from air temperature and from human thermal exposure, and its interpretation depends on view geometry, emissivity, and surface type (Voogt & Oke, 2003). The risk is therefore not a shortage of heat maps but heat maps whose assumptions cannot be examined by the people they affect. Section 8 turns this into testable hypotheses.

### 1.2 Related methods, and what is distinct here

Spectral partitioning of graphs is well established (Fiedler, 1973; Shi & Malik, 2000; von Luxburg, 2007), and the Cheeger inequality links the second eigenvalue to conductance (Chung, 1997). Individually, none of these is new here. What this repository adds is their integration with (i) a per-city artifact and boundary contract, (ii) an explicit evidence-state vocabulary enforced in the interface, and (iii) an exact small-graph audit that reports the gap between the heuristic and the optimum. We make no priority claim over any single component.

## 2. What this repository can and cannot establish

### 2.1 Claim taxonomy

| Evidence state | May responsibly say | Must not say without new evidence |
| --- | --- | --- |
| **Observed** | A registered source artifact contains a declared surface-temperature or related observation, with units, date, coverage, and limitations. | The value is air temperature, personal exposure, health risk, or a full description of lived heat. |
| **Derived** | A documented transformation produced a graph, normalized field, spectral feature, cooling-access proxy, or readiness score from declared inputs. | The feature is a physical heat-flow measurement, a verified public resource, or a causal explanation. |
| **Planning hypothesis** | A bounded scenario applies modeled influence near selected cells, or allocates a declared budget by declared rules. | The intervention will cool a location by a stated number of degrees or improve health. |
| **Observed change** | Comparable pre/post observations differ under a documented protocol. | The intervention caused the difference. |
| **Estimated causal effect** | A registered design estimates an attributable effect with uncertainty and diagnostics. | The estimate is certain, transferable, or equitable without qualification. |

The taxonomy follows the repository's [impact evidence protocol](IMPACT_EVIDENCE_PROTOCOL.md), whose product gates cap displayed claims at *Planning* unless retained observations or a registered counterfactual design exist.

### 2.2 What is demonstrated today

Within the declared model, the repository implements and tests the following. "Tested" means a test exists in `tests/` or `api/tests/`; it does not mean the model is physically complete.

- Deterministic validation and transformation of rasters (`core/raster.py`, `core/graph.py`).
- Weighted-graph construction and normalized-Laplacian eigen-analysis (`core/graph.py`, `core/spectra.py`; `tests/test_spectral_core.py`).
- An exact small-graph audit of the sweep (`fiedler_exact_cut_benchmark` in `core/assurance.py`, limited to 16 nodes; `tests/test_assurance.py`).
- Seeded percolation and sink-reliability experiments (`core/percolation.py`, `core/reliability.py`).
- City identity, artifact, boundary, and capability contracts, including cache isolation between cities (`tests/test_city_agnostic_contract.py`, `tests/test_city_artifact_contract.py`, `tests/test_city_map_cache_isolation.py`).
- Boundary-aware overlay filtering that records source and displayed feature counts (`core/city_maps.py`).
- A budget ledger whose total is kept exact and that reports an unallocated remainder (`core/city_strategies.py`).

**Verification status on 2026-12-12.** The Python suite (`tests/` and `api/tests/`) was run with the repository's virtual environment: 520 tests passed and 4 failed. The failures are in `tests/test_scenario_preview.py` (assertion errors on a response type, e.g. `'JSONResponse' object has no attribute 'id'`) and concern the scenario-preview endpoint, not the spectral, graph, or boundary code. They are disclosed here because a manuscript that reports only passing tests would overstate assurance. They should be fixed before a release is cited.

### 2.3 Scope of city coverage

Boston and New York City are the registered study packages. Chicago, Los Angeles, Houston, and custom geographies are not bundled studies until their own packages pass the onboarding contract, and Bengaluru, London, and Tokyo appear in onboarding plans and progress records rather than as released studies (README; `docs/*_ONBOARDING_*.md`). **City-agnostic** here describes the architecture, not evidence of generalization: no result in this paper has been replicated in a second city by an independent team.

## 3. Three failure modes this design targets

**3.1 Visibility is mistaken for explanation.** A colored cell hides its source date, scale, masking rule, boundary, normalization, and whether it is observed or inferred. Here provenance is part of the result.

**3.2 One score collapses different questions.** "Hot," "poorly connected in this graph," "far from an inferred sink under this cost rule," and "worth investigating next" are different statements, so the app keeps them as separate layers.

**3.3 A scenario looks like a promise.** A budget ledger can make a modeled plan look authoritative. The scenario engine therefore distinguishes costed quantities from ranked provisional envelopes and reports the unallocated remainder (Section 7). Before/after maps are modeled comparisons, not measured cooling.

## 4. The mathematical object: a declared thermal graph

All formulas below were checked against the implementation named in each subsection.

### 4.1 Raster to graph (`core/graph.py`, `build_weighted_grid`)

Each valid (finite) raster cell is a vertex $i\in V$. Adjacency is 4-neighbor or 8-neighbor (diagonals enabled by default). For adjacent cells $i,j$ the edge conductance is

$$
w_{ij}=\max\!\Big(10^{-9},\; e^{-\alpha\, g_{ij}}\,\big(1+\beta\, n_{ij}\big)\Big),
$$

where $g_{ij}$ is the mean of the two cells' local LST-gradient magnitudes (computed with metric pixel spacing $(\Delta x,\Delta y)$), $n_{ij}$ is the mean normalized vegetation value (NDVI) of the two cells (taken as $0$ where missing; the factor is omitted entirely when no vegetation raster is supplied), $\alpha\ge 0$ sets sensitivity to thermal discontinuity, and $\beta\ge 0$ sets the vegetation contribution. A companion cost $c_{ij}=\ell_{ij}/w_{ij}$, with $\ell_{ij}$ the geometric center-to-center length (longer for diagonals), is used for least-cost paths.

Defaults differ by entry point and should be recorded with every run: the research pipeline (`core/pipeline.py`) uses $\alpha=3.0,\ \beta=0.6$, whereas the lower-level `build_weighted_grid` function defaults to $\alpha=3.0,\ \beta=0.5$. The nine-cell experiment sets $\beta=0$ and uses four-neighbor adjacency.

$w_{ij}$ is a **graph conductance proxy**. It is not measured thermal conductivity, air movement, pedestrian accessibility, or evidence that cooling travels along an edge.

### 4.2 Normalization (`core/raster.py`, `normalize`)

Each source array $x$ (LST and NDVI separately) is robustly rescaled using its 2nd and 98th percentiles over finite cells:

$$
\tilde{x}_i=\operatorname{clip}\!\left(\frac{x_i-q_{0.02}}{q_{0.98}-q_{0.02}},\,0,\,1\right).
$$

This is relative to the declared study surface. It is not a universal temperature scale, a physiological threshold, or a probability. Because the percentiles are computed per scene, two scenes cannot be compared through $\tilde{x}$ without also comparing $q_{0.02}$ and $q_{0.98}$.

### 4.3 Laplacians, the Fiedler vector, and the sweep (`core/spectra.py`)

Let $A$ be the weighted adjacency matrix and $D$ the diagonal degree matrix, $D_{ii}=\sum_j w_{ij}$. Then

$$
L=D-A,\qquad L_{\mathrm{sym}}=D^{-1/2}LD^{-1/2}.
$$

For a connected graph, the smallest eigenvalue of $L_{\mathrm{sym}}$ is $0$ and $\lambda_2>0$. A small $\lambda_2$ indicates a weakly connected structure *in the declared graph*; it is not a temperature, exposure, or measured heat trap. For a disconnected graph $\lambda_2=0$ and no unique bottleneck is identified, so connectivity must be checked first (the `lambda2_and_fiedler` docstring states this).

For a vertex set $S$ with cut weight $c(S)=\sum_{i\in S,\,j\notin S}w_{ij}$ and volume $\operatorname{vol}(S)=\sum_{i\in S}D_{ii}$, the conductance is

$$
\phi(S)=\frac{c(S)}{\min\{\operatorname{vol}(S),\,\operatorname{vol}(V\setminus S)\}},
$$

and the graph's conductance (Cheeger constant) is $h_G=\min_{\emptyset\ne S\subsetneq V}\phi(S)$. The implementation orders cells by the **raw** second eigenvector of $L_{\mathrm{sym}}$, evaluates every prefix set along that order in one weighted pass, and returns the prefix with the smallest $\phi$. This is a *candidate search*, not an exhaustive optimizer, so $\phi_{\text{sweep}}\ge h_G$ always.

The Cheeger inequality for the normalized Laplacian (Chung, 1997),

$$
\frac{\lambda_2}{2}\;\le\;h_G\;\le\;\sqrt{2\lambda_2},
$$

motivates reading a small $\lambda_2$ as a sign of a low-conductance cut. The standard *constructive* guarantee for the upper bound applies to a sweep over the degree-adjusted ordering $D^{-1/2}x$; the production code sorts the raw $x$, so **that guarantee is not claimed for this implementation**. The correct public phrase is *candidate low-conductance boundary in the stated weighted graph*. The Fiedler vector is defined only up to sign, so the code reports a deterministic representative of the complementary pair of sets.

### 4.4 Sinks and the cooling-access field (`core/pipeline.py`)

Candidate sink cells are inferred, not surveyed. When a vegetation layer exists, sinks are cells with normalized NDVI at or above that layer's 95th percentile; otherwise they are cells with normalized LST at or below the 5th percentile. Adding a zero-cost super-sink node joined to all sinks, the pipeline computes the least-cost distance $d_i$ from every cell using $c_{ij}=\ell_{ij}/w_{ij}$, then scales $-d$ to $[0,1]$ with the same percentile normalization. The stored layer is therefore a **cooling-access score** (higher means easier modeled access to an inferred sink); the **Cooling Gap** shown to users is its complement, $1-\text{access}$ (or $100-\text{access}$ on the 0–100 scale). It does not verify that a sink is public, open, shaded, safe, or reachable by a particular person, and, by construction, with the 5th-percentile rule a "sink" can simply be the coolest pixel.

### 4.5 Cheeger priority overlay (`core/pipeline.py`, `_cheeger_priority`)

Cells on the candidate cut boundary (dilated by a configurable number of cells) receive

$$
P_i=\operatorname{clip}\big(0.65\,\tilde{T}_i+0.35\,(1-a_i),\,0,\,1\big),
$$

with $\tilde T_i$ the normalized LST and $a_i$ the cooling-access score; cells off the boundary receive $0$. The weights are design choices, not estimated parameters.

### 4.6 Action Readiness (`core/city_maps.py`, `_derive_action_readiness`)

When a city has not exported an action-readiness layer, the map adapter derives one on the shared graph cells:

$$
R_i=\operatorname{clip}\big(0.6\,H_i+0.4\,(100-A_i),\,0,\,100\big),
$$

where $H_i=100\,\dfrac{T_i-T_{\min}}{T_{\max}-T_{\min}}$ is the *min–max* normalization of the cell's temperature (in °C) across the features of that layer ($H_i=50$ if all temperatures are equal), and $A_i$ is the cooling-access score on a 0–100 scale. Note that this adapter uses min–max scaling, not the percentile scaling of Section 4.2, so $H_i$ is sensitive to outliers. Features lacking a numeric temperature or access value are skipped, and the layer is not built if the two inputs have different feature counts. The record is stamped `truthStatus: derived`. $R_i$ answers "where should a researcher, agency, or community group investigate next?" It is not an approval, a funding priority, or an expected cooling.

### 4.7 Stress, reliability, and a demonstration optimizer

- **Percolation** (`core/percolation.py`): the giant-component fraction under random edge retention.
- **Sink reliability** (`core/reliability.py`): over repeated trials, each edge is kept independently with probability $p$, and the mean share of nodes in a component containing at least one sink is reported (default seed $123$, 256 trials). It is a graph-model proxy, not the probability that people can reach cooling.
- **Greedy conductance boost** (`_optimize_interventions`): multiplies by $1.5$ the conductance of the weakest $4\%$ of edges that cross the candidate cut or touch a sink, then recomputes spectral and reliability metrics. The source comment calls this a lightweight demonstration of a monotone design idea; it is **not** a certified submodular optimizer and does not model any physical intervention.

These experiments answer "how does this graph behave under this artificial rule?" They do not forecast heatwaves, infrastructure failure, or community harm.

## 5. A reproducible test of the central claim

**Question.** Does the graph carry information about spatial arrangement that a mean and histogram cannot, and how far is the implemented sweep from the exact optimum?

**Design.** Two $3\times3$ grids hold the values $\{1,\dots,9\}$ (unitless teaching numbers, not degrees), arranged smoothly or scattered, so mean ($=5$) and histogram are identical. Four-neighbor adjacency, $\beta=0$, and the same normalization and code are used for both; only $\alpha\in\{1,3,5\}$ varies. For each of six runs we record $\lambda_2$, the sweep conductance, and the exact minimum over all $2^{8}-1=255$ distinct cuts (the first node is fixed outside $S$ to remove complement duplicates; `fiedler_exact_cut_benchmark`).

**Results** (from `docs/final_paper_assets/results.json`, full-precision values; the generating script is `scripts/build_final_paper.py`, with narrative in [Final_Paper.md](Final_Paper.md)):

| Grid | $\alpha$ | $\lambda_2$ | Sweep $\phi$ | Exact $\phi_*$ | Gap $\Delta$ |
| --- | ---: | ---: | ---: | ---: | ---: |
| Smooth | 1 | 0.4201 | 0.3976 | 0.3319 | 0.0657 |
| Scattered | 1 | 0.4170 | 0.4086 | 0.3495 | 0.0591 |
| Smooth | 3 | 0.4149 | 0.3927 | 0.3290 | 0.0638 |
| Scattered | 3 | 0.4214 | 0.4396 | 0.3941 | 0.0454 |
| Smooth | 5 | 0.4098 | 0.3879 | 0.3260 | 0.0619 |
| Scattered | 5 | 0.4429 | 0.4861 | 0.4526 | 0.0334 |

**Reading.** (i) With mean and histogram held fixed, the sweep conductance changes with arrangement at every $\alpha$ (at $\alpha=3$ by $0.0469$), and so does the exact minimum ($0.3290\to0.3941$). (ii) $\Delta>0$ in all six runs, so the sweep never matched the optimum on these inputs; the exact audit is what reveals this. (iii) Every row satisfies the Cheeger bounds ($\lambda_2/2\le\phi_*\le\sqrt{2\lambda_2}$; e.g. $0.207\le0.329\le0.911$ at $\alpha=3$, smooth). (iv) $\lambda_2$ is not monotone in $\alpha$ across grids, a reason to report several measures rather than one.

**Limits.** Six deterministic computations on nine invented cells are an existence demonstration, not an estimate of an effect size, and they say nothing about real cities, resident comprehension, or interventions. Exact enumeration scales as $2^{n-1}$ and is infeasible at city scale, so for real rasters the sweep-to-optimum gap is unknown and must be bounded by other means (Section 8.1).

## 6. From mathematics to a city product

### 6.1 City identity and the evidence package

Every city has a stable ID. Aliases resolve to it, and an unknown name stays unknown rather than defaulting to Boston. A package registers artifact references for its boundary, thermal evidence, overlays, metadata, and sources, through a catalog shared by the Python and Node runtimes (`data/artifact_catalog.json`). A missing artifact makes a capability *unavailable*; it never triggers another city's geometry or claims. The rule is **capability determines behavior; city name does not** ([CITY_AGNOSTIC_ARCHITECTURE.md](CITY_AGNOSTIC_ARCHITECTURE.md)).

### 6.2 One manifest, many consumers

Each city owns `data/cities/<city-id>/metadata/map_layers.json`, the source of truth for the boundary, Cheeger priority, cooling-access, optional action-readiness, graph-input, and thermal-metadata paths ([CITY_MAP_RUNTIME_CONTRACT.md](CITY_MAP_RUNTIME_CONTRACT.md)). The display surface and the analysis (graph-input) surface are deliberately separate: a dense display grid must not be fed into an expensive all-pairs graph computation, and the resolution behind each conclusion stays explicit.

### 6.3 Boundary truth

The municipal boundary is the study frame. Overlay features are kept only if their center lies inside it (policy label `feature-center-inside-municipal-boundary`), and each filtered collection records `sourceFeatureCount`, `displayFeatureCount`, and `outsideBoundaryFeatureCount`. Source data outside the boundary remains in provenance but is not shown as part of the city's claim set, and a boundary problem is never "fixed" by substituting a neighboring jurisdiction. A feature-center rule can include or exclude edge cells whose area straddles the boundary, which is an explicit, inspectable approximation.

### 6.4 One spatial catalog for atlas and scenario

Atlas layers, scenario before/after maps, intervention glyphs, and hover details are meant to derive from the same spatial catalog and scenario identity. The design contract is that a glyph is drawn only when the ledger holds a positive, costed quantity and the catalog holds its location; zero quantities, ranking-only envelopes, and unsupported actions must not appear as installed. If any link in this identity chain is missing, the honest state is "not available" or "planning-only."

## 7. The scenario model: money without false precision

The ledger allocates a declared budget into three categories:

- a **costed quantity**: whole installable units supported by a declared unit cost;
- a **provisional envelope**: a comparative planning amount for actions without a source-supported unit cost. Envelopes are allocated by inverse-rank weights $\propto 1/\text{priorityRank}$, with the rounding remainder added to the top-ranked envelope so the total is exact (`core/city_strategies.py`);
- an **unallocated remainder** (`unallocatedBudgetUsd`).

Seed unit costs are exploratory and "city procurement quotes require local validation" (`server/cityData.ts`). Consequently a large budget can legitimately produce zero units of an action: the honest message is that current evidence and unit-cost rules support no costed quantity, with the remainder visible. The before map is the declared baseline and the after map is a modeled comparison under the chosen scenario. Neither is a measured impact map.

## 8. Verification, falsification, and the research program

A claim is valuable when it can be wrong in a testable way. The following are *proposed* studies, not completed ones.

### 8.1 Numerical and algorithmic

- **H1 (sweep quality).** On random and real small graphs, the raw-eigenvector sweep exceeds the exact optimum by a bounded margin. *Falsified if* the gap grows with size beyond the degree-adjusted sweep's guarantee. Compare raw and degree-adjusted sweeps (the latter has the standard guarantee) and report both.
- Sensitivity to $\alpha$, $\beta$, adjacency, normalization percentiles, sink rule, and masks, reported as intervals and rank-stability of selected cells rather than as single maps.
- Invariance and failure tests: symmetry, positivity, disconnected graphs, and safe failure on bad shapes, CRS mismatch, or malformed manifests. Note that the optional two-raster path does not itself verify a shared CRS and pixel alignment (Final_Paper.md), so this check must be part of a real study.

### 8.2 Same-input baseline comparison

**H2.** Selecting priority cells with the graph rule differs from a hottest-cell baseline under the same raster, boundary, valid mask, and budget. Report overlap, disagreement, and spatial clustering. A different selection is evidence that the rule asks a different question, not that it is better.

### 8.3 Comprehension and correctability

**H3.** After using the atlas, participants distinguish surface from air temperature, Cooling Gap from Action Readiness, a derived feature from an observation, a plan from an outcome, a modeled sink from an open cooling center, and a study boundary from the source footprint more accurately than after using a conventional hotspot map. Then test **H4**: participants can identify a wrong assumption and record a correction that changes a documented result. Democratic technology should be judged by whether it can be corrected by people, not only by whether it can be read.

### 8.4 Field and causal validation

Before any impact claim, register the outcome, intervention geometry, installation date, comparison areas, inclusion rules, and analysis plan. Use pedestrian-height air temperature and humidity for experienced heat, and outcome-specific data for energy or health. Use matched controls, pre-trend checks, weather covariates, spillover and placebo tests, uncertainty intervals, and published code and data. Synthetic control is appropriate only where an aggregate intervention lacks a credible local control (Abadie et al., 2010). Only then may a planning hypothesis become an observed-change or causal-effect claim.

## 9. Limitations

The project does not currently establish:

- that satellite LST equals experienced heat (Voogt & Oke, 2003);
- that conductance weights represent physical heat transfer;
- that a Cheeger candidate is a real barrier to cooling or movement;
- that an inferred sink is public, safe, open, or reachable, or that the "sink" is anything more than an extreme percentile of a layer;
- that Action Readiness ranks the best investment, or that its fixed $0.6/0.4$ and $0.65/0.35$ weights are optimal or empirically estimated;
- that a modeled after-surface is what a city will observe;
- that any intervention causes a temperature, health, energy, or equity outcome;
- that a Boston or New York package transfers to another city;
- that the sweep is near-optimal at city scale (only verified on nine nodes);
- that a rendered, deployable build is scientifically valid without its artifacts, hashes, and provenance.

Further threats to validity: single-scene LST is sensitive to date, time of day, cloud masking, and emissivity; percentile normalization is scene-relative; the grid graph inherits raster resolution and the modifiable areal unit problem; and a 5% extreme-value sink rule is a coarse proxy for real green or cool space.

## 10. Reproducibility checklist

Every released city result should retain:

- canonical city ID, legal study geography, boundary artifact, review status, and checksum;
- source artifact IDs, dates, units, CRS, scale, masks, and quality notes;
- graph resolution, adjacency, $\alpha$, $\beta$, normalization percentiles, and sink rule;
- spectral solver and whether the cut is candidate or exact;
- Cooling Gap, Cheeger priority, and Action Readiness formulas with weights;
- scenario budget, unit costs, quantities, envelopes, and remainder;
- spatial-catalog version, feature IDs, and displayed versus excluded feature counts;
- application and data version, random seeds, test results, and the next verification step.

To reproduce Section 5 from a clean checkout, install `requirements.txt` and run `scripts/build_final_paper.py`, then compare its output with `docs/final_paper_assets/results.json`. To check the unit tests, run `pytest tests api/tests` in the project environment.

## 11. Conclusion

The field does not need another heat map that asks the public to trust a color. It needs instruments that make evidence legible, assumptions contestable, and uncertainty productive. Urban Heat Democratization connects remote sensing, graph mathematics, spectral structure, provenance, scenario accounting, and civic explanation without presenting any one of them as the whole truth. Its demonstrated, reproducible result is modest and checkable: on controlled inputs, a spatial graph distinguishes arrangements that a mean cannot, and an exact audit exposes how far its heuristic cut is from the optimum. Its larger promise is a research program, with hypotheses H1–H4 and the field design of Section 8, for finding out whether inspectable evidence helps people decide what to investigate, measure, correct, and eventually claim.

## References

Abadie, A., Diamond, A., & Hainmueller, J. (2010). Synthetic control methods for comparative case studies. *Journal of the American Statistical Association, 105*(490), 493–505.

Arnstein, S. R. (1969). A ladder of citizen participation. *Journal of the American Institute of Planners, 35*(4), 216–224.

Chung, F. R. K. (1997). *Spectral graph theory* (CBMS Regional Conference Series in Mathematics, No. 92). American Mathematical Society.

Fiedler, M. (1973). Algebraic connectivity of graphs. *Czechoslovak Mathematical Journal, 23*(2), 298–305.

Hsu, A., Sheriff, G., Chakraborty, T., & Manya, D. (2021). Disproportionate exposure to urban heat island intensity across major US cities. *Nature Communications, 12*, 2721. https://doi.org/10.1038/s41467-021-22799-5

Intergovernmental Panel on Climate Change. (2022). *Climate change 2022: Impacts, adaptation and vulnerability*. Working Group II contribution to the Sixth Assessment Report. Cambridge University Press.

Shi, J., & Malik, J. (2000). Normalized cuts and image segmentation. *IEEE Transactions on Pattern Analysis and Machine Intelligence, 22*(8), 888–905.

von Luxburg, U. (2007). A tutorial on spectral clustering. *Statistics and Computing, 17*(4), 395–416.

Voogt, J. A., & Oke, T. R. (2003). Thermal remote sensing of urban climates. *Remote Sensing of Environment, 86*(3), 370–384.

## Repository references

- [DEMOCRATIZING_URBAN_HEAT_RESILIENCE_JOURNAL.md](DEMOCRATIZING_URBAN_HEAT_RESILIENCE_JOURNAL.md): earlier methods and perspective manuscript.
- [Final_Paper.md](Final_Paper.md): the nine-cell experiment and exact-cut audit.
- [Urban_Thermal_Math_Deep_Dive.md](Urban_Thermal_Math_Deep_Dive.md) and [URBAN_THERMAL_MATH_IN_PROJECT.md](URBAN_THERMAL_MATH_IN_PROJECT.md): derivations and the mapping from math to modules.
- [IMPACT_EVIDENCE_PROTOCOL.md](IMPACT_EVIDENCE_PROTOCOL.md): evidence states and impact-claim gates.
- [CITY_AGNOSTIC_ARCHITECTURE.md](CITY_AGNOSTIC_ARCHITECTURE.md), [CITY_MAP_RUNTIME_CONTRACT.md](CITY_MAP_RUNTIME_CONTRACT.md), [ROBUSTNESS_ARCHITECTURE.md](ROBUSTNESS_ARCHITECTURE.md), [BOSTON_STUDY_GUIDE.md](BOSTON_STUDY_GUIDE.md).

Implementation locations: `core/graph.py`, `core/spectra.py`, `core/raster.py`, `core/pipeline.py`, `core/assurance.py`, `core/percolation.py`, `core/reliability.py`, `core/city_maps.py`, `core/city_strategies.py`, `core/city_artifact_contract.py`, `core/scenario_spatial_contract.py`, `server/cityMaps.ts`, `server/heatSinkAnalysis.ts`. The code and tests, not this prose, are authoritative.

## Editorial integrity note

This manuscript uses strong language about the value of transparency and restrained language about scientific conclusions. Update it whenever formulas, defaults, artifacts, contracts, or test status change. Before stronger claims are made, it needs external peer review, independent city replication, user-comprehension results (H3, H4), and registered field evidence.
