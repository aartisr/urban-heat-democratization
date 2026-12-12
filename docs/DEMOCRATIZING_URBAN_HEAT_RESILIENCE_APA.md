{{PAGEBREAK}}

# Abstract

::: {custom-style="AbstractText"}
Heat maps usually show where a satellite measured a warm surface but not how the values were normalized, what is connected to what, or what evidence would be needed before an intervention could be called effective. This methods article presents Urban Heat Democratization, an open-source, city-agnostic workflow that converts land-surface-temperature and optional vegetation rasters into a weighted grid graph, computes a normalized-Laplacian second eigenpair, and returns a Fiedler-ordered sweep as a candidate low-conductance boundary. A separate least-cost field describes modeled linkage to inferred cooler or vegetated cells, and every output carries a stated evidence state: observed, derived, planning hypothesis, observed change, or estimated causal effect. In a reproducible test, two 3 × 3 grids with identical means and histograms but different arrangements produced different sweep conductances (0.3927 vs. 0.4396 at α = 3), and exact enumeration of all 255 distinct cuts showed that the sweep exceeded the optimum in all six runs (gaps of 0.033 to 0.066). The graph therefore carries arrangement information that a mean cannot, and its heuristic output must be called a candidate. The study does not show that graph conductance represents physical heat transfer, that satellite surface temperature equals human exposure, or that any intervention cools a place. Four falsifiable hypotheses and a field-validation design specify the evidence needed next. The contribution is an auditable translation layer that lets residents, researchers, and agencies inspect and contest the evidence chain.
:::

::: {custom-style="KeywordsLine"}
*Keywords:* urban heat, land surface temperature, spectral graph theory, Cheeger constant, provenance, participatory planning, reproducibility
:::

{{PAGEBREAK}}

::: {custom-style="TitleRepeat"}
Democratizing Urban Heat Resilience: An Auditable Spatial-Graph Framework for Turning Heat Evidence Into Public Questions
:::

A hotspot map shows where a satellite measured a warm surface. It does not show how that value was normalized, what is connected to what, which places have little modeled linkage to vegetated or cooler cells, or what would have to be measured before an intervention could be called effective. The question addressed here is narrow: How can a person inspect, question, correct, and reuse the chain from spatial evidence to a planning question? The proposition is that heat resilience becomes more democratic when residents, researchers, and public agencies can inspect the evidence chain, distinguish observation from inference, challenge an assumption, and see what would have to be measured before a planning hypothesis becomes a public claim. This concerns decision infrastructure rather than a claim that an algorithm can replace local knowledge or public administration, and it is consistent with the long-standing view that the quality of participation depends on whether people have access to, and influence over, the evidence that shapes decisions (Arnstein, 1969).

## Why Evidence Legibility Matters

Exposure to surface urban heat is unequal across U.S. cities (Hsu et al., 2021), and the Intergovernmental Panel on Climate Change (IPCC, 2022) describes how urban climate risk interacts with poverty, infrastructure, and justice. Thermal remote sensing measures surface radiometric temperature, which differs from air temperature and from human thermal exposure, and its interpretation depends on view geometry, emissivity, and surface type (Voogt & Oke, 2003). Guidance on urban heat measurement likewise distinguishes surface from air temperature and recommends outcome-specific measurement (World Meteorological Organization [WMO], 2023). The risk is therefore not a shortage of heat maps but heat maps whose assumptions cannot be examined by the people they affect. Three failure modes motivate the design: visibility mistaken for explanation (a colored cell hides its source date, scale, mask, boundary, and normalization), one score collapsing different questions ("hot," "weakly connected in this graph," and "worth investigating next" are different statements), and a scenario that looks like a promise (a budget ledger can make a modeled plan appear authoritative).

## Related Methods and the Present Contribution

Spectral partitioning of graphs is well established (Fiedler, 1973; Shi & Malik, 2000; von Luxburg, 2007), and the Cheeger inequality links the second eigenvalue of the normalized Laplacian to conductance (Chung, 1997). None of these components is new here, and no priority claim is made over any of them. The contribution is their integration with (a) a per-city artifact and boundary contract, (b) an explicit evidence-state vocabulary enforced in the interface, and (c) an exact small-graph audit that reports the gap between a heuristic cut and the optimum. The software is open source (Ravikumar, 2026).

## Evidence States

Every claim is assigned one of five evidence states (see Table 1), following the project's impact evidence protocol. The protocol caps displayed claims at the planning state unless retained observations or a registered counterfactual design exist. Within this article, claims are made only in the first three states and only within declared inputs.

::: {custom-style="TableNum"}
Table 1
:::

::: {custom-style="TableTitle"}
Evidence States and the Claims They Permit
:::

| Evidence state | May responsibly say | Must not say without new evidence |
|:----|:----------------|:----------------|
| Observed | A registered source contains a declared surface-temperature or related observation, with units, date, coverage, and limitations. | The value is air temperature, personal exposure, health risk, or a full description of lived heat. |
| Derived | A documented transformation produced a graph, normalized field, spectral feature, cooling-access proxy, or readiness score from declared inputs. | The feature is a physical heat-flow measurement, a verified public resource, or a causal explanation. |
| Planning hypothesis | A bounded scenario applies modeled influence near selected cells or allocates a declared budget by declared rules. | The intervention will cool a location by a stated amount or improve health. |
| Observed change | Comparable pre- and post-observations differ under a documented protocol. | The intervention caused the difference. |
| Estimated causal effect | A registered design estimates an attributable effect with uncertainty and diagnostics. | The estimate is certain, transferable, or equitable without qualification. |

::: {custom-style="TableNote"}
*Note.* Adapted from the repository document IMPACT_EVIDENCE_PROTOCOL.md (Ravikumar, 2026).
:::

# Method

All formulas were checked against the implementation named in each subsection (Ravikumar, 2026; commit ab5a5dc).

## Graph Construction

Each valid (finite) raster cell is a vertex $i \in V$, with 4- or 8-neighbor adjacency (diagonals enabled by default). For adjacent cells $i$ and $j$ the edge conductance is

$$w_{ij} = \max\!\left(10^{-9},\; e^{-\alpha\, g_{ij}}\left(1 + \beta\, n_{ij}\right)\right),$$

where $g_{ij}$ is the mean of the two cells' local land-surface-temperature gradient magnitudes (computed with metric pixel spacing), $n_{ij}$ is the mean normalized vegetation index of the two cells (zero where missing; the factor is omitted when no vegetation raster is supplied), $\alpha \geq 0$ sets sensitivity to thermal discontinuity, and $\beta \geq 0$ sets the vegetation contribution. A companion cost $c_{ij} = \ell_{ij}/w_{ij}$, with $\ell_{ij}$ the geometric center-to-center length, is used for least-cost paths. Defaults differ by entry point and are recorded with each run: the research pipeline uses $\alpha = 3.0$ and $\beta = 0.6$, whereas the lower-level graph builder defaults to $\alpha = 3.0$ and $\beta = 0.5$. The weight $w_{ij}$ is a graph conductance proxy; it is not measured thermal conductivity, air movement, or pedestrian accessibility.

## Normalization

Each source array $x$ (temperature and vegetation separately) is rescaled by its 2nd and 98th percentiles over finite cells:

$$\tilde{x}_i = \operatorname{clip}\!\left(\frac{x_i - q_{0.02}}{q_{0.98} - q_{0.02}},\, 0,\, 1\right).$$

The result is relative to the declared study surface. It is not a universal temperature scale, a physiological threshold, or a probability, and because the percentiles are computed per scene, two scenes cannot be compared through $\tilde{x}$ alone.

## Spectral Analysis and the Sweep

Let $A$ be the weighted adjacency matrix and $D$ the diagonal degree matrix with $D_{ii} = \sum_j w_{ij}$. The combinatorial and normalized Laplacians are $L = D - A$ and $L_{\mathrm{sym}} = D^{-1/2} L D^{-1/2}$. For a connected graph, the second eigenvalue $\lambda_2$ is positive, and a small value indicates weak connectivity in the declared graph; it is not a temperature or a measured heat trap. For a disconnected graph $\lambda_2 = 0$ and no unique bottleneck is identified, so connectivity must be checked first.

For a vertex set $S$ with cut weight $c(S)$ and volume $\operatorname{vol}(S) = \sum_{i \in S} D_{ii}$, the conductance is

$$\phi(S) = \frac{c(S)}{\min\left\{\operatorname{vol}(S),\, \operatorname{vol}(V \setminus S)\right\}},$$

and the graph's Cheeger constant is $h_G = \min_{\emptyset \neq S \subsetneq V} \phi(S)$. The implementation orders cells by the raw second eigenvector of $L_{\mathrm{sym}}$, evaluates every prefix set in one weighted pass, and returns the prefix with the smallest $\phi$. This is a candidate search rather than an exhaustive optimizer, so $\phi_{\mathrm{sweep}} \geq h_G$. The Cheeger inequality for the normalized Laplacian (Chung, 1997),

$$\frac{\lambda_2}{2} \leq h_G \leq \sqrt{2\lambda_2},$$

motivates reading a small $\lambda_2$ as a sign of a low-conductance cut. The standard constructive guarantee for the upper bound applies to a sweep over the degree-adjusted ordering $D^{-1/2}x$; because the production code sorts the raw vector, that guarantee is not claimed here. The correct public phrase is "candidate low-conductance boundary in the stated weighted graph."

## Sinks and the Cooling-Access Field

Candidate sink cells are inferred, not surveyed. When a vegetation layer exists, sinks are cells at or above the 95th percentile of normalized vegetation; otherwise they are cells at or below the 5th percentile of normalized temperature. A zero-cost super-sink node is joined to all sinks, and the least-cost distance $d_i$ from every cell is computed with cost $c_{ij}$ and rescaled by $-d$ to $[0, 1]$. The stored layer is a cooling-access score (higher means easier modeled access to an inferred sink), and the Cooling Gap shown to users is its complement. The field does not verify that a sink is public, open, shaded, safe, or reachable by a particular person.

## Derived Planning Signals

Cells on the candidate cut boundary (dilated by a configurable number of cells) receive a Cheeger priority $P_i = \operatorname{clip}(0.65\,\tilde{T}_i + 0.35\,(1 - a_i),\, 0,\, 1)$, where $\tilde{T}_i$ is normalized temperature and $a_i$ is the cooling-access score; other cells receive zero. When a city has not exported an action-readiness layer, the map adapter derives

$$R_i = \operatorname{clip}\!\left(0.6\,H_i + 0.4\,(100 - A_i),\, 0,\, 100\right),$$

where $H_i = 100\,(T_i - T_{\min})/(T_{\max} - T_{\min})$ is the min--max normalized temperature across the layer's features ($H_i = 50$ if all temperatures are equal) and $A_i$ is the cooling-access score on a 0--100 scale. This adapter uses min--max scaling rather than the percentile scaling above, so $H_i$ is sensitive to outliers. Records are stamped as derived. The weights are design choices, not estimated parameters, and $R_i$ answers where a researcher, agency, or community group might investigate next; it is not an approval, a funding priority, or an expected cooling.

## Robustness Experiments

Percolation experiments report the giant-component fraction under random edge retention. A sink-reliability experiment keeps each edge independently with probability $p$ and reports the mean share of nodes whose component contains a sink (default seed 123, 256 trials); it is a graph-model proxy, not the probability that people can reach cooling. A demonstration optimizer multiplies by 1.5 the conductance of the weakest 4% of edges that cross the candidate cut or touch a sink and recomputes the metrics. It is a lightweight heuristic and not a certified submodular optimizer, and it models no physical intervention.

## City Architecture and Evidence Contracts

Each city has a stable identifier; aliases resolve to it, and an unknown name remains unknown rather than defaulting to another city. A package registers artifact references for its boundary, thermal evidence, overlays, metadata, and sources through a catalog shared by the Python and Node runtimes. A missing artifact makes a capability unavailable and never triggers another city's geometry. Each city owns a map-layer manifest that is the single source of truth for layer paths, and the dense display surface is kept separate from the coarser graph-input surface so that the resolution behind each conclusion stays explicit. Overlay features are retained only if their center lies inside the municipal boundary, and each filtered collection records the source, displayed, and excluded feature counts. The scenario ledger allocates a declared budget into costed quantities (whole units supported by a declared unit cost), provisional envelopes (comparative amounts allocated by inverse-rank weights, with the rounding remainder assigned to the top-ranked envelope so the total is exact), and an unallocated remainder. Seed unit costs are exploratory and require local validation. The design contract is that a map glyph appears only when the ledger holds a positive, costed quantity and the spatial catalog holds its location.

## Verification Experiment

*Question.* Does the graph carry information about spatial arrangement that a mean and histogram cannot, and how far is the implemented sweep from the exact optimum? *Design.* Two $3 \times 3$ grids hold the unitless values $\{1, \dots, 9\}$ (mean $= 5$ and identical histograms), arranged smoothly or scattered. Four-neighbor adjacency, $\beta = 0$, and the same normalization and code were used; only $\alpha \in \{1, 3, 5\}$ varied. For each of six runs, $\lambda_2$, the sweep conductance, and the exact minimum over all $2^{8} - 1 = 255$ distinct cuts (the first node fixed outside $S$ to remove complement duplicates) were recorded. The generating script and full-precision results are in the repository (Ravikumar, 2026).

# Results

Table 2 reports the six runs. With mean and histogram held fixed, the sweep conductance changed with arrangement at every $\alpha$ (at $\alpha = 3$, by 0.0469), and the exact minimum changed from 0.3290 to 0.3941. The gap $\Delta = \phi_{\mathrm{sweep}} - \phi_*$ was positive in all six runs, so the sweep never matched the optimum on these inputs; the exact audit is what reveals this. Every row satisfies the Cheeger bounds (for example, $0.207 \leq 0.329 \leq 0.911$ for the smooth grid at $\alpha = 3$). The second eigenvalue was not monotone in $\alpha$ across grids, which is a reason to report several measures rather than one.

::: {custom-style="TableNum"}
Table 2
:::

::: {custom-style="TableTitle"}
Spectral Quantities and Exact-Cut Audit for Two 3 × 3 Arrangements of the Same Nine Values
:::

| Grid | $\alpha$ | $\lambda_2$ | Sweep $\phi$ | Exact $\phi_*$ | Gap $\Delta$ |
|:--------|--:|----:|----:|----:|----:|
| Smooth | 1 | 0.4201 | 0.3976 | 0.3319 | 0.0657 |
| Scattered | 1 | 0.4170 | 0.4086 | 0.3495 | 0.0591 |
| Smooth | 3 | 0.4149 | 0.3927 | 0.3290 | 0.0638 |
| Scattered | 3 | 0.4214 | 0.4396 | 0.3941 | 0.0454 |
| Smooth | 5 | 0.4098 | 0.3879 | 0.3260 | 0.0619 |
| Scattered | 5 | 0.4429 | 0.4861 | 0.4526 | 0.0334 |

::: {custom-style="TableNote"}
*Note.* Values are unitless graph quantities, not temperatures. $\lambda_2$ = second eigenvalue of the normalized Laplacian; $\phi$ = conductance; $\Delta$ = sweep conductance minus exact minimum. Adjacency is four-neighbor and $\beta = 0$.
:::

Software verification was assessed separately. On December 12, 2026, the Python test suite (`tests/` and `api/tests/`) was run in the project environment: 520 tests passed and 4 failed. The failures are in the scenario-preview endpoint tests (a response-type assertion error) and do not concern the spectral, graph, or boundary code; they are reported so that assurance is not overstated and should be resolved before a release is cited.

# Discussion

On controlled inputs, a spatial graph distinguishes arrangements that a mean and histogram cannot, and an exact audit exposes how far the heuristic cut lies from the optimum. This is an existence demonstration: six deterministic computations on nine invented cells are not an estimate of an effect size, and they say nothing about real cities, resident comprehension, or interventions. Exact enumeration scales as $2^{n-1}$ and is infeasible at city scale, so for real rasters the sweep-to-optimum gap is unknown.

## Limitations

The work does not establish that satellite surface temperature equals experienced heat (Voogt & Oke, 2003); that conductance weights represent physical heat transfer; that a Cheeger candidate is a real barrier to cooling or movement; that an inferred sink is public, safe, open, or reachable (with the 5th-percentile rule a "sink" can simply be the coolest pixel); that the fixed 0.6/0.4 and 0.65/0.35 weights are optimal or empirically estimated; that a modeled after-surface is what a city will observe; that any intervention causes a temperature, health, energy, or equity outcome; or that the sweep is near-optimal at city scale. Boston and New York City are the only registered study packages; other cities appear in onboarding plans, and no result has been independently replicated in a second city. Further threats to validity include sensitivity of single-scene temperature to date, time of day, cloud masking, and emissivity; scene-relative percentile normalization; and the dependence of any grid graph on raster resolution and areal units. The author developed the software evaluated here, so independent replication is especially important.

## Proposed Research Program

The following are proposed studies, not completed ones. *H1 (sweep quality):* on random and real small graphs, the raw-eigenvector sweep exceeds the exact optimum by a bounded margin; the hypothesis is falsified if the gap grows with size beyond that of the degree-adjusted sweep, so both variants should be compared. *H2 (baseline comparison):* selecting priority cells with the graph rule differs from a hottest-cell baseline under the same raster, boundary, valid mask, and budget; a different selection shows that the rule asks a different question, not that it is better. *H3 (comprehension):* after using the atlas, participants distinguish surface from air temperature, Cooling Gap from Action Readiness, a derived feature from an observation, a plan from an outcome, and a modeled sink from an open cooling center more accurately than after using a conventional hotspot map. *H4 (correctability):* participants can identify a wrong assumption and record a correction that changes a documented result.

Before any impact claim, field validation should register the outcome, intervention geometry, installation date, comparison areas, inclusion rules, and analysis plan; use pedestrian-height air temperature and humidity for experienced heat; and apply matched controls, pre-trend checks, weather covariates, and spillover and placebo tests with uncertainty intervals. Synthetic control is appropriate only where an aggregate intervention lacks a credible local control (Abadie et al., 2010).

## Conclusion

Urban Heat Democratization connects remote sensing, graph mathematics, provenance, scenario accounting, and civic explanation without presenting any one of them as the whole truth. Its demonstrated result is modest and checkable; its larger promise is a research program for finding out whether inspectable evidence helps people decide what to investigate, measure, correct, and eventually claim.

{{PAGEBREAK}}

# References

::: {custom-style="Reference"}
Abadie, A., Diamond, A., & Hainmueller, J. (2010). Synthetic control methods for comparative case studies: Estimating the effect of California's tobacco control program. *Journal of the American Statistical Association*, *105*(490), 493--505. <https://doi.org/10.1198/jasa.2009.ap08746>
:::

::: {custom-style="Reference"}
Arnstein, S. R. (1969). A ladder of citizen participation. *Journal of the American Institute of Planners*, *35*(4), 216--224. <https://doi.org/10.1080/01944366908977225>
:::

::: {custom-style="Reference"}
Chung, F. R. K. (1997). *Spectral graph theory* (CBMS Regional Conference Series in Mathematics, No. 92). American Mathematical Society.
:::

::: {custom-style="Reference"}
Fiedler, M. (1973). Algebraic connectivity of graphs. *Czechoslovak Mathematical Journal*, *23*(2), 298--305.
:::

::: {custom-style="Reference"}
Hsu, A., Sheriff, G., Chakraborty, T., & Manya, D. (2021). Disproportionate exposure to urban heat island intensity across major US cities. *Nature Communications*, *12*, Article 2721. <https://doi.org/10.1038/s41467-021-22799-5>
:::

::: {custom-style="Reference"}
Intergovernmental Panel on Climate Change. (2022). *Climate change 2022: Impacts, adaptation and vulnerability. Contribution of Working Group II to the Sixth Assessment Report of the Intergovernmental Panel on Climate Change*. Cambridge University Press.
:::

::: {custom-style="Reference"}
Ravikumar, A. S. (2026). *Urban Heat Democratization* (Commit ab5a5dc) [Computer software]. GitHub. <https://github.com/aartisr/urban-heat-democratization>
:::

::: {custom-style="Reference"}
Shi, J., & Malik, J. (2000). Normalized cuts and image segmentation. *IEEE Transactions on Pattern Analysis and Machine Intelligence*, *22*(8), 888--905. <https://doi.org/10.1109/34.868688>
:::

::: {custom-style="Reference"}
von Luxburg, U. (2007). A tutorial on spectral clustering. *Statistics and Computing*, *17*(4), 395--416. <https://doi.org/10.1007/s11222-007-9033-z>
:::

::: {custom-style="Reference"}
Voogt, J. A., & Oke, T. R. (2003). Thermal remote sensing of urban climates. *Remote Sensing of Environment*, *86*(3), 370--384. <https://doi.org/10.1016/S0034-4257(03)00079-8>
:::

::: {custom-style="Reference"}
World Meteorological Organization. (2023). *Guidance on measuring, modelling and monitoring urban heat* (WMO-No. 1292). <https://urban-climate.org/wp-content/uploads/2023/10/WMO_2023_1292_en.pdf>
:::
