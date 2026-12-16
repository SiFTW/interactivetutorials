# 10.2 Parallel Simulation Engine, First Run & Interpreting Outputs

<div class="mitchell-lab-target" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb" data-lab-label="Open runMM_tutorial.ipynb in JupyterLab"></div>

<button type="button" class="mitchell-btn mitchell-btn-primary mitchell-open-lab-inline" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb">Open runMM_tutorial.ipynb in JupyterLab ↗</button>

With our cell struct, fate callbacks, lock-protected CSV writer, and 24-hour steady-state burn-in defined in **Cells 12–16**, we are ready to assemble the multi-threaded execution engine (**Cells 17–25**), run the 3-condition baseline experiment (`NoStim`, `BCRonly`, `triStim`), and interpret every diagnostic plot (**Cells 26–29**).

Click **Present Slides** above to walk through Cells 17–29 slide by slide while executing each cell in **JupyterLab**.

---

## Cell 17: Spawning Heterogeneous Founders (`initialiseFirstCells`)

`initialiseFirstCells` creates the `numCells = 8` Generation-1 founder cells in parallel across `Threads.@threads`:

```julia
function initialiseFirstCells(numCells, initSol, delay, condition, paramVals, parameterNameList, paramDistFactors, distributeDict, ...)
    startTime = 1
    mkpath("SSDoutputs/paramValsForCell/"); mkpath("SSDoutputs/initCondsPerCell/"); mkpath("SSDoutputs/preSimPerCell/")
    Threads.@threads for i in 1:numCells
        thisCellsParamVals = deepcopy(paramVals)
        thisCellsRands = paramDistFactors[:, i]
        for (paramName, distributeBool) in distributeDict
            if distributeBool == 1
                indexOfParam = findfirst(x -> paramName == x, parameterNameList)
                if !isnothing(indexOfParam)
                    thisCellsParamVals[indexOfParam] = thisCellsParamVals[indexOfParam] * thisCellsRands[indexOfParam]
                end
            end
        end
        CSV.write("SSDoutputs/paramValsForCell/paramValsForCell-" * string(i) * ".csv",
                  DataFrame(paramName=parameterNameList, paramVal=thisCellsParamVals))
        createCell(initSol, startGen, startTime, i, nothing, delay, i, "", i, thisCellsParamVals, parameterNameList, 1)
    end
end
```

- **Mutations affect both phases:** Before `initialiseFirstCells` is called, `runAllConds` has already scaled `paramVals` by `paramsToChange` / `modifyAmount` and pointed `inputFuncDict` to steady-state inputs (`thisTLRSS`, `thisBCRSS`, `thisNIKSS`). Every founder's 24-hour burn-in inside `createCell` therefore already carries the condition's mutation!
- **Controlled heterogeneity:** Parameters flagged `distribute == 1` in `parameters.csv` are scaled by each founder's `preCV = 0.11` draw (`paramDistFactors`), logged to `paramValsForCell-*.csv`, equilibrated via `findSSOfCell`, and queued in `SSDoutputs/unprocessedCells/`.

:::{admonition} In JupyterLab → Run Cell 17
:class: tip

Run **Cell 17** in `runMM_tutorial.ipynb` to define `initialiseFirstCells`.
:::

---

## Cell 18: Worker Execution & Fault Isolation (`processCell`)

Each worker thread picks up one `.jls` file moved into `SSDoutputs/cellsInProgress/` and passes its path to `processCell(cellPath)`:

```julia
function processCell(cellPath)
    success = true
    thisCell = try
        deserialize(cellPath)
    catch err
        success = false
        mkpath("SSDoutputs/erroredCells")
        serialize("SSDoutputs/erroredCells/loaderr_" * basename(cellPath) * "-$(Dates.now()).jls", cellPath)
        rm(cellPath; force=true)
        nothing
    end
    if success
        try
            thisCell = runCell(thisCell)
        catch err
            success = false
            mkpath("SSDoutputs/erroredCells")
            serialize("SSDoutputs/erroredCells/cell_" * string(thisCell.ID) * "-$(Dates.now()).jls", thisCell)
            rm(cellPath; force=true)
        end
    end
    if success
        serialize(joinpath("SSDoutputs", "processedCells", "cell_" * string(thisCell.ID) * ".jls"), thisCell)
        rm(cellPath; force=true)
    end
end
```

- **Three isolated stages:** Deserialize from `cellsInProgress/` → solve ODEs in `runCell` → archive the updated struct (including `solutionObject::DataFrame`, `fate`, and `tDeath`) to `SSDoutputs/processedCells/`.
- **Fault quarantine & retention:** Any unexpected error saves a timestamped diagnostic file to `SSDoutputs/erroredCells/` instead of halting other threads. Later in `runAllConds`, `SaveAllCells = true` preserves `processedCells/` for `plotSpecies` inspection (whereas `false` deletes per-cell `.jls` files once summary CSVs are written).

:::{admonition} In JupyterLab → Run Cell 18
:class: tip

Run **Cell 18** in `runMM_tutorial.ipynb` to define `processCell`.
:::

---

## Cells 19–20: Queue Loop (`runSimulation`) & Single-Cell Solver (`runCell`)

`runSimulation` drains `SSDoutputs/unprocessedCells/` generation by generation until every clone finishes:

```julia
function runSimulation()
    while !isempty(filter(!startswith("."), readdir("SSDoutputs/unprocessedCells")))
        filesInDir = filter(!startswith("."), readdir("SSDoutputs/unprocessedCells"))
        Threads.@threads for i in 1:length(filesInDir)
            fileToProcess = filesInDir[i]
            src = joinpath("SSDoutputs", "unprocessedCells", fileToProcess)
            dst = joinpath("SSDoutputs", "cellsInProgress", fileToProcess)
            mv(src, dst, force=true)
            processCell(dst)
        end
        GC.gc(true)
    end
end
```

Inside `processCell`, `runCell(thisCell)` integrates that single cell's 281-species time course (`odeMultiscaleModelTC!`):
- **Time span & callback guard:** Solves `(thisCell.tBirth, maxTimeTC)` using `FBDF(autodiff=AutoFiniteDiff())`, `abstol=1e-5`, `reltol=1e-3`, `saveat=60.0` (hourly snapshots plus event positions), passing `cbs` when `thisCell.generation < maxGens` and `cbNoDivision` at `maxGens`.
- **Recording fate:** Stores `thisCell.solutionObject = sol_to_dataframe(sol, symsSymbol)`, sets `tDeath = sol.t[end]`, assigns `fate` (`0` = reached `maxTimeTC`, `1` = divided, `2` = died; terminal `maxGens` leaves record `2` at `sol.t[end]`), and calls `updatePlotToCSVNew(thisCell.founderCellID, thisCell.generation, thisCell.tDeath)` under `csv_lock`.

---

## Cell 20: Spawning Daughter Cells & Symmetric Weighting

When a cell divides before the simulation horizon (`fate == 1 && sol.t[end] < maxTimeTC - 1e-6`), `runCell` prepares the post-mitotic state and queues daughter cell(s):

```julia
uNew = copy(sol.u[end])
uNew[uNew .< 1e-12] .= 0.0
uNewLeft, uNewRight = sampleInit(uNew, divCV)

for uD in (uNewLeft, uNewRight)
    uD[indexOfMass] *= 0.5; uD[indexOfSwitch] = 1.0
    uD[indexOfFateSwitch] = 0.0; uD[indexOfCPARP] = 0.0; uD[indexOfCdh1] = 1.0
end

if divCV == 0
    leftDaughterID = createCell(
        uNewLeft, thisCell.generation + 1, newBirthTime, thisCell.yCoord, nothing, delay,
        thisCell.founderCellID, thisCell.ODEFile, thisCell.ID,
        deepcopy(thisCell.parameterList), thisCell.parameterNameList, thisCell.cellsRepresented * 2,
    )
    thisCell.leftDaughterID = leftDaughterID
    thisCell.rightDaughterID = leftDaughterID
```

- **Inheritance & reset:** Daughters inherit `deepcopy(thisCell.parameterList)` and the mother's non-negative final concentrations (`uNew .< 1e-12` clamped to `0.0`), with `Mass` halved (`0.5×`) and `Cdh1 = 1.0`, `CPARP = 0.0`, `r31switch = 1.0`, `fateSwitch = 0.0` restored for a fresh G1 phase.
- **Why `divCV == 0` is fast (and creates 1 `.jls` file per division):** Under symmetric division (`divCV = 0.0`), two identical daughters follow the exact same ODE trajectory. Spawning **one representative `.jls` file** with `cellsRepresented * 2` halves the tree work exponentially without losing exact population counts—so do not be surprised if `unprocessedCells/` receives one `.jls` file per symmetric division rather than two. Setting `divCV > 0` in Cell 2 spawns two distinct asymmetric daughter files (`yCoord ± yStep`, `cellsRepresented = 1`).

:::{admonition} In JupyterLab → Run Cells 19–20
:class: tip

Run **Cell 19** (`runSimulation`) and **Cell 20** (`runCell`) in `runMM_tutorial.ipynb`.
:::

---

## Cell 21: Orchestrating All Conditions (`runAllConds`)

`runAllConds` loops sequentially over every condition in `conditions` (e.g., `NoStim`, `BCRonly`, `triStim`) using the compiled ODEs and `fixSpecies.jl`-clamped equations prepared by `prepareForSim`:

1. **Paired virtual cohorts:** Resets `Random.seed!(123)` and `nextFreeCellID = Threads.Atomic{Int}(1)` at the start of each condition so every treatment tests the **exact same 8 heterogeneous founders**.
2. **Isolated condition perturbations:** Takes a fresh `deepcopy` of the baseline parameters before each condition (`paramsToChange[index]` × `modifyAmount[index]`) so Cell 30 perturbations never leak into the caller's global `paramVals` vector, then draws `paramDistFactors` (`preCV = 0.11`).
3. **Phase 1 (24 h steady state):** Points `inputFuncDict` to `thisTLRSS`, `thisBCRSS`, `thisNIKSS` and runs `initialiseFirstCells(...)`.
4. **Phase 2 (72 h time course):** Switches `inputFuncDict` to `thisTLRTC`, `thisBCRTC`, `thisNIKTC` and runs `runSimulation()`.
5. **Archive:** Moves `treeStructure.csv`, `cellCounts.csv`, and (when `SaveAllCells == true`) `processedCells/` and per-cell folders into `SSDoutputs/<patient>/<condition>/`, and copies `moduleDefinitionFiles/`, `modelFiles/`, and `distrbutedCombinedModelDefinitionFiles/`.

:::{admonition} In JupyterLab → Run Cell 21
:class: tip

Run **Cell 21** in `runMM_tutorial.ipynb` to define `runAllConds`.
:::

---

## Cell 22: The BTNCAD Plotting Toolkit

Cell 22 defines four complementary visualisation functions built on headless-safe `gr()`:

| Function | Inputs | Purpose & Behaviour |
| :--- | :--- | :--- |
| `plotCellNums` | `overallDateStamp, linLog, yAxisPoints, colors` | Reads `cellCounts.csv` for each condition matching `conditions` (falling back to subdirectories in `SSDoutputs/<patient>/`), sums live rows (`> 0`) per minute, and compares total population curves (`0–72 h`). |
| `plotLineageTrees` | `treeFileName, cellCountFileName, thisColorPalette` | Draws a 3-panel layout (`grid(3, 1)`): sorted binary lineage trees with death crosses (`×`), per-generation counts, and cumulative (`<= gen`) stacks. |
| `plotSpecies` | `SpeciesToPlot, condition, folder; show_plot=true` | Deserializes every `processedCells/*.jls` file and overlays single-cell concentrations (`nM`) over time. |
| `compareCellNumbers` | `conditions_to_plot, palettes` | Overlays translucent generation-stacked curves (`alpha=0.55`) and a bold total count curve per condition. |

- **Why `show_plot=false` matters in `plotSpecies`:** When building a 4-panel stacked figure (`plot(species_panels..., layout=(4, 1), size=(900, 880))` in Cell 28, or any multi-panel `layout=(2, 2)` grid), passing `show_plot=false` suppresses four premature intermediate `display(p1)` renders before the combined figure is displayed.
- **Palette indexing in `compareCellNumbers`:** `thisColorPalette = palette(palettes[condIndex], Int64(maxGens))` creates a `maxGens`-step shade gradient per condition (`:Blues`, `:Greens`, `:Reds`) and draws the bold total curve with `thisColorPalette[end]` (darkest shade)—so always pass one palette symbol for every condition in `conditions_to_plot` (e.g., 3+ palettes for 3+ conditions).

:::{admonition} In JupyterLab → Run Cell 22
:class: tip

Run **Cell 22** in `runMM_tutorial.ipynb` to define all four plotting utilities.
:::

---

## Cells 23–24: Compiling & Configuring the Execute Block

Cell 23 loads `utilityFunctions/fixSpecies.jl`, defines `_specializeModelFile!`, and builds `prepareForSim(patient, conditions, paramsToChange, modifyAmount)`. Why does `prepareForSim` invoke Python and rewrite files at run time?

1. **On-the-fly code generation:** `combineModels()` merges the 6 modules + `linking2023` CSVs, then `buildModels()` calls Python (`csv2model-multiscale.py` in `param` mode) to emit `odeMultiscaleModelSS.jl` and `odeMultiscaleModelTC.jl` plus `scanIncludes.jl` and `variableNames.jl`.
2. **Phase-specific species clamping (`fixSpecies`):** Sets `dy[i] = 0` for `L` in TC, and for `L`, `Bcl2t`, `Bclxlt`, `Mcl1t`, `IRF4`, `AID`, `Blimp1`, `Bcl6`, and `Pax5` in SS so resting founders neither differentiate nor die during burn-in.
3. **Type specialization (`_specializeModelFile!`):** Replaces `p[idx_p](t)` with `_eval_tlr(t)`, `_eval_bcr(t)`, and `_eval_nik(t)`, and rewrites `maximum([y[i],0])` to `max(y[i], 0.0)`, keeping `paramVals::Vector{Float64}` strictly numeric and avoiding per-step array allocations.

Cell 24 then configures `patient = "test"` and uses `push!` across `conditions`, `paramsToChange`, `modifyAmount`, and the six pathway arrays (`BCRSSArray`, `BCRTCArray`, `TLRSSArray`, `TLRTCArray`, `NIKSSArray`, `NIKTCArray`) to define three baseline conditions (all with `["k1_MYD88SELFACTIVATION-TLR"] => [0.0]`):
- **`"NoStim"`:** resting `SS` curves in both phases.
- **`"BCRonly"`:** `bcrSignalTC` in time course (`tlrSignalSS`, `nikSignalSS`).
- **`"triStim"`:** `bcrSignalTC` + `tlrSignalTC` + `nikSignalTC` (combined BCR, TLR, and CD40/NIK microenvironment signals).

:::{admonition} In JupyterLab → Run Cells 23–24
:class: tip

Run **Cell 23** (`fixSpecies.jl` + `prepareForSim`) and **Cell 24** (`NoStim`, `BCRonly`, `triStim` configuration). Verify that the printed summary table in Cell 24 lists all three conditions cleanly.
:::

---

## Cell 25: Running the Full 3-Condition Baseline Simulation

Cell 25 executes `prepareForSim(...)` followed by `runAllConds(...)` across `NoStim`, `BCRonly`, and `triStim`.

:::{admonition} Expected Runtime & Console Output — Wait ~2–2.5 Minutes
:class: warning

- On 2 CPU threads (`Threads.nthreads() == 2`), **Cell 25 takes ~2–2.5 minutes** to compile the 281-species SS/TC ODE functions and integrate all 8 heterogeneous founder lineages across all 3 conditions. Wait until the busy indicator (`[*]`) completes rather than interrupting the kernel.
- **Console progress you will see:** thread count, `set up logging to: test_log.jl`, module merge logs, `All callbacks defined`, `Initial conditions loaded (281 species)`, `Simulation is prepared`, then per-condition `modifying parameter k1_MYD88SELFACTIVATION-TLR by factor 0.0`, `Starting simulation of condition: ...`, and `Simulation of <cond> finished (8 lineages in ... s).`
- **Outputs written to `SSDoutputs/test/`:** `initConds.csv`, `moduleDefinitionFiles/`, `modelFiles/`, `distrbutedCombinedModelDefinitionFiles/`, plus `NoStim/`, `BCRonly/`, and `triStim/` (each containing `cellCounts.csv`, `treeStructure.csv`, `processedCells/cell_*.jls`, `preSimPerCell/`, `initCondsPerCell/`, and `paramValsForCell/`).
:::

:::{admonition} In JupyterLab → Run Cell 25
:class: tip

Run **Cell 25** in `runMM_tutorial.ipynb` and monitor the live progress output until all three conditions report finished.
:::

---

## Cells 26–27: Population Expansion & Lineage Trees (`plotCellNums`, `plotLineageTrees`)

Once Cell 25 finishes, Cells 26 and 27 visualize population growth and clonal genealogy from the saved CSVs:

```julia
# Cell 26
p_counts = plotCellNums(patient, :linear, :auto, palette(:seaborn_colorblind))

# Cell 27
p_tree = plotLineageTrees(
    joinpath("SSDoutputs", patient, "triStim", "treeStructure.csv"),
    joinpath("SSDoutputs", patient, "triStim", "cellCounts.csv"),
    thisColorPalette,
)
```

Compare your plots against these **verified baseline numbers**:
- **`NoStim`:** Starts and peaks at **8 cells** (`0.0 h`), declining rapidly as all 8 founders undergo apoptosis by **~16 h** under basal death ligand (`L = 1.0`) without NF-κB rescue.
- **`BCRonly`:** A transient canonical NF-κB pulse drives partial division, peaking at **12 cells** (`11.6 h`) before `CPARP` reaches `2500.0` and clears the clone by **~23 h**.
- **`triStim`:** Cooperative BCR + TLR + non-canonical NIK stimulation sustains survival and cell-cycle entry, peaking at **16 cells** (`31.2 h`), with **Founders 5 and 7 reaching Generation 4** and surviving progeny persisting out to **~54 h**.

:::{admonition} In JupyterLab → Run Cells 26–27
:class: tip

Run **Cell 26** (`plotCellNums` with `yAxisPoints = :auto`) and **Cell 27** (`plotLineageTrees` on `triStim`). Confirm the `NoStim` (8), `BCRonly` (12), and `triStim` (16, Gen 4 for Founders 5 & 7) signatures in your figures.
:::

---

## Cells 28–29: Single-Cell Traces & Condition Overlays (`plotSpecies`, `compareCellNumbers`)

Cells 28 and 29 connect population-level expansion directly back to intracellular protein dynamics:

```julia
# Cell 28
species_panels = Plots.Plot[]
for sp in ["RelAnp50n", "cRelnp50n", "BclxL", "CPARP"]
    push!(species_panels, plotSpecies([sp], "triStim", joinpath("SSDoutputs", patient); show_plot=false))
end
plot(species_panels..., layout=(4, 1), size=(900, 880))

# Cell 29
p_cmp = compareCellNumbers(conditions, [:Blues, :Greens, :Reds])
```

- **Cell 28 (`plotSpecies` 4-panel in `triStim`):**
  - `RelAnp50n` spikes early, initiating `cMyc`, `CycD`, and `Bcl2` family transcription.
  - `cRelnp50n` rises more slowly and sustains late proliferation via `NIK` and `BCR/TLR` crosstalk.
  - `BclxL` stays elevated across dividing generations, suppressing mitochondrial outer membrane permeabilisation (MOMP).
  - `CPARP` stays near zero in healthy dividing cells until survival signals wane and individual cells abruptly trigger past `2500` nM (`fate = 2`).
- **Cell 29 (`compareCellNumbers`):** Overlays generation-stacked cumulative curves (`<= gen g`, translucent) alongside the bold total live cell trajectories for `NoStim` (`:Blues`), `BCRonly` (`:Greens`), and `triStim` (`:Reds`).

:::{admonition} In JupyterLab → Run Cells 28–29
:class: tip

Run **Cell 28** (`plotSpecies`) and **Cell 29** (`compareCellNumbers`) in `runMM_tutorial.ipynb` to inspect single-cell kinetics and generation-resolved overlays.
:::

---

## Next Steps: Tutorial 11 Perturbation Assignments (Cell 30)

Your multiscale BTNCAD simulation engine is now compiled, verified against baseline outputs, and saved in `SSDoutputs/test/`.

Confirm these checkpoints before proceeding:
- **`NoStim`:** 8-cell peak (`0.0 h`), apoptotic clearance by `~16 h`
- **`BCRonly`:** 12-cell peak (`11.6 h`), clearance by `~23 h`
- **`triStim`:** 16-cell peak (`31.2 h`), Founders 5 and 7 in Generation 4, survival out to `~54 h`

Continue to **[Tutorial 11: Perturbation Assignments & Patient Modelling (Cell 30)](../tutorial-11/01-assignments-stimuli-and-mutations.md)** to design experiments modifying stimuli (`TLRonly`, `NIKonly`, `bothStim`, `preCV`/`divCV`), lymphoma mutations (`MYD88 L265P`, `A20 KO`, `MYC+BCL2`, `MYC+BCL6`), targeted drugs (Venetoclax, IKKi, BTKi, Amgen16, Palbociclib), and real patient mutations from `patientData.csv`!
