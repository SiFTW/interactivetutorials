# 10.1 Cell Agents, Fate Callbacks & Steady-State Burn-In

<div class="mitchell-lab-target" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb" data-lab-label="Open runMM_tutorial.ipynb in JupyterLab"></div>

<button type="button" class="mitchell-btn mitchell-btn-primary mitchell-open-lab-inline" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb">Open runMM_tutorial.ipynb in JupyterLab ↗</button>

In **Tutorial 9**, you walked through **Cells 1–11** of `runMM_tutorial.ipynb`, seeing how the notebook loads packages, defines stimulus curves, merges the six biological modules (`TLR`, `BCR`, `NFkB-new`, `cellCycle`, `apoptosis-new`, `differentiation`) with `linking2023`, and generates the 281-species ODE code.

Now we enter **Cells 12–16**, where the **multiscale simulation engine** takes shape:
- **Cell 12:** Representing each B cell as a serializable `mutable struct cell`
- **Cell 13:** Detecting mitotic division and apoptosis with ODE `ContinuousCallback`s
- **Cell 14:** Writing population counts safely across worker threads with `ReentrantLock`
- **Cell 15:** Equilibrating each founder cell over a 24-hour resting steady state (`FBDF`)
- **Cell 16:** Creating cells and writing them to the `.jls` disk queue

Click **Present Slides** above to step through each cell slide by slide alongside **JupyterLab**.

---

## From Continuous ODEs to Branching Lineages

An ODE solver produces smooth concentration time series over continuous time, whereas B-cell clonal expansion consists of **discrete cellular events**:

1. **Birth & Steady State:** A founder cell begins with personalized kinetic parameters (`preCV = 0.11`) and equilibrates for 24 hours without stimulus or death ligand.
2. **Dynamic Racing:** Upon stimulation at $t = 0$, the cell integrates 281 coupled ODEs while continuous callback functions watch two downstream fate readouts:
   - **Proliferation (`Cdh1` & `Mass`):** Completing mitosis triggers **division (`fate = 1`)** and spawns daughter cells into the next generation.
   - **Apoptosis (`CPARP`):** Crossing the caspase cleavage threshold triggers **cell death (`fate = 2`)** and halts that branch.
3. **Persistence Across Threads:** Each cell carries its own state, lineage metadata, and solved `DataFrame` trajectory inside a disk-serialized Julia `struct`.

---

## Cell 12: Anatomy of `mutable struct cell`

Every virtual B cell—whether a Generation-1 founder or a Generation-4 daughter—is stored as an instance of `mutable struct cell`:

```julia
mutable struct cell
    generation::Int64
    ID::Int64
    motherCellID::Int64
    founderCellID::Int64
    ODEFile::String
    fate::Int64 # 0 = unknown, 1 = division, 2 = death
    tBirth::Float64
    tDeath::Float64
    solutionObject
    y0::Vector{Float64}
    yCoord::Float64
    leftDaughterID::Int64
    rightDaughterID::Int64
    parameterList
    parameterNameList::Vector{String}
    cellsRepresented::Int64
end
```

Notice the four logical groups of fields:
- **Lineage identity:** `generation` (`1..maxGens`), `ID` (unique atomic integer), `motherCellID` (parent `ID`, or own `ID` for founders), `founderCellID` (root founder `1..numCells`), `leftDaughterID`, `rightDaughterID`, and `yCoord` (vertical plotting coordinate for lineage trees).
- **Lifecycle & fate:** `tBirth` (birth time in minutes), `tDeath` (division, death, or horizon time), and `fate` (`0` = reached `maxTimeTC` alive / unresolved, `1` = divided, `2` = died by apoptosis).
- **Biochemical state & parameters:** `y0::Vector{Float64}` (281 initial species concentrations at birth), `parameterList`, `parameterNameList::Vector{String}`, and `ODEFile::String` (reserved path tag, `""` here).
- **Trajectory & symmetry weight:** `solutionObject` (holds the solved `DataFrame` trajectory) and `cellsRepresented::Int64` (statistical weight, doubling on symmetric division).

---

## Cell 12: Why Mutability & Untyped Slots Aid Disk Serialization

Look closely at the two fields in `mutable struct cell` without type annotations (`::Any` by default in Julia):

- **`solutionObject`:** Initialized to `nothing` (`Nothing`) when a cell is queued in `SSDoutputs/unprocessedCells/`, then replaced inside `runCell` with the `DataFrame` returned by `sol_to_dataframe`. Leaving `solutionObject` untyped allows one uniform `cell` struct to represent both **unsolved queued tasks** and **completed trajectories** (`Union{Nothing, DataFrame}` in practice) without defining separate structs.
- **`parameterList`:** Holds the cell's `Vector{Float64}` parameter vector while remaining compatible with mixed parameter representations used in cluster variants of BTNCAD.
- **Why `mutable struct`:** When a worker thread loads `cell_<ID>.jls`, solves its ODEs, and updates `fate`, `tDeath`, `solutionObject`, `leftDaughterID`, and `rightDaughterID` in place, Julia mutates the existing object cleanly before `Serialization.serialize` writes the updated struct to `SSDoutputs/processedCells/`.

:::{admonition} In JupyterLab → Run Cell 12
:class: tip

Run **Cell 12** (`mutable struct cell`) in `runMM_tutorial.ipynb`. Julia registers the composite type definition in `Main` with no output printed; subsequent cells will instantiate and serialize `cell` objects.
:::

---

## Cell 13: Biological Fate Callbacks (RB Switch & Mitotic Division)

Cell 13 defines `ContinuousCallback` functions that detect continuous threshold crossings during ODE integration and update discrete cell-cycle or fate switches:

```julia
function condition(cellcycle, t, integrator)
    numerator = cellcycle[indexOfRb] + cellcycle[indexOfE2FRb] + cellcycle[indexOfpE2FRb]
    denominator = max(numerator + cellcycle[indexOfHypoPRb], 1e-12)
    return (numerator / denominator) - 0.8
end
affect!(integrator)    = (integrator.u[indexOfSwitch] = 0)
affectNeg!(integrator) = (integrator.u[indexOfSwitch] = 1)

function conditionCdh(cellcycle, t, integrator)
    return cellcycle[indexOfCdh1] - 0.2
end
function affectCdh!(integrator)
    if integrator.u[indexOfMass] < 1.0
        integrator.uprev[indexOfNewSwitch] = 0
        integrator.u[indexOfNewSwitch] = 0
    else
        integrator.uprev[indexOfNewSwitch] = 1
        integrator.u[indexOfNewSwitch] = 1
        integrator.uprev[indexOfFateSwitch] = 1 # division
        integrator.u[indexOfFateSwitch] = 1
        terminate!(integrator)
    end
end
```

- **RB restriction-point switch (`cb`):** `condition` computes the fraction of non-hypophosphorylated RB (`max(..., 1e-12)` prevents division by zero if concentrations approach zero). Crossing `0.8` upward sets `r31switch = 0` (`affect!`); crossing `0.8` downward restores `r31switch = 1` (`affectNeg!`). *(Strict non-negativity clamping on all 281 species concentrations is enforced separately inside `_specializeModelFile!` via `max(y[i], 0.0)` and at daughter birth in `runCell`.)*
- **Mitotic division (`cb2`):** `Cdh1` begins G1 at `1.0`, drops below `0.2` through S/G2/M (ignored because `affect_neg!` is `nothing`), and rises back across `0.2` at mitotic exit. Because `cb2` passes `affectCdh!` for upward crossings, `affectCdh!` checks whether `Mass >= 1.0`: if ready to divide, it records `fateSwitch = 1` (`fate = 1`) and calls `terminate!(integrator)`.

---

## Cell 13: Apoptosis, Pre-Simulation & `getCallbackSets`

Two more callbacks complete the decision logic assembled by `getCallbackSets()`:

```julia
function conditionCPARP(species, t, integrator)
    return species[indexOfCPARP] - 2500.0
end
function affectCPARP!(integrator)
    integrator.uprev[indexOfFateSwitch] = 2 # death
    integrator.u[indexOfFateSwitch] = 2
    terminate!(integrator)
end

function affectCdhNoNewCells!(integrator)
    integrator.u[indexOfMass] = 0.5 * integrator.u[indexOfMass]
    integrator.u[indexOfGM] = 0.5 * integrator.u[indexOfGM]
    integrator.u[indexOfSwitch] = 1
    integrator.u[indexOfBcl2t] = 277.0; integrator.u[indexOfBclxLt] = 277.0; integrator.u[indexOfMcl1t] = 277.0
    integrator.u[indexOfCdh1] = 1.0
end

function getCallbackSets()
    cb  = ContinuousCallback(condition, affect!, affectNeg!, save_positions=(true, true))
    cb2 = ContinuousCallback(conditionCdh, affectCdh!, nothing, save_positions=(true, true))
    cb3 = ContinuousCallback(conditionCPARP, affectCPARP!, nothing, save_positions=(true, true))
    cb4 = ContinuousCallback(conditionCdh, affectCdhNoNewCells!, nothing, save_positions=(true, true))
    return CallbackSet(cb, cb2, cb3), CallbackSet(cb, cb3), CallbackSet(cb, cb4)
end
```

- **Apoptosis (`cb3`):** When Cleaved PARP (`CPARP`) crosses **`2500.0`** upward, `affectCPARP!` sets `fateSwitch = 2` and halts integration immediately.
- **Three callback bundles:**
  1. `cbs = CallbackSet(cb, cb2, cb3)` — active time-course cells with `generation < maxGens`.
  2. `cbNoDivision = CallbackSet(cb, cb3)` — terminal `generation >= maxGens` cells (division disabled, only apoptosis can fire).
  3. `cbSteadyState = CallbackSet(cb, cb4)` — 24 h burn-in (`affectCdhNoNewCells!` halves `Mass`/`GM` and resets `Cdh1` in place without spawning daughters).
- **Why `terminate!(integrator)` saves compute:** Halting the instant division or apoptosis occurs avoids wasting implicit solver steps over the remaining hours up to `maxTimeTC = 4320.0` min.

:::{admonition} In JupyterLab → Run Cell 13
:class: tip

Run **Cell 13** in `runMM_tutorial.ipynb` to define all callback conditions, `affect!` handlers, and `getCallbackSets()` (Jupyter prints `getCallbackSets (generic function with 1 method)`).
:::

---

## Cell 14: Thread-Safe Recording with `csv_lock` & `updatePlotToCSVNew`

As worker threads finish cells asynchronously, they all update the shared lineage table `treeArray` and append rows to `cellCounts.csv`. Directly building on **Tutorial 8.2**, Cell 14 protects these shared mutations with `ReentrantLock`:

```julia
if !@isdefined(csv_lock)
    csv_lock = ReentrantLock()
end

function updatePlotToCSVNew(founderID, gen, fateTime)
    lock(csv_lock) do
        global treeArray
        treeArray[founderID, gen] = fateTime
        treeArray[founderID, end] = gen
        cellsRepresented = 2^(gen - 1)
        startTime = gen == 1 ? 1.0 : treeArray[founderID, gen - 1]
        if startTime != fateTime
            maxT = Int64(round(maxTimeTC))
            toWriteCellCounts = zeros(1, maxT)
            t_start = clamp(Int64(round(startTime)), 1, maxT)
            t_end = clamp(Int64(round(maximum([fateTime - 1.0, startTime + 1.0]))), t_start, maxT)
            toWriteCellCounts[t_start:t_end] .= (1 * gen)
            toWriteCellCounts = repeat(toWriteCellCounts, cellsRepresented, 1)
            CSV.write("cellCounts.csv", DataFrame(toWriteCellCounts, :auto), writeheader=false, append=true, newline='\n')
        end
    end
end
```

- **Mutual exclusion:** `lock(csv_lock) do ... end` guarantees that only one thread at a time writes to `treeArray` or appends to `cellCounts.csv`, preventing interleaved byte streams and corrupted CSV rows (and `runAllConds` moves the completed `cellCounts.csv` into `SSDoutputs/<patient>/<condition>/`).
- **Generation-weighted time spans:** Each cell fills minutes `t_start:t_end` with its generation number `gen` (0 elsewhere) and repeats that row `2^(gen - 1)` times when symmetric division is active (`divCV = 0.0`).

:::{admonition} In JupyterLab → Run Cell 14
:class: tip

Run **Cell 14** in `runMM_tutorial.ipynb` to initialize `csv_lock` and define `updatePlotToCSVNew`. Confirm the cell executes without error before moving to the steady-state solver.
:::

---

## Cell 15: Problem Builder & Choosing a Stiff Solver (`FBDF`)

Cell 15 defines `generateProb`, `sol_to_dataframe`, and `findSSOfCell`. Look first at how the ODE problem is constructed and solved:

```julia
function generateProb(delay, y0, preSimTime, params)
    f = ODEFunction((du, u, p, t) -> Base.invokelatest(odeMultiscaleModelSS!, du, u, p, t))
    return ODEProblem(f, y0, (0.0, preSimTime), params)
end

function sol_to_dataframe(sol, symsSymbol)
    df = DataFrame(permutedims(reduce(hcat, sol.u)), symsSymbol)
    df[!, :timestamp] = collect(sol.t)
    return df
end
```

And inside `findSSOfCell`:
```julia
thisSol = solve(prob, FBDF(autodiff=AutoFiniteDiff()), callback=cbSteadyState, abstol=1e-5, reltol=1e-3)
```

- **Why `Base.invokelatest`?** Because `odeMultiscaleModelSS!` is `include`d dynamically inside `prepareForSim` (Cell 23), `Base.invokelatest` guarantees the ODE wrapper sees the newly compiled world age.
- **Why an implicit stiff solver (`FBDF`)?** BTNCAD couples **281 species** spanning fast enzymatic binding/caspase reactions (sub-second timescales) and slow protein synthesis/cell-cycle growth (hours). Explicit solvers like `Tsit5` would take vanishingly small steps to stay stable; `FBDF` (Fixed-leading-coefficient Backward Differentiation Formula) handles large stiff systems efficiently.
- **Why `autodiff=AutoFiniteDiff()`?** Computing forward-mode automatic differentiation (`ForwardDiff`) Jacobians over 281 coupled equations creates large dual-number compilation overhead and conflicts with `Float64`-typed evaluators (`_eval_tlr(t::Float64)`). Finite differences avoid that compilation blowup cleanly.

---

## Cell 15: The 24-Hour Steady-State Burn-In (`findSSOfCell`)

Before any external stimulus arrives at $t = 0$, every heterogeneous Generation-1 founder cell runs a **24-hour (`preSimTime = 1440 min`) resting pre-simulation**:

```julia
function findSSOfCell(InitConds, delay, preSimTime, distributeDict, paramVals, parameterNameList, ID)
    y0_ss = copy(InitConds)
    y0_ss[indexOfBcl2t] = 277.0; y0_ss[indexOfBclxLt] = 277.0; y0_ss[indexOfMcl1t] = 277.0
    y0_ss[indexOfLigand] = 0.0

    prob = generateProb(delay, y0_ss, preSimTime, paramVals)
    thisSol = solve(prob, FBDF(autodiff=AutoFiniteDiff()), callback=cbSteadyState, abstol=1e-5, reltol=1e-3)
    df = sol_to_dataframe(thisSol, symsSymbol)
    CSV.write("SSDoutputs/preSimPerCell/preSimCell-" * string(ID) * ".csv", df)

    initSol = copy(thisSol.u[end])
    initSol[indexOfCdh1] = 1.0; initSol[indexOfIRF4] = 0.0; initSol[indexOfAID] = 0.0
    initSol[indexOfBlimp1] = 0.0; initSol[indexOfPax5] = 1.0; initSol[indexOfBcl6] = 0.0
    initSol[indexOfCPARP] = 0.0; initSol[indexOfLigand] = ligandDose
    return initSol
end
```

- **Why every founder equilibrates first:** Because each founder draws its own heterogeneous synthesis/degradation rates (`preCV = 0.11`), starting every cell from the exact same generic `InitConds` at $t = 0$ would mix artificial relaxation transients with the biological ligand response. Integrating for 24 h with `L = 0.0` and clamped survival/differentiation transcripts (`fixSpecies.jl`) lets each cell reach its own resting NF-κB/IκB and proteome balance.
- **Clean launch state:** At the end of burn-in, `findSSOfCell` resets `Cdh1 = 1.0`, `Pax5 = 1.0`, `CPARP = 0.0`, and activates the basal death signal `L = ligandDose` (`1.0`).

:::{admonition} In JupyterLab → Run Cell 15
:class: tip

Run **Cell 15** in `runMM_tutorial.ipynb` to define `generateProb`, `sol_to_dataframe`, and `findSSOfCell`.
:::

---

## Cell 16: Spawning & Queuing Cells with `createCell`

`createCell` instantiates a `cell` struct for either a new founder (`gen == 1`) or a newly divided daughter (`gen > 1`) and writes it onto the disk queue:

```julia
function createCell(y0, gen, startTime, yCoord, hist, delay, founderCellID, odeFile, motherCellID, paramVals, parameterNameList, cellsRepresented)
    global nextFreeCellID
    ID = Threads.atomic_add!(nextFreeCellID, 1)
    fate = 0
    cell_y0 = copy(y0)
    if gen == 1
        cell_y0 = findSSOfCell(InitConds, delay, preSimTime, distributeDict, paramVals, parameterNameList, ID)
        df = DataFrame(hcat(cell_y0), :auto)
        CSV.write("SSDoutputs/initCondsPerCell/initConds-" * string(ID) * ".csv", df)
    end
    thisCell = cell(
        gen, ID, motherCellID, founderCellID, odeFile, fate, float(startTime), 0.0,
        nothing, cell_y0, Float64(yCoord), 0, 0, paramVals, parameterNameList, cellsRepresented,
    )
    unprocessedLocation = joinpath("SSDoutputs", "unprocessedCells")
    serialize(joinpath(unprocessedLocation, "cell_" * string(ID) * ".jls"), thisCell)
    return ID
end
```

- **Atomic IDs:** `Threads.atomic_add!(nextFreeCellID, 1)` guarantees thread-safe unique IDs even when multiple threads spawn daughters simultaneously.
- **Founders vs daughters:** Only `gen == 1` founders run `findSSOfCell`; daughters (`gen > 1`) skip steady-state burn-in and inherit their mother's end-of-cycle concentrations `y0` and `parameterList` (with `divCV = 0.0`, symmetric weighting passes exact parameters forward).
- **Disk queue persistence:** `Serialization.serialize` writes `SSDoutputs/unprocessedCells/cell_<ID>.jls`, decoupling cell creation from thread execution.

:::{admonition} In JupyterLab → Run Cell 16
:class: tip

Run **Cell 16** in `runMM_tutorial.ipynb` to define `createCell`.
:::

---

## Architecture Map: Disk Queue & Multithreading

Putting Cells 12–16 together reveals the full architecture of the BTNCAD agent queue before we inspect the execution loops in **Chapter 10.2**:

![BTNCAD Disk Queue & Multithreading Architecture](../images/btncad-queue-threading.svg)

- **Self-contained units:** Each `.jls` file holds a single `mutable struct cell` with its own `y0`, `parameterList`, and lineage metadata.
- **Bounded memory:** Completed trajectories move to `SSDoutputs/processedCells/` while pending cells wait on disk in `SSDoutputs/unprocessedCells/`.
- **Next up in [10.2 Parallel Simulation Engine, First Run & Interpreting Outputs](02-parallel-engine-running-and-plotting.md):** Walk through **Cells 17–29**, run the 3-condition baseline (`NoStim`, `BCRonly`, `triStim`), and interpret the resulting expansion, lineage, and single-cell plots.
