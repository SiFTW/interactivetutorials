# 9.1 Notebook Layout, Parameters & Heterogeneity

<div class="mitchell-lab-target" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb" data-lab-label="Open runMM_tutorial.ipynb in JupyterLab"></div>

**Tutorial 9: Understanding the BTNCAD Multiscale Architecture (Cells 1–5)**
*Mitchell Lab, Brighton and Sussex Medical School*

Click **Present Slides** above to step through this walkthrough slide by slide, or scroll down to read at your own pace. Open `multiscale_btncad/runMM_tutorial.ipynb` in **JupyterLab** in a second browser tab so you can inspect and run **Cells 1–5** alongside each slide.

<button type="button" class="mitchell-btn mitchell-btn-primary mitchell-open-lab-inline" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb">Open runMM_tutorial.ipynb in JupyterLab ↗</button>

---

## Overview: Four Sections, 30 Cells, Seven Module Folders

In Tutorials 1–7, the interactive notebooks ran individual steps inside embedded cells. In real multiscale B-cell research—and in `multiscale_btncad/runMM_tutorial.ipynb`—every Mitchell Lab simulation notebook follows a consistent **four-section, 30-cell** layout:

![BTNCAD Notebook Layout](../images/btncad-notebook-layout.svg)

1. **Section 1 — Packages & Parameters (Cells 1–3):** Load Julia dependencies, configure simulation scale, heterogeneity (`preCV`, `divCV`), file paths, and keep perturbation templates separate from engine code.
2. **Section 2 — Function Definitions (Cells 4–22):** Define parameter-scan helpers, biological samplers, receptor input curves, module combination, `CSV2Julia` compilation, `mutable struct cell`, `ContinuousCallback` events, the parallel `.jls` queue solver, and plotting functions.
3. **Section 3 — Run the Model (Cells 23–25):** Compile the combined model (`prepareForSim`), specify stimulus conditions (`NoStim`, `BCRonly`, `triStim`), and execute `runAllConds`.
4. **Section 4 — Output Plotting & Assignment Sandbox (Cells 26–30):** Plot total cell counts, binary lineage trees, and single-cell trajectories, then test perturbations in **Assignments 1–4**.

---

## Inside the `multiscale_btncad/` Workspace

On the right-hand side of the layout diagram sits the workspace directory tree that `runMM_tutorial.ipynb` reads from and writes to:

- **`moduleDefinitionFiles/`:** Holds the **6 biological modules** (`TLR`, `BCR`, `NFkB-new`, `cellCycle`, `apoptosis-new`, `differentiation`) plus **`linking2023`**, each storing `reactions.csv`, `parameters.csv`, and `rateLaws.csv`.
- **`initialConditions/fullModelInits.csv`:** Baseline non-zero starting species concentrations (55 species, including conserved pools such as `IKK_off`, `PARP`, `Bcl2`, `Rb`, and `Mass`).
- **`csv2Julia/csv2model-multiscale.py`:** Compiles combined CSV reaction tables into runnable Julia ODE code.
- **`utilityFunctions/fixSpecies.jl`:** Clamps selected species derivatives (`dy[i] = 0`) during steady-state pre-simulation or constant ligand exposure.
- **`SSDoutputs/` (created at runtime):** Stores the queued cell files (`unprocessedCells/`, `cellsInProgress/`, `processedCells/`, `erroredCells/`), `cellCounts.csv`, and `treeStructure.csv`.
- **`patientData.csv` & `muts2ParamsNEW.csv`:** Clinical DLBCL mutation tables used later in Tutorial 11.

---

## Cell 1: Loading Julia Packages & Headless Plotting

Cell 1 loads the eleven packages needed across the multiscale pipeline and sets the plotting backend:

```julia
using Logging, Dates, CSV, DataFrames, Serialization
using DifferentialEquations, Plots, IJulia, Random, DelimitedFiles, Base.Threads
gr()
```

- **Why precompilation matters:** On a fresh Julia installation, `DifferentialEquations` compiles a large solver ecosystem on first load. Our tutorial server ships with a precompiled Julia **sysimage**, so loading all packages takes only a few seconds.
- **Why `Serialization` instead of `JLD2` / `BSON`:** Full lab cluster scripts use `JLD2`, `FileIO`, `BSON`, and `Distributions`. Here, Julia's standard-library `Serialization` writes binary `.jls` cell archives with minimal memory overhead.
- **Why `gr()`:** Selects the headless-safe GR plotting backend rather than `plotly()`, ensuring reliable rendering inside browser containers.

:::{admonition} In JupyterLab → Run Cell 1
:class: tip
Switch to `runMM_tutorial.ipynb` in JupyterLab and run **Cell 1**.

**Expected output:** `Packages loaded (<N> CPU thread(s) active).` (for example, `Packages loaded (2 CPU thread(s) active).`).
:::

---

## Cell 2: Global Simulation Knobs & Classroom Scaling

Cell 2 first ensures Julia's working directory is `multiscale_btncad/`, then defines global parameters governing **size, timing, death signal, paths, and colours**:

| Variable | Value in Cell 2 | Meaning |
| :--- | :--- | :--- |
| `delay` | `false` | Integrate ODEs (`false`) rather than delay differential equations (`true`) |
| `numCells` | `8` | Number of heterogeneous founder B-cells simulated per condition |
| `maxTimeTC` | `float(60 * 72)` | `4320.0` min (`72` h) dynamic stimulated time course |
| `maxGens` | `4` | Maximum generations before cell division is disabled |
| `preSimTime` | `60 * 24.0` | `1440.0` min (`24` h) resting steady-state burn-in |
| `ligandDose` | `1.0` | Basal death-receptor ligand level during the dynamic time course |
| `SaveAllCells` | `true` | Save solved `.jls` cell objects so `plotSpecies` can inspect trajectories |

- **Classroom 2 GB RAM scaling rationale:** Published high-performance cluster (HPC) runs simulate `numCells = 100`–`200+` founders across `8+` generations. Scaling to `numCells = 8` and `maxGens = 4` preserves full single-cell diversity while fitting comfortably inside a 2 GB browser container and completing within seconds.
- **Explicit file paths:** `locationOfCSV2Julia`, `fullModelInitFile`, `moduleDefinitionFilesFolder`, and `locationOfFixSpecies` point cleanly to the workspace folders, while `thisColorPalette` sets a colourblind-safe palette across generations.

:::{admonition} In JupyterLab → Run Cell 2
:class: tip
Run **Cell 2** in `runMM_tutorial.ipynb`.

**Expected output:** `Simulation configured: numCells=8, maxTimeTC=4320.0 min (72 h), maxGens=4`.
:::

---

## Cell 2 (cont.): Founder Heterogeneity vs Daughter Inheritance

Look closely at the two heterogeneity parameters set in Cell 2:

```julia
preCV = 0.11   # 11% founder parameter coefficient of variation
divCV = 0.0    # symmetric division shortcut (0.0 => 2^(g-1) weighting)
```

- **Why `preCV = 0.11`?** Genetically identical B-cells still differ in protein synthesis and turnover rates due to transcriptional noise. Applying an 11% coefficient of variation (`preCV = 0.11`) across distributed parameters produces realistic cell-to-cell spread in division times and survival outcomes.
- **Why `divCV = 0.0`?** Setting `divCV = 0.0` turns off asymmetric molecular partitioning when a cell divides.
  - Because both daughter cells receive identical states and parameters, every lineage branch stays clean without confounding inheritance noise.
  - Even better computationally: `runCell` needs to integrate **only one representative daughter trajectory** per generation and weight its contribution to `cellCounts.csv` by `cellsRepresented = 2^(gen - 1)`—cutting work per lineage exponentially (`4` trajectories instead of `15` across 4 generations!).

---

## Cell 3: Keeping Perturbations Separate from Solver Code

Cell 3 provides **commented-out reference templates** showing how mutations and drugs are configured using three parallel vectors (`conditions`, `paramsToChange`, and `modifyAmount`):

- **Example 1 — Double-Hit Lymphoma (`MYC` + `BCL2`):** Scales `["k1_mycTsl-linking"]` and `["k1_bcl2Exp-linking"]` by `1.5×`, both singly and together (keeping WT `k1_MYD88SELFACTIVATION-TLR => 0.0`).
- **Example 2 — `A20` Knockout & Differentiation:** Sets `["k1_A20mRNAExpression-linking", "k1_A20mRNANFkBDep-linking"]` to `[0.0, 0.0]` (`A20_KO`), or perturbs `k1_s_Blimp1-differentiation`, `k1_e_pax5-differentiation`, and `k1_s_Bcl6-differentiation`.

**Why separate Cell 3 from Section 2 (Cells 4–22)?**
1. Keeping biological experiments in dedicated parameter blocks (Cell 3, Cell 24, and Cell 30) means you **never need to edit ODE solvers or callbacks** when testing new hypotheses.
2. Perturbations remain explicit multiplicative fold-changes applied at runtime rather than silent edits to the CSV tables.
3. Seeing the templates early highlights BTNCAD's exact module suffixes (`-linking`, `-differentiation`, `-NFkB-new`, `-apoptosis-new`).

:::{admonition} In JupyterLab → Run Cell 3
:class: tip
Run **Cell 3** in `runMM_tutorial.ipynb` with the templates still commented out.

**Expected output:** `Cell 3: Mutation and drug perturbation templates ready (see commented examples above).`
:::

---

## Cell 4: Systematic Grids with `generateScanCombos`

**Section 2 (Cells 4–22)** begins with `generateScanCombos`, a helper function that constructs full two-parameter dose or mutation grids:

```julia
function generateScanCombos(DoseRange, ParamRange, ConditionNames, conditions, paramsToChange, modifyAmount, SSCondition)
    for i in DoseRange
        for j in DoseRange
            push!(modifyAmount, vcat(repeat([i], 1, length(ParamRange[1][:]))', repeat([j], 1, length(ParamRange[2][:]))'))
            push!(paramsToChange, vcat(ParamRange[1][:], ParamRange[2][:]))
            ...
        end
    end
    return (conditions, paramsToChange, modifyAmount)
end
```

- **Builds on Tutorial 8.1 (`push!`):** Using nested `for` loops over `DoseRange`, it iterates through every Cartesian pair `(i, j)` and appends parameter names and fold-change multipliers to `paramsToChange` and `modifyAmount` via `push!`.
- **Automatic condition naming:** Labels `(1, 1)` as `SSCondition`, single-axis sweeps as `ConditionNames[1]_i` or `ConditionNames[2]_j`, and dual perturbations as `ConditionNames[3]_i_j`.
- **Research utility:** Prepares the notebook for combinatorial drug-dose matrices or double-hit genetic synergy scans without writing repetitive `push!` blocks by hand.

:::{admonition} In JupyterLab → Run Cell 4
:class: tip
Run **Cell 4** in `runMM_tutorial.ipynb` to define `generateScanCombos`.

**Expected output:** `generateScanCombos (generic function with 1 method)`.
:::

---

## Cell 5: Biological Variability Samplers & Numerical Safety

Cell 5 defines three pure-Julia stochastic sampling functions (implemented with Box–Muller transforms for `Random.seed!` reproducibility without external `Distributions.jl` overhead):

1. **`sampleTruncatedNormal(mean_val, cv)`:**
   - Used in `runAllConds` with `mean_val = 1.0` and `cv = preCV = 0.11` (`±11%` spread around baseline parameter values).
   - Rejects any draw `x <= 0.0` via a `while true` loop and draws again.
   - **Why truncate at zero?** Negative kinetic rate constants would reverse reactions or produce negative concentrations, causing stiff solvers like `FBDF` to blow up or fail.
2. **`myLogNormal(m, std)`:**
   - Converts arithmetic mean `m` and standard deviation `std` into log-space parameters $\mu$ and $\sigma$, returning $\exp(\mu + \sigma z)$—always strictly positive and right-skewed like real cellular protein abundances.
3. **`sampleInit(y0, cv)`:**
   - When `cv <= 0` (our default `divCV = 0.0`), returns `(copy(y0), copy(y0))` for exact symmetric division.
   - When `cv > 0`, draws `scaling = myLogNormal(1.0, Float64(cv))` for one daughter and complementary `1.0 + (1.0 - scaling)` for the other, taking `abs.(...)` to guarantee non-negative concentrations.

:::{admonition} In JupyterLab → Run Cell 5
:class: tip
Run **Cell 5** in `runMM_tutorial.ipynb` to define `sampleTruncatedNormal`, `myLogNormal`, and `sampleInit`.

**Expected output:** `sampleInit (generic function with 1 method)`.
:::

---

## Checkpoint: Section 1 & First Helpers Ready

After running **Cells 1–5** in `runMM_tutorial.ipynb`, you have established the simulation scaffolding:

- **Environment:** Precompiled solver, DataFrame, serialization, and threading packages loaded with the `gr()` backend (**Cell 1**).
- **Experimental scale & assumptions:** `numCells = 8`, `maxGens = 4`, `maxTimeTC = 4320.0` min (`72` h), `preSimTime = 1440.0` min (`24` h), `preCV = 0.11`, and `divCV = 0.0` (**Cell 2**), plus cleanly separated perturbation templates (**Cell 3**).
- **Grid & variability utilities:** `generateScanCombos` (**Cell 4**) and positive-bounded biological samplers (**Cell 5**).

Next, in **Chapter 9.2**, we trace how receptor inputs (`Cells 6–7`), module combination (`Cells 8–9`), Python-to-Julia ODE compilation (`Cell 10`), and initial condition seeding (`Cell 11`) wire all six BTNCAD pathways into a unified 281-species model.

[Next: 9.2 Inputs, Combining & Compiling BTNCAD →](02-inputs-combining-and-compiling-btncad.md)
