# 11.2 Targeted Drugs & Independent Patient Modelling (Cell 30)

<div class="mitchell-lab-target" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb" data-lab-label="Open runMM_tutorial.ipynb in JupyterLab"></div>

In **Chapter 11.1**, you established how microenvironmental signals (`triStim`) and oncogenic lesions (`MYC + BCL2` Double-Hit Lymphoma, `TNFAIP3` / A20 loss) sustain clonal B-cell expansion in **Cell 30**. Now we ask the translational question: **how do we target those pathways pharmacologically—and how do we build a virtual avatar from an individual DLBCL patient's clinical sequencing profile?**

In this final chapter, you will simulate targeted inhibitors and drug resistance (**Assignment 3**), translate legacy `muts2ParamsNEW.csv` parameter names into BTNCAD's 6-module architecture, and model real DLBCL patients from `patientData.csv` (**Assignment 4**). Click **Present Slides** above to step through each slide alongside **JupyterLab**.

<button type="button" class="mitchell-btn mitchell-btn-primary mitchell-open-lab-inline" data-lab-path="multiscale_btncad/runMM_tutorial.ipynb">Open runMM_tutorial.ipynb in JupyterLab ↗</button>

---

## Mechanistic Target Matching in BTNCAD

In a mechanistic ODE model, a targeted therapy does not apply an arbitrary "kill percentage." Instead, each drug suppresses or accelerates the exact biochemical rate constant corresponding to its molecular target—meaning drug efficacy emerges directly from the patient's pathway wiring and microenvironmental context.

All drug perturbations below use verified identifiers from `combinedModelDefinitionFiles/parameters.csv` and **Cell 30** of `runMM_tutorial.ipynb`:

| Drug / Class | Verified BTNCAD Parameter(s) | Baseline | Perturbation | Mechanistic Effect in ODEs |
| :--- | :--- | :--- | :--- | :--- |
| **Venetoclax** (BCL2i) | `k1_121_IC-apoptosis-new` | `1.0` | `0.2` | Suppresses `Bcl2t -> Bcl2` protein synthesis by 80% |
| **A1331852** (BCL-xLi) | `k1_117_IC-apoptosis-new` | `1.0` | `0.2` | Suppresses `Bclxlt -> BclxL` synthesis by 80% |
| **S63845** (MCL1i) | `k1_125_IC-apoptosis-new` | `1.0` | `0.2` | Suppresses `Mcl1t -> Mcl1` synthesis by 80% |
| **IKK inhibitor** (IKKi) | `k1_IKKdeactivation-linking` / `k1_IKKKmediatedIKKactivation-TLR` | `0.9` (`linking`) / `1000` (`TLR`) | `10.0` / `0.1` | Accelerates `IKK_on -> IKK_off` deactivation 10× and damps TAK1 activation of IKK, shutting down canonical NF-κB |
| **BTK inhibitor** (Ibrutinib) | `k1_CpS-BCR`, `k1_CpBS-BCR`, `k1_CpMS-BCR`, `k1_CpBMS-BCR` | `7.0`, `20.0`, `17.0`, `1.0` | All `0.1` | Blocks BCR-mediated CBM phosphorylation; leaves `TLR`/`MYD88` and `NIK` active |
| **NIK inhibitor** (Amgen16) | `k1_NIKSynth-NFkB-new` | `0.042` | `0.1` | Reduces non-canonical NIK synthesis, limiting `p100` processing and `IkBd` loss |
| **CDK4/6i** (Palbociclib) | `k1_cycDExp-linking` | `0.003` | `0.2` | Suppresses NF-κB-driven `Cycdt` transcription, slowing G1/S entry |

:::{admonition} Why BH3 Mimetics Use `0.2` Instead of `10.0`
:class: note

In `moduleDefinitionFiles/apoptosis-new/reactions.csv`, `k1_121_IC-apoptosis-new` (`Bcl2t -> Bcl2`), `k1_117_IC-apoptosis-new` (`Bclxlt -> BclxL`), and `k1_125_IC-apoptosis-new` (`Mcl1t -> Mcl1`) are **protein synthesis rate constants** (each with baseline `1.0`), not drug concentrations. Lowering `k1_121_IC-apoptosis-new` to `0.2` reduces active BCL2 production by 80% (matching Venetoclax target engagement), whereas raising it above `1.0` would artificially overproduce BCL2!
:::

---

## Why Microenvironmental NF-κB Drives BH3-Mimetic & BTKi Resistance

Look at how `linking2023` wires NF-κB into the apoptosis network (`moduleDefinitionFiles/linking2023/reactions.csv`):

- Nuclear `RelAnp50n`, `cRelnp50n`, and `IKK_on` co-induce **all three** anti-apoptotic transcripts simultaneously: **`Bcl2t`**, **`Bclxlt`**, and **`Mcl1t`** (all governed by `k1_bcl2Exp-linking`).
- Under `triStim`, activated B-cells therefore build high reserves of **`BclxL`** and **`Mcl1`** alongside `Bcl2`.

That network redundancy produces two classic clinical resistance patterns:
1. **Partial resistance to single-agent Venetoclax:** Inhibiting `BCL2` alone (`k1_121_IC-apoptosis-new = 0.2`) leaves NF-κB-induced `BclxL` and `Mcl1` intact to sequester pro-apoptotic `tBidm`, `mBim`, `mPuma`, `aBax`, and `aBak`—blunting or delaying `CPARP` cleavage even in Double-Hit Lymphoma (`triStim_DHL`).
2. **Microenvironmental bypass of BTK inhibition (`BTKi`):** Blocking BCR → CBM phosphorylation (`k1_CpS-BCR`, `k1_CpBS-BCR`, `k1_CpMS-BCR`, `k1_CpBMS-BCR` set to `0.1`) leaves `tlrSignalTC` (`MYD88 -> TRAF6 -> TAK1 -> IKK_on`) and `nikSignalTC` (`NIK -> p52/IkBd`) untouched, rescuing NF-κB survival through parallel lymph-node signals.
3. **Synergistic combination therapy (`Venetoclax + IKKi`):** Suppressing canonical IKK (`k1_IKKdeactivation-linking = 10.0`, `k1_IKKKmediatedIKKactivation-TLR = 0.1`) shuts down NF-κB-driven `BclxL`, `Mcl1`, `cMyc`, and `cycD` transcription upstream, eliminating the `BclxL` buffer so Venetoclax collapses the clone.

---

## Assignment 3: Targeted Drugs & Synergy on `triStim_DHL`

**Your Task in Cell 30:**
Using `patient = "assign3_drugs"`, compare five conditions on the **Double-Hit Lymphoma (`triStim_DHL`)** background (`["k1_mycTsl-linking", "k1_bcl2Exp-linking", "k1_MYD88SELFACTIVATION-TLR"] => [2.0, 2.0, 0.0]`) under `triStim`:

1. **`DHL_vehicle`:** Double-Hit baseline without drugs.
2. **`DHL_Venetoclax`:** Add `"k1_121_IC-apoptosis-new" => 0.2`.
3. **`DHL_IKKi`:** Add `"k1_IKKdeactivation-linking" => 10.0` and `"k1_IKKKmediatedIKKactivation-TLR" => 0.1`.
4. **`DHL_Ven_IKKi` (Combination):** Venetoclax + IKKi together.
5. **`DHL_BTKi` (Microenvironment Bypass Control):** Add `"k1_CpS-BCR" => 0.1`, `"k1_CpBS-BCR" => 0.1`, `"k1_CpMS-BCR" => 0.1`, `"k1_CpBMS-BCR" => 0.1`.

Inspect `plotCellNums`, `compareCellNumbers`, and `plotSpecies` for `BclxL` and `CPARP` across `DHL_vehicle`, `DHL_Venetoclax`, and `DHL_Ven_IKKi`. What changes in `BclxL` and `CPARP` explain why the combination outperforms either single agent?

---

## Assignment 3: Worked Solution & Mechanistic Diagnostics (Cell 30)

Run the template below in **Cell 30** (~60–90 seconds on 2 CPU threads) and inspect the 2×2 `BclxL` / `CPARP` diagnostic panel alongside `compareCellNumbers`.

:::{admonition} Worked Example & Expected Result (Paste into Cell 30)
:class: dropdown note

```julia
# === Assignment 3: Targeted Drugs & Combination Synergy on DHL (Cell 30) ===
patient = "assign3_drugs"

conditions = String[]
paramsToChange = Vector{String}[]
modifyAmount = Vector{Float64}[]
BCRSSArray = Function[]; BCRTCArray = Function[]
TLRSSArray = Function[]; TLRTCArray = Function[]
NIKSSArray = Function[]; NIKTCArray = Function[]

dhl_p = ["k1_mycTsl-linking", "k1_bcl2Exp-linking", "k1_MYD88SELFACTIVATION-TLR"]
dhl_v = [2.0, 2.0, 0.0]

drug_specs = [
    ("DHL_vehicle",    String[], Float64[]),
    ("DHL_Venetoclax", ["k1_121_IC-apoptosis-new"], [0.2]),
    ("DHL_IKKi",       ["k1_IKKdeactivation-linking", "k1_IKKKmediatedIKKactivation-TLR"], [10.0, 0.1]),
    ("DHL_Ven_IKKi",   ["k1_121_IC-apoptosis-new", "k1_IKKdeactivation-linking", "k1_IKKKmediatedIKKactivation-TLR"], [0.2, 10.0, 0.1]),
    ("DHL_BTKi",       ["k1_CpS-BCR", "k1_CpBS-BCR", "k1_CpMS-BCR", "k1_CpBMS-BCR"], [0.1, 0.1, 0.1, 0.1]),
]

for (cname, dp, dv) in drug_specs
    push!(conditions, cname)
    push!(paramsToChange, vcat(dhl_p, dp))
    push!(modifyAmount, vcat(dhl_v, dv))
    push!(BCRSSArray, bcrSignalSS); push!(BCRTCArray, bcrSignalTC)
    push!(TLRSSArray, tlrSignalSS); push!(TLRTCArray, tlrSignalTC)
    push!(NIKSSArray, nikSignalSS); push!(NIKTCArray, nikSignalTC)
end

prepareForSim(patient, conditions, paramsToChange, modifyAmount)
runAllConds(conditions, paramVals, parameterNameList,
            BCRSSArray, TLRSSArray, NIKSSArray, BCRTCArray, TLRTCArray, NIKTCArray)

plotCellNums(patient, :linear, :auto, palette(:seaborn_colorblind))
compareCellNumbers(conditions, [:Greys, :Blues, :Oranges, :Reds, :Purples])

# Mechanistic verification: BclxL buffering vs CPARP apoptotic commitment
p_mech = plot(
    plotSpecies(["BclxL"], "DHL_Venetoclax", joinpath("SSDoutputs", patient); show_plot=false),
    plotSpecies(["BclxL"], "DHL_Ven_IKKi",   joinpath("SSDoutputs", patient); show_plot=false),
    plotSpecies(["CPARP"], "DHL_Venetoclax", joinpath("SSDoutputs", patient); show_plot=false),
    plotSpecies(["CPARP"], "DHL_Ven_IKKi",   joinpath("SSDoutputs", patient); show_plot=false),
    layout=(2, 2), size=(920, 560),
)
display(p_mech)
```

**Expected Observations:**
- **`DHL_Venetoclax`:** Reduces cell expansion relative to `DHL_vehicle` by removing BCL2 protection, yet `plotSpecies(["BclxL"], ...)` reveals persistent NF-κB-driven `BclxL` that buffers MOMP and allows surviving cells to persist.
- **`DHL_BTKi`:** Blocks BCR signalling, yet `tlrSignalTC` and `nikSignalTC` continue driving `IKK_on` and `NIK` survival under `triStim` (classic microenvironmental bypass).
- **`DHL_IKKi`:** Strongly lowers `IKK_on`-dependent `cMyct`/`Cycdt` and `Bclxlt`/`Mcl1t`, slowing growth, though amplified `BCL2` (`k1_bcl2Exp-linking = 2.0`) still provides residual basal protection.
- **`DHL_Ven_IKKi`:** Eliminates **both** `BCL2` translation and NF-κB-induced `BclxL`/`Mcl1` + proliferation simultaneously; `BclxL` drops steeply and `CPARP` crosses `2500.0` rapidly across founders, collapsing the Double-Hit clone. *(Optional check: compare `DHL_Venetoclax + A1331852` using `"k1_117_IC-apoptosis-new" => 0.2` to confirm directly that `BclxL` was buffering Venetoclax!)*
:::

---

## Translating `muts2ParamsNEW.csv` into BTNCAD Parameter Names

In **Tutorial 7**, you mapped real DLBCL patient mutations from `patientData.csv` into the 5-module Norris *et al.* model using `muts2ParamsNEW.csv`. Those exact CSV files ship inside `multiscale_btncad/`—but before applying them in Cell 30, you must account for **structural upgrades** between Norris *et al.* (193 species) and **BTNCAD** (281 species).

Running a Norris-era parameter name that no longer exists causes `runAllConds` to raise `Parameter <name> not found in parameterNameList`. Here is the complete, verified translation across all **21 parameters** in `muts2ParamsNEW.csv`:

| Norris *et al.* (`muts2ParamsNEW.csv`) | BTNCAD Equivalent (`parameters.csv`) | Affected Genes / Notes |
| :--- | :--- | :--- |
| `k1_mycTsl-linking`, `k1_bcl2Exp-linking`, `basal_cRelSynth-linking`, `k1_s_IRF4-linking` | **Identical** (`-linking`) | `MYC`, `BCL2`, `MCL1`, `TP53`, `REL`, `IRF4`, `IRF8` |
| `k1_s_Bcl6-differentiation`, `k1_s_Blimp1-differentiation`, `k1_e_pax5-differentiation` | **Identical** (`-differentiation`) | `BCL6`, `PRDM1`, `PAX5` |
| `k1_26-cellCycle`, `k2_5-cellCycle`, `k1_3a-cellCycle`, `k2_1a-cellCycle`, `k3_7-cellCycle` | **Identical** (`-cellCycle`) | `RB1`/`CDKN2A` (`k1_26`), `CDKN1B`/p27 (`k2_5`), `CDH1` (`k1_3a`), `CCNB1` (`k2_1a`), `CCNE1` (`k3_7`) |
| `kmax_IkBaSynth-NFkB`, `kmax_IkBeSynth-NFkB`, `k1_tIkBb-NFkB` | **`-NFkB` → `-NFkB-new`** (`kmax_IkBaSynth-NFkB-new`, `kmax_IkBeSynth-NFkB-new`, `k1_tIkBb-NFkB-new`) | `NFKBIA`, `NFKBIE`, `NFKBIB` |
| `k1_81-apoptosis`, `k1_101-apoptosis`, `k1_108-apoptosis`, `k1_113-apoptosis` | **`*_old-apoptosis-new`** (`k1_81_old-apoptosis-new`, `k1_101_old-apoptosis-new`, `k1_108_old-apoptosis-new`, `k1_113_old-apoptosis-new`) | `BAD` (`Bid` surrogate in `apoptosis-new`), `CASP3`, `PARP1`, `CYCS` |
| `k1_86-apoptosis` | **`k1_153_IC-apoptosis-new`** *(replaces unused `k1_86_old`)* | `BAX` synthesis (`'' -> Bax` in `apoptosis-new/reactions.csv`, baseline `22016.4`) |
| `k2_scalingNumber-NFkB` | **Does NOT exist in BTNCAD** → replaced by explicit `TLR`, `BCR`, and `linking` receptor nodes | `MYD88` (`L265P/S243N/M232T` → `k1_MYD88SELFACTIVATION-TLR = 1.0`; `AMP` → `k1_MYD88activationbyTLR4-TLR = 1.5`), `CD79B` / `CARD11` / `BCL10` (`k1_CpS-BCR`, `k1_CpBS-BCR`, `k1_CpMS-BCR`, `k1_CpBMS-BCR` = `1.5`), `TNFAIP3` (`k1_A20mRNAExpression-linking`, `k1_A20mRNANFkBDep-linking` = `0.0` or `0.5`) |

*(Note: in `linking2023/reactions.csv`, `k1_bcl2Exp-linking` co-regulates `Bcl2t`, `Bclxlt`, and `Mcl1t` transcription—so mapping `MCL1:AMP` via `muts2ParamsNEW.csv` elevates all three transcripts upstream, whereas testing a selective MCL1-specific effect uses `k1_125_IC-apoptosis-new`.)*

---

## How to Translate an Unseen Drug or Mutation from BTNCAD CSVs

When a real clinical question mentions a gene or compound not pre-listed above, follow this four-step CSV check inside JupyterLab:

1. **Locate the species & module:** Search `combinedModelDefinitionFiles/variableNames.jl` or `moduleDefinitionFiles/*/reactions.csv` for the target protein (e.g., `Bax`, `BclxL`, `IKK_on`, `cycD`, `Blimp1`).
2. **Read the reaction's rate-law column (`reactions.csv` + `rateLaws.csv`):** Identify the exact rate constant suffixing the module folder name (e.g., `,Bax,Exp 2 param,,k1_153_IC k2_eps_IC` in `apoptosis-new` → `k1_153_IC-apoptosis-new`).
3. **Determine sign & direction:** If the parameter catalyses **synthesis or activation** (`-> Bax`, `Bcl2t -> Bcl2`), suppress with **`< 1.0`** (`0.2` for an inhibitor) and amplify with **`> 1.0`** (`1.5–2.0`). If it drives **deactivation or degradation** (`IKK_on -> IKK_off`, `k1_IKKdeactivation-linking`), accelerate inhibition with **`> 1.0`** (`10.0`). For **transcriptional repression IC50s** (`Const Exp one rep`), remember raising vs lowering the threshold acts in reverse.
4. **Check `parameters.csv` defaults before overriding:** Never omit baseline-active flags like `k1_MYD88SELFACTIVATION-TLR` (`= 1` in `TLR/parameters.csv`), which must be explicitly set to `0.0` in non-`MYD88`-mutant conditions.

---

## Case Studies from `patientData.csv`: Three Real DLBCL Genotypes

Let's inspect three real DLBCL patients verified directly from `tutorials/multiscale_btncad/patientData.csv` and translate every alteration into exact BTNCAD perturbations:

1. **`DLBCL-RICOVER_1219` (TLR-driven `MYD88` + `BCL2`):**
   - `BCL2:AMP` (`CNA`) → `k1_bcl2Exp-linking => 1.5`
   - `MYD88:L265P` (`MISSENSE`) → `k1_MYD88SELFACTIVATION-TLR => 1.0` *(vs `0.0` in WT)*
   - **Therapeutic hypothesis:** `MYD88 L265P` drives constitutive `TRAF6 -> TAK1 -> IKK_on` inside the **TLR** module independently of BCR (`CD79B`/`BTK`). Therefore, **BTKi alone** leaves `MYD88 L265P` NF-κB active, whereas **IKKi** + **Venetoclax** directly target both active drivers.

2. **`DLBCL-RICOVER_1293` (Differentiation + Cell-Cycle + `BCL2`):**
   - `BCL2:AMP` (`CNA`) → `k1_bcl2Exp-linking => 1.5`
   - `PRDM1:HETLOSS` (`CNA`) → `k1_s_Blimp1-differentiation => 0.5` *(weakens Blimp-1 repression of `tcRel` and germinal-centre identity)*
   - `CDKN1B:HETLOSS` (`CNA`) → `k2_5-cellCycle => 0.5` *(halves p27 synthesis `, -> p27`, accelerating G1/S cyclin–CDK2 progression; remember `k1_26-cellCycle` is `RB1`–E2F binding, while `k2_5-cellCycle` is `CDKN1B`/p27 synthesis!)*
   - **MYD88-WT check:** Remember to include `k1_MYD88SELFACTIVATION-TLR => 0.0` so WT MYD88 remains inactive!

3. **`DLBCL-RICOVER_685` (MCD / My-T-BCR Co-Mutated Genotype):**
   - `PRDM1:HETLOSS` (`CNA`) → `k1_s_Blimp1-differentiation => 0.5`
   - `CDKN1B:HETLOSS` (`CNA`) → `k2_5-cellCycle => 0.5`
   - `MYD88:L265P` (`MISSENSE`) → `k1_MYD88SELFACTIVATION-TLR => 1.0`
   - `CD79B:Y197C` (`MISSENSE`) → `k1_CpS-BCR => 1.5`, `k1_CpBS-BCR => 1.5`, `k1_CpMS-BCR => 1.5`, `k1_CpBMS-BCR => 1.5`
   - **Therapeutic hypothesis:** Chronic `CD79B` + `MYD88` co-signalling creates dual upstream NF-κB input. **BTKi** suppresses the `CD79B`/BCR arm, yielding partial damping, while **IKKi** blocks the convergent downstream `IKK_on` hub fed by both receptors.

---

## Assignment 4: Patient Cohort & Personalised Therapy Prediction

**Your Task in Cell 30:**
1. Load `patientData.csv` and `muts2ParamsNEW.csv` in Julia (`DataFrame(CSV.File(...))`) and verify the rows for `DLBCL-RICOVER_1219`, `DLBCL-RICOVER_1293`, and `DLBCL-RICOVER_685`. *(Note: some clinical tables list identical missense calls multiple times for separate alleles/transcripts—use `unique` on `(GENE, ALTERATION, TYPE)` so a mutation is applied once.)*
2. Under `triStim`, simulate `WT`, `RICOVER_1219`, `RICOVER_1293`, and `RICOVER_685` together in `patient = "assign4_patients"`.
3. Next, pit `RICOVER_1219` and `RICOVER_685` against **BTKi** (`k1_CpS-BCR`, `k1_CpBS-BCR`, `k1_CpMS-BCR`, `k1_CpBMS-BCR = 0.1`) vs **IKKi** (`k1_IKKdeactivation-linking = 10.0`, `k1_IKKKmediatedIKKactivation-TLR = 0.1`) vs **Venetoclax + IKKi** in `patient = "assign4_patient_drugs"`.
4. Compare `compareCellNumbers` and explain mechanistically why each patient responds differently to BTKi vs IKKi + Venetoclax.

---

## Assignment 4: Automated Patient Mapper (`translate_patient_to_btncad`)

The helper function `translate_patient_to_btncad` reads `patientData.csv`, deduplicates repeated entries, applies every rule from the `muts2ParamsNEW.csv` translation table (`k1_MYD88SELFACTIVATION-TLR => 0.0` baseline, `CARD11`/`BCL10` CBM mapping, `k1_86-apoptosis` → `k1_153_IC-apoptosis-new`), and warns whenever an alteration has no active parameter mapping.

```julia
# === Assignment 4 Helper: Patient Mapper (paste into Cell 30) ===
patient_df = DataFrame(CSV.File("patientData.csv"))
m2p_df     = DataFrame(CSV.File("muts2ParamsNEW.csv"))

function translate_patient_to_btncad(pid::String, p_df::DataFrame, map_df::DataFrame)
    rows = filter(r -> !ismissing(r.PATIENT) && r.PATIENT == pid && !ismissing(r.GENE), p_df)
    seen = Set{Tuple{String, String, String}}()
    p_mods = Dict{String, Float64}("k1_MYD88SELFACTIVATION-TLR" => 0.0) # WT default!

    for r in eachrow(rows)
        key = (String(r.GENE), ismissing(r.ALTERATION) ? "" : String(r.ALTERATION),
               ismissing(r.TYPE) ? "" : String(r.TYPE))
        key in seen && continue
        push!(seen, key)
        gene, alt, mtype = key

        hits = filter(m -> !ismissing(m.GENE) && m.GENE == gene &&
                           m.ALTERATION == alt && m.TYPE == mtype && m.PARAMETER != "0", map_df)
        if isempty(hits)
            println("Note [$pid]: no active parameter mapping for $gene:$alt ($mtype); skipped.")
            continue
        end

        for h in eachrow(hits)
            raw_p = String(h.PARAMETER)
            amt   = Float64(h.AMOUNT)
            if raw_p == "k2_scalingNumber-NFkB"
                if gene == "MYD88" && alt in ("L265P", "S243N", "M232T")
                    p_mods["k1_MYD88SELFACTIVATION-TLR"] = 1.0
                elseif gene == "MYD88"
                    p_mods["k1_MYD88activationbyTLR4-TLR"] = get(p_mods, "k1_MYD88activationbyTLR4-TLR", 1.0) * amt
                elseif gene in ("CD79B", "CARD11", "BCL10")
                    for cp in ("k1_CpS-BCR", "k1_CpBS-BCR", "k1_CpMS-BCR", "k1_CpBMS-BCR")
                        p_mods[cp] = get(p_mods, cp, 1.0) * amt
                    end
                elseif gene == "TNFAIP3"
                    p_mods["k1_A20mRNAExpression-linking"] = 0.0
                    p_mods["k1_A20mRNANFkBDep-linking"]    = 0.0
                else
                    println("Warning [$pid]: unhandled k2_scalingNumber-NFkB gene $gene:$alt; inspect CSVs manually.")
                end
            elseif raw_p == "k1_86-apoptosis"
                p_mods["k1_153_IC-apoptosis-new"] = get(p_mods, "k1_153_IC-apoptosis-new", 1.0) * amt
            elseif endswith(raw_p, "-NFkB")
                bt_p = replace(raw_p, "-NFkB" => "-NFkB-new")
                p_mods[bt_p] = get(p_mods, bt_p, 1.0) * amt
            elseif endswith(raw_p, "-apoptosis")
                bt_p = replace(raw_p, "-apoptosis" => "_old-apoptosis-new")
                p_mods[bt_p] = get(p_mods, bt_p, 1.0) * amt
            else
                p_mods[raw_p] = get(p_mods, raw_p, 1.0) * amt
            end
        end
    end
    return collect(keys(p_mods)), Float64[p_mods[k] for k in keys(p_mods)]
end
```

---

## Assignment 4: Cohort & Drug Panel Execution (Cell 30)

With `translate_patient_to_btncad` defined above in **Cell 30**, run the cohort comparison (`assign4_patients`) and personalised therapy screen (`assign4_patient_drugs`) below.

:::{admonition} Worked Example & Expected Result (Paste Below Mapper in Cell 30)
:class: dropdown note

```julia
# Inspect translated genotypes for all 3 patients
for pid in ("DLBCL-RICOVER_1219", "DLBCL-RICOVER_1293", "DLBCL-RICOVER_685")
    pn, pv = translate_patient_to_btncad(pid, patient_df, m2p_df)
    println(pid, " => ", collect(zip(pn, pv)))
end

# Part A: Cohort comparison under triStim
patient = "assign4_patients"
conditions = String[]; paramsToChange = Vector{String}[]; modifyAmount = Vector{Float64}[]
BCRSSArray = Function[]; BCRTCArray = Function[]
TLRSSArray = Function[]; TLRTCArray = Function[]
NIKSSArray = Function[]; NIKTCArray = Function[]

push!(conditions, "WT")
push!(paramsToChange, ["k1_MYD88SELFACTIVATION-TLR"]); push!(modifyAmount, [0.0])
push!(BCRSSArray, bcrSignalSS); push!(BCRTCArray, bcrSignalTC)
push!(TLRSSArray, tlrSignalSS); push!(TLRTCArray, tlrSignalTC)
push!(NIKSSArray, nikSignalSS); push!(NIKTCArray, nikSignalTC)

for (label, pid) in [("RICOVER_1219", "DLBCL-RICOVER_1219"),
                     ("RICOVER_1293", "DLBCL-RICOVER_1293"),
                     ("RICOVER_685",  "DLBCL-RICOVER_685")]
    pn, pv = translate_patient_to_btncad(pid, patient_df, m2p_df)
    push!(conditions, label)
    push!(paramsToChange, pn); push!(modifyAmount, pv)
    push!(BCRSSArray, bcrSignalSS); push!(BCRTCArray, bcrSignalTC)
    push!(TLRSSArray, tlrSignalSS); push!(TLRTCArray, tlrSignalTC)
    push!(NIKSSArray, nikSignalSS); push!(NIKTCArray, nikSignalTC)
end

prepareForSim(patient, conditions, paramsToChange, modifyAmount)
runAllConds(conditions, paramVals, parameterNameList,
            BCRSSArray, TLRSSArray, NIKSSArray, BCRTCArray, TLRTCArray, NIKTCArray)
compareCellNumbers(conditions, [:Greys, :Blues, :Oranges, :Reds])

# Part B: Drug matching on RICOVER_1219 vs RICOVER_685
patient = "assign4_patient_drugs"
conditions = String[]; paramsToChange = Vector{String}[]; modifyAmount = Vector{Float64}[]
BCRSSArray = Function[]; BCRTCArray = Function[]
TLRSSArray = Function[]; TLRTCArray = Function[]
NIKSSArray = Function[]; NIKTCArray = Function[]

pn_1219, pv_1219 = translate_patient_to_btncad("DLBCL-RICOVER_1219", patient_df, m2p_df)
pn_685,  pv_685  = translate_patient_to_btncad("DLBCL-RICOVER_685",  patient_df, m2p_df)

btki_p = ["k1_CpS-BCR", "k1_CpBS-BCR", "k1_CpMS-BCR", "k1_CpBMS-BCR"]
btki_v = [0.1, 0.1, 0.1, 0.1]
ikki_ven_p = ["k1_IKKdeactivation-linking", "k1_IKKKmediatedIKKactivation-TLR", "k1_121_IC-apoptosis-new"]
ikki_ven_v = [10.0, 0.1, 0.2]

drug_panel = [
    ("1219_untreated", pn_1219, pv_1219),
    ("1219_BTKi",      vcat(pn_1219, btki_p),     vcat(pv_1219, btki_v)),
    ("1219_IKKi_Ven",  vcat(pn_1219, ikki_ven_p), vcat(pv_1219, ikki_ven_v)),
    ("685_untreated",  pn_685,  pv_685),
    ("685_BTKi",       vcat(pn_685, btki_p),      vcat(pv_685, btki_v)),
    ("685_IKKi_Ven",   vcat(pn_685, ikki_ven_p),  vcat(pv_685, ikki_ven_v)),
]

for (cname, pn, pv) in drug_panel
    push!(conditions, cname)
    push!(paramsToChange, pn); push!(modifyAmount, pv)
    push!(BCRSSArray, bcrSignalSS); push!(BCRTCArray, bcrSignalTC)
    push!(TLRSSArray, tlrSignalSS); push!(TLRTCArray, tlrSignalTC)
    push!(NIKSSArray, nikSignalSS); push!(NIKTCArray, nikSignalTC)
end

prepareForSim(patient, conditions, paramsToChange, modifyAmount)
runAllConds(conditions, paramVals, parameterNameList,
            BCRSSArray, TLRSSArray, NIKSSArray, BCRTCArray, TLRTCArray, NIKTCArray)

compareCellNumbers(["1219_untreated", "1219_BTKi", "1219_IKKi_Ven"], [:Greys, :Blues, :Reds])
compareCellNumbers(["685_untreated",  "685_BTKi",  "685_IKKi_Ven"],  [:Greys, :Blues, :Reds])
```

**Expected Result & Clinical Interpretation:**
- **`DLBCL-RICOVER_1219` (`BCL2:AMP` + `MYD88:L265P`):** Adding `BTKi` has minimal effect on clonal expansion because `MYD88 L265P` activates `IKK_on` through the TLR pathway downstream of BCR. Pairing `IKKi + Venetoclax` removes both the `MYD88`-driven NF-κB boost and `BCL2` overexpression, sharply collapsing expansion.
- **`DLBCL-RICOVER_1293` (`BCL2:AMP` + `PRDM1:HETLOSS` + `CDKN1B:HETLOSS`):** Shows accelerated G1/S progression (`CDKN1B` p27 reduction via `k2_5-cellCycle`) combined with stronger `cRel` maintenance (`PRDM1` reduction) and `BCL2` survival even without a receptor mutation.
- **`DLBCL-RICOVER_685` (`MYD88:L265P` + `CD79B:Y197C` + `PRDM1` + `CDKN1B`):** `BTKi` produces partial reduction by shutting down the hyperactive `CD79B` BCR input, yet `MYD88 L265P` sustains residual NF-κB drive—whereas convergent `IKKi` (paired with `Venetoclax`) blocks both upstream inputs together.
:::

---

## Extension: Test Your Own Patient + Drug Hypothesis

Ready to design a simulation from scratch without starter code? Pick an unseen patient from `patientData.csv` (for example, filter for **`CARD11`** or **`BCL10`** mutants, or inspect **`DLBCL-RICOVER_401`** which carries `MCL1:AMP` alongside unmapped variants):

1. Inspect their alterations with `filter(r -> r.PATIENT == "DLBCL-RICOVER_401", patient_df)` and note which calls `translate_patient_to_btncad` maps vs warns about.
2. Check whether an MCL1-selective inhibitor (`k1_125_IC-apoptosis-new => 0.2`) or combination NF-κB + BH3 inhibition restores `CPARP > 2500.0` in `plotSpecies`.
3. Formulate a written biological hypothesis first, run your Cell 30 comparison against `WT` and `untreated`, and check `BclxL` / `Mcl1` / `CPARP` traces to test whether your hypothesis holds.

---

## Scaling Up: From Classroom Runs to Publication-Grade Simulations

Everything you ran in **Cell 30** used `numCells = 8`, `maxGens = 4`, `divCV = 0.0`, and `SaveAllCells = true` so experiments finished in ~45–90 seconds inside a 2 GB browser container. When transitioning a validated hypothesis to a multi-core workstation or research cluster:

1. **Population sampling (`Cell 2`):** Increase `numCells = 8` → `100` (or `200`) and `maxGens = 4` → `8+` so rare clonal survivors and distribution tails are statistically well sampled across `preCV = 0.11`.
2. **Asymmetric division (`divCV`):** Setting `divCV = 0.072` replaces the `2^(g-1)` symmetric representation shortcut with explicit stochastic partitioning between left and right daughter cells (`sampleInit`). Because daughter counts double at every division, pair `divCV > 0` with multi-core parallel runs.
3. **Memory & disk management (`SaveAllCells`):** In large sweeps, set `SaveAllCells = false` once you have verified single-cell mechanisms—`runAllConds` retains lightweight `treeStructure.csv` and `cellCounts.csv` for `plotCellNums` and `compareCellNumbers` while freeing `.jls` trajectory storage.
4. **Multi-threaded Julia execution:** Launch Julia with `julia -t auto` (or HPC job allocations matching `nthreads()`), allowing `runSimulation()` to pull queued cells across all available worker threads safely via `csv_lock`. See the [Mitchell Lab Handbook](https://docs.mitchell.science/) for research server workflows.

---

## Independent Multiscale Modelling Checklist

Use this five-step checklist whenever you design an independent simulation study in BTNCAD (or any Mitchell Lab `CSV2Julia` multiscale model):

1. **Curate & deduplicate genotypes:** Extract unique `(GENE, ALTERATION, TYPE)` calls from `patientData.csv` and cross-reference `muts2ParamsNEW.csv` alongside literature evidence.
2. **Audit exact module parameter names:** Confirm every target parameter exists in `combinedModelDefinitionFiles/parameters.csv` (respecting `-linking`, `-TLR`, `-BCR`, `-NFkB-new`, `-cellCycle`, `-apoptosis-new`, and `-differentiation` suffixes) and verify its reaction direction in `reactions.csv` (e.g., synthesis vs deactivation; WT `k1_MYD88SELFACTIVATION-TLR = 0.0`).
3. **Prototype rapidly in Cell 30:** Run paired conditions (`Random.seed!(123)`) at `numCells = 8`, `maxGens = 4` inside a dedicated `patient = "..."` folder, calling `prepareForSim` + `runAllConds`.
4. **Triangulate mechanism across scales:** Never rely on total cell count alone—combine `compareCellNumbers` (generation kinetics), `plotLineageTrees` (clonal vs founder survival), and `plotSpecies` (intracellular NF-κB, `BclxL`, `cMyc`, `CPARP`) to confirm *why* a perturbation succeeded or failed.
5. **Scale up with controls:** Once pilot dynamics are verified, scale `numCells` and `maxGens` on multi-core compute hardware while keeping paired `WT` and single-agent controls in every batch.

You now have the full toolkit—from reading `CSV2Julia` reaction tables and `ContinuousCallback` logic to running personalised virtual clinical trials in **BTNCAD**.
