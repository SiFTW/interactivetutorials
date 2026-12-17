# 9.2 Inputs, Combining & Compiling BTNCAD

<div class="mitchell-lab-target" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb" data-lab-label="Open runMM_tutorial.ipynb in JupyterLab"></div>

**Tutorial 9: Understanding the BTNCAD Multiscale Architecture (Cells 6–11)**
*Mitchell Lab, Brighton and Sussex Medical School*

Continue stepping through **Present Slides** (or scroll in **Reading Mode**) with `multiscale_btncad/runMM_tutorial.ipynb` open in **JupyterLab** to execute **Cells 6–11** and inspect how the six biological modules compile into a 281-species ODE system.

<button type="button" class="mitchell-btn mitchell-btn-primary mitchell-open-lab-inline" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb">Open runMM_tutorial.ipynb in JupyterLab ↗</button>

---

## Overview: Wiring Six B-Cell Modules Together

**BTNCAD** stands for the six intracellular signalling and cell-fate pathways combined in this model—**B**CR, **T**LR, **N**F-κB, **C**ell Cycle, **A**poptosis, and **D**ifferentiation—coupled together through the **`linking2023`** adapter module:

![BTNCAD 6-Module Wiring](../images/btncad-6module-wiring.svg)

- **Three environmental inputs (`TLR`, `BCR`, `NIK`):** Feed upstream receptor signalling and non-canonical stabilisation into **`NFkB-new`**.
- **Central transcriptional hub (`NFkB-new`):** Generates nuclear **RelA:p50**, **cRel:p50**, and **RelB:p52** dimers alongside **A20** negative feedback.
- **Three fate networks (`cellCycle`, `apoptosis-new`, `differentiation`):** Read NF-κB outputs via `linking2023` to coordinate division, mitochondrial apoptosis, and germinal-centre vs plasma-cell differentiation.

---

## How `linking2023` Couples Signalling to Cell Fate

Inspecting `moduleDefinitionFiles/linking2023/reactions.csv` reveals the exact cross-module connections shown in the wiring diagram:

- **`TLR` → `NFkB-new` & `BCR` → `NFkB-new`:** Activated `TRAF6s` (from `TLR`) and CBM complexes `Cp`, `CpB`, `CpM`, `CpBM` (from `BCR`) phosphorylate `TAK1` → `TAK1p`, driving canonical `IKK_on`.
- **`A20` negative feedback (`NFkB-new` ⊣ IKK):** Nuclear `RelAnp50n` drives `tA20` → `A20`, which inhibits `IKK_on` across both TLR and BCR stimulation.
- **`NFkB-new` → `cellCycle`:** `RelAnp50n`, `cRelnp50n`, and `IKK_on` induce `cMyct` → `cMyc` (accelerating `GM` and `Mass` growth) and `Cycdt` → `cycD` (driving G1 entry).
- **`NFkB-new` → `apoptosis-new`:** The same NF-κB drivers induce `Bcl2t`, `Bclxlt`, and `Mcl1t`, producing `Bcl2`, `BclxL`, and `Mcl1` to inhibit BAX/BAK pore formation (MOMP).
- **`NFkB-new` ↔ `differentiation` ↔ `cellCycle`:** `RelAnp50n` and `cRelnp50n` induce `IRF4` → `Blimp1` (mutually repressive with `Bcl6` and `Pax5`), while `Blimp1` feeds back to repress `tcRel` transcription—coupling cell differentiation back to NF-κB activity and proliferation.

---

## Cell 6: Receptor & Microenvironmental Input Curves

Cell 6 defines the time-dependent functions driving **BCR**, **TLR**, and **NIK**, pairing **resting steady-state (`SS`)** baselines for the 24 h burn-in with **dynamic time-course (`TC`)** stimuli:

| Pathway | Resting Steady State (`SS`) | Dynamic Time Course (`TC`) | Curve Behaviour |
| :--- | :--- | :--- | :--- |
| **BCR** | `bcrSignalSS = inputFuncSS` (`0.0`) | `bcrSignalTC = inputFunc(t)` | Smooth $\arctan$ plateau peaking near `0.105` and decaying after ~4 h (`240` min) |
| **TLR** | `tlrSignalSS = inputFuncSS` (`0.0`) | `tlrSignalTC = inputFuncHigh(t)` | Sharper $\arctan$ plateau near `0.0105` falling rapidly to `0.0` after 4 h |
| **NIK** | `nikSignalSS = NIKFuncSS` (`0.75`) | `nikSignalTC = NIKinputFunc2(t)` | Cosine dip from `0.75` down to `0.0` around $25.1\text{ h}$, returning to `0.75` after $t > 480 \cdot 2\pi$ min |

- **Why `NIKFuncSS(t) = 0.75` while `inputFuncSS(t) = 0.0`?** In `NFkB-new`, `nik_deg_mod` scales constitutive **NIK degradation** (`k1_NIKConstDeg`). Holding `nik_deg_mod = 0.75` maintains active NIK turnover during the 24 h resting burn-in, whereas dropping it toward `0.0` during `NIKinputFunc2` stabilises NIK so non-canonical `RelB:p52` can accumulate.

:::{admonition} In JupyterLab → Run Cell 6
:class: tip
Run **Cell 6** in `runMM_tutorial.ipynb` to define the `SS` and `TC` input curves.

**Expected output:** `NIKinputFunc2 (generic function with 1 method)` (reflecting the final binding `nikSignalTC = NIKinputFunc2`).
:::

---

## Cell 7: Mapping Inputs with Dictionaries & Typed Evaluators

Connecting directly back to **`Dict`** from [Tutorial 8.1](../tutorial-8/01-arrays-push-dicts-and-dataframes.ipynb), Cell 7 maps the three pathway names to their exact CSV parameter keys and runtime evaluation functions:

```julia
tdParamDict = Dict(
    "TLR" => "k2_LPSmod-TLR",
    "BCR" => "k3_signal-BCR",
    "NIK" => "nik_deg_mod-NFkB-new",
)
inputFuncDict = Dict{String, Any}("TLR" => t -> 0.0, "BCR" => t -> 0.0, "NIK" => t -> 0.0)

_eval_tlr(t::Float64)::Float64 = Float64(inputFuncDict["TLR"](t))
_eval_bcr(t::Float64)::Float64 = Float64(inputFuncDict["BCR"](t))
_eval_nik(t::Float64)::Float64 = Float64(inputFuncDict["NIK"](t))
```

- **Zero recompilation across stimuli:** During a simulation (`runAllConds` in Cell 21), Julia swaps the functions stored inside `inputFuncDict` between `SS` and `TC` curves for `NoStim`, `BCRonly`, and `triStim` without regenerating the ODE source files.
- **Preserving `Vector{Float64}` speed:** Replacing generated `p[idx](t)` calls with `_eval_tlr(t)`, `_eval_bcr(t)`, and `_eval_nik(t)` (performed in Cell 23) allows the solver parameter vector `p` to stay a concrete `Vector{Float64}` rather than a slow `Vector{Any}`.

:::{admonition} In JupyterLab → Run Cell 7
:class: tip
Run **Cell 7** in `runMM_tutorial.ipynb` to create `tdParamDict`, `inputFuncDict`, and the typed evaluators.

**Expected output:** `_eval_nik (generic function with 1 method)`.
:::

---

## Cell 8: Combining Modules & Suffixing Namespaces (`combineModels`)

Cell 8 defines `combineModels()`, which merges `linking2023` with `["TLR", "BCR", "NFkB-new", "cellCycle", "apoptosis-new", "differentiation"]` into `combinedModelDefinitionFiles/`:

1. **Deduplicate superseded reactions:** Loads `linking2023/reactions.csv` first, then drops any standalone module reaction sharing an identical `(Substrate, Products)` pair (removing **75** replaced reactions so IκB degradation, `TAK1`, and `IRF4`/`cRel`/`RelA` coupling are not double-counted).
2. **Append module suffixes to parameter names:** Appends `-linking`, `-TLR`, `-BCR`, `-NFkB-new`, `-cellCycle`, `-apoptosis-new`, or `-differentiation` to every parameter (producing unique names such as `k1_81_old-apoptosis-new` and `k2_LPSmod-TLR`) while leaving the leading `prefix_` intact for `CSV2Julia`. It also drops 3 legacy `p[` parameter rows from `differentiation`.

| Combined BTNCAD Artifact | Verified Count |
| :--- | :--- |
| **Species (ODE variables)** | **281 species** |
| **Parameters** | **945 parameters** (**127** with `distribute == 1`) |
| **Reactions** | **853 reactions** |
| **Rate law rows** | **232 rate law rows** |

:::{admonition} In JupyterLab → Run Cell 8
:class: tip
Run **Cell 8** in `runMM_tutorial.ipynb` to define `combineModels()`. (It will be called inside `prepareForSim` in Cell 23.)

**Expected output:** `combineModels (generic function with 1 method)`.
:::

---

## Cell 9: Identifying Variable Parameters (`getWhichParamsToDistribute`)

Cell 9 defines `getWhichParamsToDistribute(combinedModelLocation)` to read the `distribute` flag column from `combinedModelDefinitionFiles/parameters.csv`:

- **Reads three typed columns:** `:parameter => String`, `:value => String`, and `:distribute => Int64`, also creating `distrbutedCombinedModelDefinitionFiles/`.
- **Builds `dist_dict`:** Iterates across all **945** parameter rows and records which parameters have `distribute == 1` vs `0`.
- **Biological interpretation:** Exactly **127 of the 945 parameters** carry `distribute == 1`. These represent **expression, synthesis, and degradation rates** that vary across individual founder B-cells (`preCV = 0.11`), whereas conserved binding affinities, Hill coefficients, and scaling constants remain fixed (`distribute == 0`).

:::{admonition} In JupyterLab → Run Cell 9
:class: tip
Run **Cell 9** in `runMM_tutorial.ipynb` to define `getWhichParamsToDistribute`.

**Expected output:** `getWhichParamsToDistribute (generic function with 1 method)`. (When invoked in Cell 23, it prints `identifying which params to distribute (127/945 parameters)`.)
:::

---

## Cell 10: Compiling CSV Tables into Julia ODEs (`buildModels`)

Cell 10 defines `buildModels(combinedModelLocation)`, which invokes `python3 csv2Julia/csv2model-multiscale.py` in **`param` mode** on the combined CSVs and writes four Julia files into `modelFiles/`:

- **`modelFiles/odeMultiscaleModelTC.jl`:** Generated in-place ODE function `odeMultiscaleModelTC!(dy, y, p, t)` for the 72 h stimulated time course.
- **`modelFiles/odeMultiscaleModelSS.jl`:** Separate copy `odeMultiscaleModelSS!(dy, y, p, t)` for the 24 h resting burn-in (allowing `fixSpecies.jl` to clamp survival/differentiation genes during steady state without altering `TC`).
- **`modelFiles/scanIncludes.jl`:** Exports `parameterNameList` and numeric `paramVals`.
- **`modelFiles/variableNames.jl`:** Exports `syms`, the ordered list of all **281 species** (`y[1]` … `y[281]`).

**Why compile CSV tables instead of hand-coding Julia ODEs?**
1. Biologists can audit and modify pathways in readable spreadsheet tables without touching solver syntax.
2. Automated compilation prevents sign errors, missing stoichiometry terms, or index mismatches across **853 reactions** and **281 equations**.

:::{admonition} In JupyterLab → Run Cell 10
:class: tip
Run **Cell 10** in `runMM_tutorial.ipynb` to define `buildModels`.

**Expected output:** `buildModels (generic function with 1 method)`.
:::

---

## Cell 11: Seeding All 281 Species (`loadInitialConditions`)

Cell 11 defines `loadInitialConditions()` to translate baseline initial concentrations into the exact vector layout expected by `odeMultiscaleModelSS!` and `odeMultiscaleModelTC!`:

1. **Include species ordering:** Loads `modelFiles/variableNames.jl` (`syms`, length **281**) and pre-allocates `InitConds_local = zeros(Float64, length(syms_local))`.
2. **Match baseline species by name:** Reads `initialConditions/fullModelInits.csv` (a headerless two-column CSV listing 55 conserved/baseline species such as `IKK_off = 280`, `PARP = 1000000`, `Bcl2 = 30000`, `Mass ≈ 0.931`, and `Cdh1 = 1`) and assigns each value to its matching index in `syms` via `findfirst`, leaving unmentioned intermediates at `0.0`.
3. **Prepare the `SSDoutputs/` queue tree:** Creates `processedCells/`, `unprocessedCells/`, `cellsInProgress/`, and `erroredCells/`, and writes `SSDoutputs/initialConditions.csv` for traceability before each founder cell begins its 24 h steady-state burn-in.

:::{admonition} In JupyterLab → Run Cell 11
:class: tip
Run **Cell 11** in `runMM_tutorial.ipynb` to define `loadInitialConditions`.

**Expected output:** `loadInitialConditions (generic function with 1 method)`. (When invoked in Cell 23, it prints `Initial conditions loaded (281 species)`.)
:::

---

## Checkpoint & Preview of Tutorial 10 (Cells 12–29)

Across **Cells 1–11**, you have read and defined the entire structural foundation of the **BTNCAD** multiscale model:

- Global parameters, classroom scaling (`numCells = 8`, `maxGens = 4`), and variability samplers (**Cells 1–5**).
- Dynamic `TLR`/`BCR`/`NIK` input curves, dictionary routing, 6-module assembly (**281 species, 945 parameters, 127 distributed, 853 reactions, 232 rate law rows**), CSV2Julia compilation, and initial-condition seeding (**Cells 6–11**).

**Coming up in Tutorial 10 (Cells 12–29):**
- **Chapter 10.1 (Cells 12–17):** How each virtual B-cell is stored as a `mutable struct cell`, monitored for RB restriction-point switching, mitotic division (`Cdh1` & `Mass`), and apoptosis (`CPARP`) via `ContinuousCallback` tripwires, equilibrated via the 24 h `findSSOfCell` burn-in, and queued onto disk.
- **Chapter 10.2 (Cells 18–29):** How worker threads execute `.jls` cell files in parallel, log thread-safe `cellCounts.csv`, run `NoStim`, `BCRonly`, and `triStim`, and plot lineage trees and single-cell molecular traces.

[Next: Tutorial 10.1 — Cell Struct, Callbacks & Steady State →](../tutorial-10/01-cell-struct-callbacks-and-steady-state.md)
