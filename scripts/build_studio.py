#!/usr/bin/env python3
"""
Build Split-Screen Studio bundles for both Jupyter Books:
  - /tutorials/studio/ (publish/tutorials/studio/) — All 11 ODE Modelling Tutorials (27 chapters)
  - /ssc/studio/       (publish/ssc/studio/)       — All BSMS SSC Modules (18 chapters)

Also writes classic-book chapter lookup maps:
  - book/_static/studio-map.js & publish/tutorials/_static/studio-map.js
  - ssc/_static/studio-map.js  & publish/ssc/_static/studio-map.js
  - publish/{tutorials,ssc}/studio/chapter-map.json

Usage:
  python3 scripts/build_studio.py
"""
from __future__ import annotations

import copy
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any

import yaml
from bs4 import BeautifulSoup, NavigableString, Tag

REPO_ROOT = Path(__file__).resolve().parent.parent
STUDIO_SRC = REPO_ROOT / "studio"
CURATED_T1_T2 = STUDIO_SRC / "annotations" / "t1-t2-curated.json"
RUN_MM_IPYNB = REPO_ROOT / "tutorials" / "multiscale_btncad" / "runMM_tutorial.ipynb"

CHEVRON_SVG = (
    '<svg class="chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">'
    '<path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" '
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
)

BOOK_BLURBS = {
    1: "Build and run your first 3-protein biochemical cascade (A -> B -> C) using CSV reaction tables.",
    2: "Control reactions with enzymatic/transcriptional modifiers and build the NF-kB / IkB feedback loop.",
    3: "Master CSV2Julia naming rules, runtime parameter scans, dynamic curves f(t), and the 101-species NF-kB model.",
    4: "Combine BCR, TLR, NF-kB, and BCL2 modules to reproduce lymphoma cell lines and microenvironment crosstalk.",
    5: "Simulate cell fate decisions: scan BCL2 in apoptosis (Figure 1B) and c-MYC in cell cycle (Figure 1E).",
    6: "Couple NF-kB, Cell Cycle, Apoptosis & Differentiation via callbacks to simulate Double-Hit Lymphoma populations.",
    7: "Map 466 real DLBCL patient genomes into virtual B-cell avatars and predict 10-year clinical survival.",
    8: "Bridge from hidden helper code to reading real Julia model notebooks: arrays, Dicts, structs, and threads.",
    9: "Walk cell-by-cell through Cells 1-11 of runMM_tutorial.ipynb: parameters, inputs, and combining 6 BTNCAD modules.",
    10: "Inspect Cells 12-29: mutable cell agents, fate callbacks, steady-state burn-in, and multithreaded execution.",
    11: "Complete perturbation assignments in Cell 30 testing stimuli, lymphoma mutations, targeted drugs, and patients.",
}

SSC_BLURBS = {
    1: "Introduction to computational modelling and infectious-disease compartments (SI, SIS, SIR, SIRS, SEIR) in Julia.",
    2: "Molecular Dynamics I: force fields, Newton's equations, and exploring 3D .pdb protein structures in Python.",
    3: "Molecular Dynamics II: energy landscapes, Ramachandran angles, and live OpenMM folding of polyalanine.",
    4: "MD III: inspect AlphaFold pLDDT/PAE confidence and simulate the clinical MYD88 L265P oncogenic mutation.",
    5: "Cell signalling in blood cancer: simulate the 140-species NF-kB Tri-Model across CLL & Waldenstrom drug screens.",
    6: "Cell fate modelling: scan BCL2 in apoptosis and c-MYC in cell cycle to understand Double-Hit Lymphoma.",
}

BOOK_FILE_CONFIG: dict[str, tuple[str, str, list[str]]] = {
    # slug -> (workdir, fileRoot, starterFiles)
    "tutorial-3/01": ("", "", ["reactions.csv", "ratelaws.csv", "parameters.csv", "csv2model-multiscale.py"]),
    "tutorial-3/02": ("", "", ["reactions.csv", "ratelaws.csv", "parameters.csv", "csv2model-multiscale.py"]),
    "tutorial-3/03": ("", "NFkB", ["defineInputs.jl", "generateModel.jl", "runSimulation.jl", "plotAllSpecies.jl"]),
    "tutorial-4/01": ("", "NFkB", ["combineModels.jl", "defineInputs.jl", "generateModel.jl", "runSimulation.jl"]),
    "tutorial-4/02": ("", "NFkB_Figure5", ["combineModels.jl"]),
    "tutorial-4/03": ("", "vareli_microenvironment", ["moduleDefinitionFiles/NFkB/reactions.csv", "moduleDefinitionFiles/BCR/reactions.csv", "moduleDefinitionFiles/TLR/reactions.csv", "moduleDefinitionFiles/BCL2/reactions.csv", "moduleDefinitionFiles/linking/reactions.csv"]),
    "tutorial-4/04": ("", "vareli_microenvironment", ["moduleDefinitionFiles/NFkB/reactions.csv", "moduleDefinitionFiles/BCR/reactions.csv", "moduleDefinitionFiles/TLR/reactions.csv", "moduleDefinitionFiles/BCL2/reactions.csv", "moduleDefinitionFiles/linking/reactions.csv"]),
    "tutorial-5/01": ("", "apoptosis", ["reactions_apoptosis.csv", "parameters_apoptosis.csv", "rateLaws_apoptosis.csv", "fixSpecies.jl"]),
    "tutorial-5/02": ("", "cellCycle", ["reactions_cellCycle.csv", "parameters_cellCycle.csv", "rateLaws_cellCycle.csv"]),
    "tutorial-6/01": ("", "multiscale", ["muts2ParamsNEW.csv", "fixSpecies.jl", "csv2model-multiscale.py"]),
    "tutorial-6/02": ("", "multiscale", ["muts2ParamsNEW.csv", "fixSpecies.jl", "csv2model-multiscale.py"]),
    "tutorial-6/03": ("", "multiscale", ["muts2ParamsNEW.csv", "fixSpecies.jl", "csv2model-multiscale.py"]),
    "tutorial-7/01": ("", "multiscale", ["patientData.csv", "muts2ParamsNEW.csv", "fixSpecies.jl"]),
    "tutorial-7/02": ("", "multiscale", ["C1.csv", "C2.csv", "patientData.csv", "muts2ParamsNEW.csv"]),
    "tutorial-8/01": ("", "", []),
    "tutorial-8/02": ("", "multiscale_btncad", ["runMM_tutorial.ipynb", "muts2ParamsNEW.csv", "patientData.csv"]),
}


def get_book_file_cfg(cfile: str) -> tuple[str, str, list[str], str]:
    if cfile.startswith(("tutorial-9/", "tutorial-10/", "tutorial-11/")):
        return (
            "multiscale_btncad",
            "multiscale_btncad",
            ["runMM_tutorial.ipynb", "muts2ParamsNEW.csv", "patientData.csv", "csv2Julia/csv2model-multiscale.py"],
            "multiscale_btncad/runMM_tutorial.ipynb",
        )
    for prefix, cfg in BOOK_FILE_CONFIG.items():
        if cfile.startswith(prefix):
            return (cfg[0], cfg[1], cfg[2], Path(cfile).name + ".ipynb")
    return ("", "", ["reactions.csv", "parameters.csv", "ratelaws.csv", "csv2model-multiscale.py"], Path(cfile).name + ".ipynb")


def get_ssc_file_cfg(cfile: str) -> tuple[str, str, list[str]]:
    if cfile.startswith("molecular-dynamics/"):
        return ("", "MD", ["md_helpers.py", "data/polyALA.pdb", "data/polyGLY.pdb", "data/villin_water.pdb"])
    if cfile.startswith("signalling/"):
        return ("", "NFkB", ["combineModels.jl", "defineInputs.jl", "generateModel.jl", "runSimulation.jl"])
    if cfile == "cell-fate/02-apoptosis-bcl2-model":
        return ("", "apoptosis", ["reactions_apoptosis.csv", "parameters_apoptosis.csv", "rateLaws_apoptosis.csv", "fixSpecies.jl"])
    if cfile.startswith("cell-fate/"):
        return ("", "cellCycle", ["reactions_cellCycle.csv", "parameters_cellCycle.csv", "rateLaws_cellCycle.csv"])
    return ("", "", [])


def clean_title(raw: str) -> str:
    txt = re.sub(r"\s*#\s*$", "", str(raw or "").strip())
    return re.sub(r"\s+", " ", txt).strip()


def load_ipynb_code_cells(ipynb_path: Path) -> tuple[list[str], str]:
    nb = json.loads(ipynb_path.read_text(encoding="utf-8"))
    kernel = nb.get("metadata", {}).get("kernelspec", {}).get("name", "julia")
    if "python" in kernel.lower():
        kernel = "python3"
    else:
        kernel = "julia"
    cells = []
    for cell in nb.get("cells", []):
        if cell.get("cell_type") != "code":
            continue
        src = "".join(cell.get("source", []))
        if src.strip():
            cells.append(src)
    return cells, kernel


def strip_apply_rows_from_html(html: str) -> str:
    """Remove duplicate hardcoded data-apply buttons so studio-app renders one data-sol button cleanly."""
    soup = BeautifulSoup(html, "html.parser")
    for row in soup.select("div.apply-row"):
        if row.select_one("[data-apply]") or not row.select_one("[data-sol]"):
            row.decompose()
    return str(soup)


def classify_callout(classes: list[str]) -> str:
    for cls in ("important", "warning", "caution", "danger", "tip"):
        if cls in classes:
            return "warning" if cls in ("caution", "danger") else cls
    return "note"


def transform_fragment(
    nodes: list[Any],
    current_dir: str,
    slug_to_part: dict[str, str],
) -> tuple[str, list[str]]:
    """
    Convert Sphinx article DOM nodes into clean Studio slide HTML and also extract
    any runnable code snippets found inside worked-solution dropdowns.
    """
    wrapper = BeautifulSoup("<div></div>", "html.parser").div
    for node in nodes:
        wrapper.append(copy.copy(node))

    # Strip unwanted chrome / injected Sphinx controls / embedded cells / horizontal rules
    for sel in (
        "a.headerlink",
        "script",
        "style",
        "#mitchell-live-toolbar",
        ".mitchell-live-toolbar",
        ".mitchell-cell-activate-pill",
        ".mitchell-inline-lab-launch",
        ".mitchell-lab-target",
        "button.copybtn",
        "div.cell",
        "hr",
    ):
        for el in wrapper.select(sel):
            el.decompose()

    # Convert inline classic-book JupyterLab launcher buttons into working Studio buttons
    for btn in wrapper.select(".mitchell-open-lab-inline"):
        new_btn = BeautifulSoup(
            '<button type="button" class="open-lab-inline-btn" data-open-lab-inline="">Open runMM_tutorial.ipynb in Full JupyterLab ↗</button>',
            "html.parser",
        ).find("button")
        if new_btn:
            btn.replace_with(new_btn)

    # Unwrap Sphinx figure image anchor links so clicking a diagram does not navigate away
    for a in wrapper.select("a.image-reference"):
        a.unwrap()

    extracted_solution_codes: list[str] = []

    # Transform Sphinx dropdowns (<div class="dropdown ... admonition">) into <details class="drop ...">
    for dd in wrapper.select("div.dropdown.admonition"):
        title_el = dd.select_one(":scope > .admonition-title")
        title_text = title_el.get_text(" ", strip=True) if title_el else "Details"
        if title_el:
            title_el.decompose()
        low = title_text.lower()
        is_sol = any(k in low for k in ("solution", "answer", "worked", "reveal", "code"))
        kind = "solution" if is_sol else "hint"

        if is_sol:
            for pre in dd.select("pre"):
                code_txt = pre.get_text("", strip=False).strip("\n")
                if code_txt and len(code_txt.splitlines()) >= 1:
                    extracted_solution_codes.append(code_txt)

        soup_tmp = BeautifulSoup("", "html.parser")
        details = soup_tmp.new_tag("details", attrs={"class": ["drop", kind]})
        summary = soup_tmp.new_tag("summary")
        dot = soup_tmp.new_tag("span", attrs={"class": ["dot"]})
        summary.append(dot)
        summary.append(NavigableString(title_text))
        chev_tag = BeautifulSoup(CHEVRON_SVG, "html.parser").find("svg")
        if chev_tag:
            summary.append(chev_tag)
        details.append(summary)

        body = soup_tmp.new_tag("div", attrs={"class": ["drop-body"]})
        for child in list(dd.children):
            body.append(child)
        details.append(body)
        dd.replace_with(details)

    # Transform remaining admonitions into crisp Studio callouts
    for adm in wrapper.select("div.admonition"):
        classes = adm.get("class", [])
        kind = classify_callout(classes)
        title_el = adm.select_one(":scope > .admonition-title")
        title_text = title_el.get_text(" ", strip=True) if title_el else kind.title()
        if title_el:
            title_el.decompose()

        soup_tmp = BeautifulSoup("", "html.parser")
        box = soup_tmp.new_tag("div", attrs={"class": ["callout", kind]})
        ctitle = soup_tmp.new_tag("div", attrs={"class": ["callout-title"]})
        ctitle.string = title_text
        box.append(ctitle)
        for child in list(adm.children):
            box.append(child)
        adm.replace_with(box)

    # Rewrite internal book links to Studio routes (#/partId/0) and open external links in new tab
    for a in wrapper.select("a[href]"):
        href = a.get("href", "").strip()
        if not href or href.startswith("#"):
            continue
        if href.startswith(("http://", "https://")):
            a["target"] = "_blank"
            a["rel"] = "noopener"
            continue
        # Resolve relative .html chapter link against current_dir
        clean_href = href.split("#")[0].split("?")[0]
        if clean_href.endswith(".html"):
            joined = os.path.normpath(os.path.join(current_dir, clean_href)).replace(os.sep, "/")
            if joined in slug_to_part:
                a["href"] = f"#/{slug_to_part[joined]}/1"
            elif joined == "intro.html" or joined == "index.html":
                a["href"] = "#/"

    # Normalize tables inside scrollable wrapper if wide
    for tbl in wrapper.select("table"):
        if not tbl.find_parent(class_="table-wrap"):
            wrap_div = BeautifulSoup('<div style="overflow-x:auto"></div>', "html.parser").div
            tbl.replace_with(wrap_div)
            wrap_div.append(tbl)

    html_str = "".join(str(c) for c in wrapper.children).strip()
    if html_str:
        html_str = clean_classic_ui_phrases(html_str)
    return html_str, extracted_solution_codes


def clean_classic_ui_phrases(html_str: str) -> str:
    """Adapt classic Jupyter Book toolbar phrasing to match Split-Screen Studio."""
    replacements = (
        (
            "Click <strong>Activate Live Editable Julia Cells</strong> near the top of the page",
            "Click <strong>Connect</strong> in the notebook toolbar (or click any <strong>Run</strong> button)",
        ),
        (
            "Click <strong>Activate Live Editable Python Cells</strong> near the top of the page",
            "Click <strong>Connect</strong> in the notebook toolbar (or click any <strong>Run</strong> button)",
        ),
        (
            "<strong>Activate Live Editable Julia Cells</strong>",
            "<strong>Connect</strong> in the notebook toolbar",
        ),
        (
            "<strong>Activate Live Editable Python Cells</strong>",
            "<strong>Connect</strong> in the notebook toolbar",
        ),
        ("Activate Live Editable Julia Cells", "Connect in the notebook toolbar"),
        ("Activate Live Editable Python Cells", "Connect in the notebook toolbar"),
        (
            "Use the <strong>Present Slides</strong> button above to step through",
            "Use the navigation controls below to step through",
        ),
        (
            "Click <strong>Present Slides</strong> above to step through",
            "Use the navigation controls below to step through",
        ),
        (
            "Click <strong>Present Slides</strong> above to walk through",
            "Use the navigation controls below to walk through",
        ),
        (
            "Switch into <strong>Present Slides</strong> mode while",
            "Use these split-screen slides on the left while",
        ),
        (
            "Switch to <strong>Present Slides</strong> in the toolbar to step through",
            "Use these split-screen slides to step through",
        ),
        (
            "Continue stepping through <strong>Present Slides</strong> (or scroll in <strong>Reading Mode</strong>)",
            "Step through these slides on the left",
        ),
        ("<strong>Present Slides</strong>", "<strong>split-screen slides</strong>"),
        ("Present Slides", "split-screen slides"),
    )
    for old, new in replacements:
        html_str = html_str.replace(old, new)
    return html_str


def make_code_annotations(code: str, kernel: str, cell_idx: int) -> tuple[dict[str, Any], list[dict[str, str]]]:
    """Choose a focused highlight window + 1-3 crisp inline # annotations guaranteed to exist in `code`."""
    lines = code.splitlines()
    non_empty = [ln for ln in lines if ln.strip() and not ln.strip().startswith("#")]

    if len(lines) <= 12 or len(non_empty) <= 8:
        target: dict[str, Any] = {"cell": cell_idx, "whole": True}
    else:
        first_ln = next((ln.strip() for ln in non_empty[:2] if len(ln.strip()) >= 3), lines[0].strip())
        last_ln = next((ln.strip() for ln in reversed(lines[:10]) if ln.strip()), first_ln)
        # Cut first/last anchors to <= 38 chars of substring
        target = {
            "cell": cell_idx,
            "from": first_ln[:38],
            "to": last_ln[:38],
        }
        # Fallback to whole if anchors match ambiguously or empty
        if not target["from"] or not target["to"]:
            target = {"cell": cell_idx, "whole": True}

    comments: list[dict[str, str]] = []
    used_lines: set[int] = set()

    patterns = [
        (r"\busing\s+|import\s+", "load required libraries"),
        (r"CSV2Model|csv2model|combineModels|generateModel", "generate Julia ODE code from CSV tables"),
        (r"\bODEProblem\b", "build the ODE system & time span"),
        (r"\bsolve\s*\(|Simulation\(", "run the numerical solver"),
        (r"\bplot\b|\bplot!\b|\bscatter\b|plt\.|savefig\(", "plot the simulated output"),
        (r"ContinuousCallback|CallbackSet", "attach biological division/death event callbacks"),
        (r"py3Dmol|view_pdb|show_structure", "render interactive 3D molecular viewer"),
        (r"\bfor\s+\w+\s+in\b", "loop across parameter values or conditions"),
        (r"patientData|muts2Params|p_mod|modify\[", "apply condition- or patient-specific parameters"),
    ]
    for pat, note in patterns:
        if len(comments) >= 3:
            break
        for i, ln in enumerate(lines):
            if i in used_lines:
                continue
            s = ln.strip()
            if not s or s.startswith("#"):
                continue
            if re.search(pat, s):
                # Prefer a short unique prefix on that line
                anchor = s[:42]
                comments.append({"at": anchor, "text": note})
                used_lines.add(i)
                break

    return target, comments


def extract_solutions_for_cell(
    extracted_codes: list[str],
    cell_code: str,
    cell_idx: int,
    allow_replace: bool = False,
) -> list[dict[str, Any]]:
    sols: list[dict[str, Any]] = []
    for raw_snip in extracted_codes:
        snip = raw_snip.strip()
        if not snip or snip == cell_code.strip():
            continue
        snip_lines = [ln.strip() for ln in snip.splitlines() if ln.strip() and not ln.strip().startswith("#")]
        if not snip_lines:
            continue

        # Full worked-solution blocks (>= 4 lines) or explicit replace mode: replace cell cleanly
        if allow_replace or len(snip_lines) >= 4:
            if allow_replace or ("=" in snip or "using " in snip or "for " in snip or "write(" in snip):
                sols.append({"label": f"Put solution in Cell {cell_idx + 1}", "replaceCode": snip})
            continue

        # Short snippets (1-3 statements): patch matching single-line top-level assignments safely
        patches = []
        cell_lines = cell_code.splitlines()
        for raw_ln in snip.splitlines():
            if not raw_ln.strip() or raw_ln.lstrip().startswith("#") or raw_ln[:1].isspace():
                continue
            sl = raw_ln.strip()
            m = re.match(r"^([A-Za-z_][A-Za-z0-9_\[\]\.\"]*)\s*=\s*(.+)$", sl)
            if not m:
                continue
            lhs, rhs = m.group(1), m.group(2).strip()
            if rhs.endswith(("(", "[", "{", ",")):
                continue
            if sum(rhs.count(c) for c in "([{") != sum(rhs.count(c) for c in ")]}"):
                continue
            for orig_ln in cell_lines:
                if orig_ln[:1].isspace():
                    continue
                om = re.match(r"^" + re.escape(lhs) + r"\s*=\s*(.+)$", orig_ln)
                if om:
                    orig_rhs = om.group(1).strip()
                    if orig_rhs.endswith(("(", "[", "{", ",")):
                        continue
                    if sum(orig_rhs.count(c) for c in "([{") != sum(orig_rhs.count(c) for c in ")]}"):
                        continue
                    if orig_ln != sl:
                        patches.append({"find": orig_ln, "replace": sl})
                    break
        if patches:
            sols.append({"label": f"Put solution in Cell {cell_idx + 1}", "patch": patches})
    return sols


def strip_btncad_inline_artifacts(html: str) -> str:
    return html


def build_standard_chapter(
    soup_html: str,
    cfile: str,
    part_id: str,
    tut_num: int,
    part_num: int,
    cells: list[str],
    kernel: str,
    workdir: str,
    file_root: str,
    starter_files: list[str],
    slug_to_part: dict[str, str],
) -> dict[str, Any]:
    soup = BeautifulSoup(soup_html, "html.parser")
    art = soup.select_one("article.bd-article") or soup.select_one("main#main-content")
    top_sec = art.select_one("section")
    h1 = top_sec.find("h1") if top_sec else None
    page_title = clean_title(h1.get_text(" ", strip=True) if h1 else Path(cfile).stem)
    # Strip leading "1. " numbering from h1 for crisp tab labels if desired, or keep clean
    display_title = re.sub(r"^\d+(?:\.\d+)?\.?\s+", "", page_title).strip() or page_title

    current_dir = posix_dirname(cfile)

    # Map every div.cell DOM element id -> 0-based code cell index
    dom_cells = art.select("div.cell")
    cell_dom_map: dict[int, int] = {}
    ci = 0
    for dc in dom_cells:
        pre = dc.select_one("div.cell_input pre")
        txt = pre.get_text() if pre else ""
        if txt.strip():
            if ci < len(cells):
                cell_dom_map[id(dc)] = ci
                ci += 1

    steps: list[dict[str, Any]] = []

    def add_steps_for_nodes(step_title: str, nodes: list[Any], fallback_cell: int | None = None):
        """Split a node sequence around each div.cell so each executable cell gets its own focused slide."""
        nonlocal steps
        # Partition nodes into segments separated by div.cell elements
        groups: list[tuple[list[Any], int | None]] = []
        buf: list[Any] = []
        pending_after_cell: int | None = None

        for node in nodes:
            if isinstance(node, Tag) and "cell" in node.get("class", []):
                c_idx = cell_dom_map.get(id(node))
                if c_idx is not None:
                    groups.append((buf, c_idx))
                    buf = []
                    pending_after_cell = c_idx
                    continue
            buf.append(node)

        if buf:
            if groups and pending_after_cell is not None:
                # Attach trailing dropdowns / explanations back to the cell step they clarify
                prev_nodes, prev_cidx = groups[-1]
                groups[-1] = (prev_nodes + buf, prev_cidx)
            else:
                groups.append((buf, fallback_cell))

        for g_idx, (seg_nodes, c_idx) in enumerate(groups):
            html_out, sol_codes = transform_fragment(seg_nodes, current_dir, slug_to_part)
            if not html_out and c_idx is None:
                continue
            if not html_out and c_idx is not None:
                html_out = f"<p>Inspect and run <strong>Cell {c_idx + 1}</strong> in the notebook on the right to see its output.</p>"

            st_title = step_title if g_idx == 0 else f"{step_title} (Part {g_idx + 1})"
            target = None
            comments: list[dict[str, str]] = []
            solutions: list[dict[str, Any]] = []
            run_flag = False

            if c_idx is not None and 0 <= c_idx < len(cells):
                target, comments = make_code_annotations(cells[c_idx], kernel, c_idx)
                solutions = extract_solutions_for_cell(sol_codes, cells[c_idx], c_idx)
                run_flag = True
            elif any(w in step_title.lower() for w in ("file", "starter", "csv", "pdb", "workspace")) and starter_files:
                target = {"files": True}

            steps.append({
                "title": st_title,
                "html": html_out,
                "target": target,
                "comments": comments,
                "tokens": [],
                "solutions": solutions,
                "run": run_flag,
            })

    # Extract intro nodes (children of top_sec before first child <section>)
    if top_sec:
        intro_nodes: list[Any] = []
        child_secs: list[Tag] = []
        for ch in top_sec.children:
            if isinstance(ch, Tag) and ch.name == "section":
                child_secs.append(ch)
            elif isinstance(ch, Tag) and ch.name == "h1":
                continue
            else:
                intro_nodes.append(ch)
        add_steps_for_nodes(display_title, intro_nodes)

        # Walk subsection hierarchy recursively (depth-first, preserving reading order)
        def walk_section(sec: Tag):
            h = sec.find(["h2", "h3", "h4"], recursive=False)
            sec_title = clean_title(h.get_text(" ", strip=True) if h else display_title)
            direct_nodes: list[Any] = []
            sub_secs: list[Tag] = []
            for ch in sec.children:
                if isinstance(ch, Tag) and ch.name == "section":
                    sub_secs.append(ch)
                elif isinstance(ch, Tag) and ch.name in ("h2", "h3", "h4"):
                    continue
                else:
                    direct_nodes.append(ch)
            if direct_nodes:
                add_steps_for_nodes(sec_title, direct_nodes)
            for sub in sub_secs:
                walk_section(sub)

        for cs in child_secs:
            walk_section(cs)

    if not steps:
        steps.append({
            "title": display_title,
            "html": "<p>Explore this chapter alongside the notebook pane on the right.</p>",
            "target": {"cell": 0, "whole": True} if cells else None,
            "comments": [],
            "tokens": [],
            "solutions": [],
            "run": bool(cells),
        })

    # Derive crisp 1-sentence chapter summary
    first_text = BeautifulSoup(steps[0]["html"], "html.parser").get_text(" ", strip=True)
    summary = re.split(r"(?<=[.!?])\s+", first_text)[0] if first_text else display_title
    if len(summary) > 135:
        summary = summary[:132].rstrip() + "..."

    # For reading-only SSC chapters with 0 code cells, provide a clean interactive scratchpad cell
    out_cells = cells
    if not out_cells:
        if kernel == "python3":
            out_cells = [
                "# Interactive Python Scratchpad\n# Use this cell while reading the overview slides on the left!\nimport sys, math\nprint('Python ready:', sys.version.split()[0])"
            ]
        else:
            out_cells = [
                "# Interactive Julia Scratchpad\n# Use this cell while reading the overview slides on the left!\nprintln(\"Julia ready for Modelling Across Scales!\")"
            ]

    return {
        "id": part_id,
        "tutorial": tut_num,
        "part": part_num,
        "title": display_title,
        "summary": summary,
        "original": f"../{cfile}.html",
        "notebook": Path(cfile).name + ".ipynb",
        "kernel": kernel,
        "workdir": workdir,
        "fileRoot": file_root,
        "starterFiles": starter_files,
        "cells": out_cells,
        "steps": steps,
    }


def build_btncad_chapter(
    soup_html: str,
    cfile: str,
    part_id: str,
    tut_num: int,
    part_num: int,
    run_mm_cells: list[str],
    slug_to_part: dict[str, str],
) -> dict[str, Any]:
    """Build Tutorials 9-11 mapping each slide cleanly to exact Cells 1..30 of multiscale_btncad/runMM_tutorial.ipynb."""
    soup = BeautifulSoup(soup_html, "html.parser")
    art = soup.select_one("article.bd-article") or soup.select_one("main#main-content")
    top_sec = art.select_one("section")
    h1 = top_sec.find("h1") if top_sec else None
    page_title = clean_title(h1.get_text(" ", strip=True) if h1 else Path(cfile).stem)
    display_title = re.sub(r"^\d+(?:\.\d+)?\.?\s+", "", page_title).strip() or page_title
    current_dir = posix_dirname(cfile)

    steps: list[dict[str, Any]] = []

    def detect_btncad_cell(title: str, is_intro: bool = False) -> tuple[dict[str, Any] | None, bool]:
        low = title.lower()
        if is_intro:
            return None, False
        if "workspace" in low or "inside the multiscale_btncad" in low:
            return {"files": True}, False
        non_cell_keywords = (
            "checkpoint",
            "overview",
            "summary",
            "transition",
            "next steps",
            "parameter reference",
            "running rapid",
            "biological interpretation",
            "mechanistic target matching",
            "translating muts2params",
            "extension",
            "scaling up",
            "checklist",
        )
        if any(k in low for k in non_cell_keywords):
            return None, False
        m = re.search(r"\bCells?\s+(\d+)(?:\s*[–-]\s*(\d+))?", title)
        if m:
            c1 = int(m.group(1)) - 1
            if 0 <= c1 < len(run_mm_cells):
                return {"cell": c1, "whole": True}, True
        if tut_num == 11 and any(k in low for k in ("assignment", "worked solution", "cell 30")):
            return {"cell": len(run_mm_cells) - 1, "whole": True}, True
        return None, False

    def push_slide(title: str, nodes: list[Any], is_intro: bool = False):
        html_out, sol_codes = transform_fragment(nodes, current_dir, slug_to_part)
        if not html_out:
            return
        target, run_flag = detect_btncad_cell(title, is_intro=is_intro)
        comments: list[dict[str, str]] = []
        solutions: list[dict[str, Any]] = []
        if target and target.get("cell") is not None:
            cidx = target["cell"]
            target, comments = make_code_annotations(run_mm_cells[cidx], "julia", cidx)
            # Only Tutorial 11 Cell 30 Assignment / Worked Solution slides apply code into Cell 30
            is_worked = (tut_num == 11) and any(
                k in title.lower() for k in ("worked solution", "assignment", "extension")
            )
            if not is_worked:
                sol_codes = []
            elif not sol_codes:
                hl_soup = BeautifulSoup(html_out, "html.parser")
                for pre in hl_soup.select("div.highlight-julia pre"):
                    txt = pre.get_text("", strip=False).strip("\n")
                    if txt and len(txt.splitlines()) >= 3:
                        sol_codes.append(txt)
            solutions = extract_solutions_for_cell(sol_codes, run_mm_cells[cidx], cidx, allow_replace=is_worked)
        steps.append({
            "title": title,
            "html": html_out,
            "target": target,
            "comments": comments,
            "tokens": [],
            "solutions": solutions,
            "run": run_flag,
        })

    if top_sec:
        intro_nodes: list[Any] = []
        child_secs: list[Tag] = []
        for ch in top_sec.children:
            if isinstance(ch, Tag) and ch.name == "section":
                child_secs.append(ch)
            elif isinstance(ch, Tag) and ch.name == "h1":
                continue
            else:
                intro_nodes.append(ch)
        push_slide(display_title, intro_nodes, is_intro=True)

        def walk(sec: Tag):
            h = sec.find(["h2", "h3", "h4"], recursive=False)
            sec_title = clean_title(h.get_text(" ", strip=True) if h else display_title)
            direct_nodes: list[Any] = []
            subs: list[Tag] = []
            for ch in sec.children:
                if isinstance(ch, Tag) and ch.name == "section":
                    subs.append(ch)
                elif isinstance(ch, Tag) and ch.name in ("h2", "h3", "h4"):
                    continue
                else:
                    direct_nodes.append(ch)
            if direct_nodes:
                push_slide(sec_title, direct_nodes)
            for s in subs:
                walk(s)

        for cs in child_secs:
            walk(cs)

    first_text = BeautifulSoup(steps[0]["html"], "html.parser").get_text(" ", strip=True) if steps else display_title
    summary = re.split(r"(?<=[.!?])\s+", first_text)[0]
    if len(summary) > 135:
        summary = summary[:132].rstrip() + "..."

    workdir, file_root, starter_files, nb_rel = get_book_file_cfg(cfile)
    return {
        "id": part_id,
        "tutorial": tut_num,
        "part": part_num,
        "title": display_title,
        "summary": summary,
        "original": f"../{cfile}.html",
        "notebook": nb_rel,
        "kernel": "julia",
        "workdir": workdir,
        "fileRoot": file_root,
        "starterFiles": starter_files,
        "cells": run_mm_cells,
        "steps": steps,
    }


def posix_dirname(path: str) -> str:
    d = os.path.dirname(path)
    return "" if d in (".", "") else d.replace(os.sep, "/")


def build_course(
    course_id: str,
    course_title: str,
    source_dir: Path,
    built_html_dir: Path,
    blurbs: dict[int, str],
    id_prefix: str,
    label_prefix: str,
    run_mm_cells: list[str],
    curated_t1_t2: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, str]]:
    toc = yaml.safe_load((source_dir / "_toc.yml").read_text(encoding="utf-8"))
    parts_meta = toc.get("parts", [])

    # Pre-pass to map every relative .html path -> partId
    slug_to_part: dict[str, str] = {}
    chapters_list: list[tuple[int, int, str, str, str]] = []
    for t_idx, part_entry in enumerate(parts_meta, 1):
        cap = part_entry.get("caption", f"{label_prefix} {t_idx}")
        for p_idx, ch in enumerate(part_entry.get("chapters", []), 1):
            cfile = ch["file"]
            pid = f"{id_prefix}{t_idx}p{p_idx}"
            slug_to_part[f"{cfile}.html"] = pid
            chapters_list.append((t_idx, p_idx, cap, cfile, pid))

    tutorials: list[dict[str, Any]] = []
    parts_dict: dict[str, dict[str, Any]] = {}

    for t_idx, part_entry in enumerate(parts_meta, 1):
        cap = part_entry.get("caption", f"{label_prefix} {t_idx}")
        # Clean caption "Tutorial 1: Your First ODE Model" -> label="Tutorial 1", title="Your First ODE Model"
        if ":" in cap:
            lbl, raw_t = cap.split(":", 1)
        else:
            lbl, raw_t = f"{label_prefix} {t_idx}", cap
        tut_title = raw_t.strip()
        tut_label = lbl.strip()

        part_ids: list[str] = []
        for p_idx, ch in enumerate(part_entry.get("chapters", []), 1):
            cfile = ch["file"]
            pid = f"{id_prefix}{t_idx}p{p_idx}"
            part_ids.append(pid)
            html_path = built_html_dir / f"{cfile}.html"
            if not html_path.exists():
                raise FileNotFoundError(f"Missing built chapter HTML: {html_path}")
            soup_html = html_path.read_text(encoding="utf-8")

            if course_id == "ode" and pid in curated_t1_t2:
                cur = copy.deepcopy(curated_t1_t2[pid])
                ipynb_path = source_dir / f"{cfile}.ipynb"
                cells, kernel = load_ipynb_code_cells(ipynb_path)
                cur_soup = BeautifulSoup(soup_html, "html.parser")
                book_sol_pres: list[str] = []
                for dd in cur_soup.select("div.dropdown.admonition"):
                    t_el = dd.select_one(":scope > .admonition-title")
                    if t_el and "solution" in t_el.get_text(" ", strip=True).lower():
                        for pre in dd.select("pre"):
                            txt = pre.get_text("", strip=False).strip("\n")
                            if txt:
                                book_sol_pres.append(txt)
                for st in cur.get("steps", []):
                    st["html"] = strip_apply_rows_from_html(st.get("html", ""))
                    st.setdefault("comments", [])
                    st.setdefault("tokens", [])
                    st.setdefault("solutions", [])
                    st.setdefault("run", False)
                    for sol in st["solutions"]:
                        if "solutionIndex" in sol:
                            sidx = int(sol["solutionIndex"])
                            if not (0 <= sidx < len(book_sol_pres)):
                                raise ValueError(
                                    f"{pid}: solutionIndex {sidx} out of range (found {len(book_sol_pres)} solution dropdown pres)"
                                )
                            sol["replaceCode"] = book_sol_pres[sidx]
                            del sol["solutionIndex"]
                first_txt = BeautifulSoup(cur["steps"][0]["html"], "html.parser").get_text(" ", strip=True)
                summary = re.split(r"(?<=[.!?])\s+", first_txt)[0]
                if len(summary) > 135:
                    summary = summary[:132].rstrip() + "..."
                parts_dict[pid] = {
                    "id": pid,
                    "tutorial": t_idx,
                    "part": p_idx,
                    "title": cur.get("title", Path(cfile).stem),
                    "summary": summary,
                    "original": f"../{cfile}.html",
                    "notebook": cur.get("notebook", Path(cfile).name + ".ipynb"),
                    "kernel": kernel,
                    "workdir": "",
                    "fileRoot": "",
                    "starterFiles": ["reactions.csv", "parameters.csv", "ratelaws.csv", "csv2model-multiscale.py"],
                    "cells": cells,
                    "steps": cur["steps"],
                }
            elif course_id == "ode" and t_idx >= 9:
                parts_dict[pid] = build_btncad_chapter(
                    soup_html, cfile, pid, t_idx, p_idx, run_mm_cells, slug_to_part
                )
            else:
                ipynb_path = source_dir / f"{cfile}.ipynb"
                if ipynb_path.exists():
                    cells, kernel = load_ipynb_code_cells(ipynb_path)
                else:
                    cells = []
                    kernel = "python3" if cfile.startswith("molecular-dynamics/") else "julia"
                if course_id == "ode":
                    workdir, file_root, starter_files, _ = get_book_file_cfg(cfile)
                else:
                    workdir, file_root, starter_files = get_ssc_file_cfg(cfile)
                parts_dict[pid] = build_standard_chapter(
                    soup_html,
                    cfile,
                    pid,
                    t_idx,
                    p_idx,
                    cells,
                    kernel,
                    workdir,
                    file_root,
                    starter_files,
                    slug_to_part,
                )

        tutorials.append({
            "id": t_idx,
            "label": tut_label,
            "title": tut_title,
            "blurb": blurbs.get(t_idx, ""),
            "parts": part_ids,
        })

    data_obj = {
        "courseId": course_id,
        "courseTitle": course_title,
        "classicRoot": "../",
        "tutorials": tutorials,
        "parts": parts_dict,
    }
    return data_obj, slug_to_part


def write_studio_bundle(
    dest_studio_dir: Path,
    publish_course_dir: Path,
    static_src_dir: Path,
    data_obj: dict[str, Any],
    slug_to_part: dict[str, str],
) -> None:
    if dest_studio_dir.exists():
        shutil.rmtree(dest_studio_dir)
    dest_studio_dir.mkdir(parents=True, exist_ok=True)

    shutil.copy2(STUDIO_SRC / "index.html", dest_studio_dir / "index.html")
    shutil.copytree(STUDIO_SRC / "assets", dest_studio_dir / "assets")
    shutil.copytree(STUDIO_SRC / "js", dest_studio_dir / "js")

    data_js = "window.__STUDIO_DATA__ = " + json.dumps(data_obj, ensure_ascii=False) + ";\n"
    (dest_studio_dir / "data.js").write_text(data_js, encoding="utf-8")
    (dest_studio_dir / "chapter-map.json").write_text(
        json.dumps(slug_to_part, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    # Also emit classic-book chapter map in both source _static and publish/_static
    map_js = "window.__STUDIO_CHAPTER_MAP__ = " + json.dumps(slug_to_part, ensure_ascii=False) + ";\n"
    (static_src_dir / "studio-map.js").write_text(map_js, encoding="utf-8")
    pub_static = publish_course_dir / "_static"
    if pub_static.exists():
        (pub_static / "studio-map.js").write_text(map_js, encoding="utf-8")


def verify_images(data_obj: dict[str, Any], publish_course_dir: Path) -> list[str]:
    missing: list[str] = []
    studio_dir = publish_course_dir / "studio"
    for pid, part in data_obj["parts"].items():
        for si, st in enumerate(part["steps"]):
            soup = BeautifulSoup(st.get("html", ""), "html.parser")
            for img in soup.select("img[src]"):
                src = img["src"]
                if src.startswith(("data:", "http://", "https://")):
                    continue
                resolved = (studio_dir / src).resolve()
                if not resolved.exists():
                    missing.append(f"{pid} step {si}: {src}")
    return missing


def main() -> None:
    curated_t1_t2 = json.loads(CURATED_T1_T2.read_text(encoding="utf-8"))
    run_mm_cells, _ = load_ipynb_code_cells(RUN_MM_IPYNB)

    publish_tut = REPO_ROOT / "publish" / "tutorials"
    publish_ssc = REPO_ROOT / "publish" / "ssc"

    # Build from built HTML dirs (prefer publish/_build dirs if already copied, else book/_build/html & ssc/_build/html)
    tut_html = publish_tut if (publish_tut / "tutorial-1").exists() else (REPO_ROOT / "book" / "_build" / "html")
    ssc_html = publish_ssc if (publish_ssc / "week-1").exists() else (REPO_ROOT / "ssc" / "_build" / "html")

    # Ensure publish/tutorials and publish/ssc exist even when invoked standalone locally
    if not (publish_tut / "tutorial-1").exists() and tut_html.exists():
        publish_tut.mkdir(parents=True, exist_ok=True)
        shutil.copytree(tut_html, publish_tut, dirs_exist_ok=True)
    if not (publish_ssc / "week-1").exists() and ssc_html.exists():
        publish_ssc.mkdir(parents=True, exist_ok=True)
        shutil.copytree(ssc_html, publish_ssc, dirs_exist_ok=True)

    ode_data, ode_map = build_course(
        course_id="ode",
        course_title="Mitchell Lab Tutorials",
        source_dir=REPO_ROOT / "book",
        built_html_dir=publish_tut,
        blurbs=BOOK_BLURBS,
        id_prefix="t",
        label_prefix="Tutorial",
        run_mm_cells=run_mm_cells,
        curated_t1_t2=curated_t1_t2,
    )
    write_studio_bundle(publish_tut / "studio", publish_tut, REPO_ROOT / "book" / "_static", ode_data, ode_map)
    ode_missing_imgs = verify_images(ode_data, publish_tut)

    ssc_data, ssc_map = build_course(
        course_id="ssc",
        course_title="BSMS SSC Interactive Course",
        source_dir=REPO_ROOT / "ssc",
        built_html_dir=publish_ssc,
        blurbs=SSC_BLURBS,
        id_prefix="w",
        label_prefix="Module",
        run_mm_cells=run_mm_cells,
        curated_t1_t2={},
    )
    write_studio_bundle(publish_ssc / "studio", publish_ssc, REPO_ROOT / "ssc" / "_static", ssc_data, ssc_map)
    ssc_missing_imgs = verify_images(ssc_data, publish_ssc)

    print(
        f"[build_studio] ODE: {len(ode_data['tutorials'])} tutorials, "
        f"{len(ode_data['parts'])} chapters, missing_imgs={len(ode_missing_imgs)}"
    )
    print(
        f"[build_studio] SSC: {len(ssc_data['tutorials'])} modules, "
        f"{len(ssc_data['parts'])} chapters, missing_imgs={len(ssc_missing_imgs)}"
    )
    if ode_missing_imgs or ssc_missing_imgs:
        for item in ode_missing_imgs + ssc_missing_imgs:
            print("  MISSING IMG:", item)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
