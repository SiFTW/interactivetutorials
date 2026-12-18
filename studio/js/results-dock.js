/**
 * StudioResultsDock — Renders live Julia SVG and Python Matplotlib PNG plots
 * in the bottom-left Results dock, supports Current vs Previous comparison toggle,
 * inline notebook plot chips, fullscreen inspect modal, and SVG/PNG download.
 */
(function (root) {
  "use strict";

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function extractTitleFromSvg(svgText) {
    if (!svgText) return "";
    // Plots.jl/GR puts title text or <title>; avoid generic tags
    const m = String(svgText).match(/<title>([^<]+)<\/title>/i);
    if (m && m[1] && !/^(svg|gr|gks)$/i.test(m[1].trim())) {
      return m[1].trim();
    }
    return "";
  }

  function inferTitleFromCode(code) {
    const m = String(code || "").match(/title\s*=\s*"([^"]+)"/);
    return m ? m[1] : "";
  }

  function renderPlotHtml(plotObj) {
    if (!plotObj) return "";
    if (plotObj.format === "svg" && plotObj.svg) {
      return `<div class="res-plot-wrap">${plotObj.svg}</div>`;
    }
    if (plotObj.dataUrl) {
      return `<div class="res-plot-wrap"><img src="${escHtml(plotObj.dataUrl)}" alt="${escHtml(plotObj.title || "Simulation result")}" /></div>`;
    }
    return "";
  }

  function createResultsDock(opts) {
    const {
      dockEl,
      titleEl,
      srcEl,
      legendEl,
      bodyEl,
      prevBtn,
      expandBtn,
      openModalFn,
    } = opts;

    let currentEntry = null; // { cellIdx, count, plot, prev }
    let showingPrev = false;

    function emptyHtml() {
      return (
        `<div class="res-empty"><div>` +
        `<div class="ghost-axes" aria-hidden="true"></div>` +
        `<b>No graph yet.</b><br>` +
        `Run a cell that plots results and the output appears here.` +
        `</div></div>`
      );
    }

    function render() {
      if (!currentEntry || !currentEntry.plot) {
        titleEl.textContent = "";
        srcEl.textContent = "";
        if (legendEl) legendEl.innerHTML = "";
        bodyEl.innerHTML = emptyHtml();
        if (prevBtn) {
          prevBtn.disabled = true;
          prevBtn.setAttribute("aria-pressed", "false");
        }
        if (expandBtn) expandBtn.disabled = true;
        return;
      }

      const activePlot =
        showingPrev && currentEntry.prev ? currentEntry.prev : currentEntry.plot;
      const hasPrev = Boolean(currentEntry.prev);
      titleEl.textContent = activePlot.title || `Cell ${currentEntry.cellIdx + 1} plot`;
      srcEl.textContent =
        currentEntry.count != null
          ? `cell ${currentEntry.cellIdx + 1}, run ${currentEntry.count}`
          : `cell ${currentEntry.cellIdx + 1}`;

      if (legendEl) {
        legendEl.innerHTML = showingPrev
          ? '<span class="res-prev-tag">Showing previous run</span>'
          : "";
      }

      bodyEl.innerHTML = renderPlotHtml(activePlot);

      if (prevBtn) {
        prevBtn.disabled = !hasPrev;
        prevBtn.setAttribute("aria-pressed", String(showingPrev && hasPrev));
        prevBtn.title = hasPrev
          ? showingPrev
            ? "Switch back to current plot"
            : "Compare with previous plot from this cell"
          : "Re-run this cell after editing to compare plots";
      }
      if (expandBtn) expandBtn.disabled = false;
    }

    function setResult(entry, { flash = true } = {}) {
      currentEntry = entry || null;
      showingPrev = false;
      render();
      if (flash && dockEl && currentEntry && currentEntry.plot) {
        dockEl.classList.remove("flash");
        dockEl.offsetWidth;
        dockEl.classList.add("flash");
      }
    }

    function togglePrev() {
      if (!currentEntry || !currentEntry.prev) return;
      showingPrev = !showingPrev;
      render();
    }

    function downloadPlot(plotObj) {
      if (!plotObj) return;
      let href = "";
      let filename = "mitchell-lab-plot";
      let revoke = false;
      if (plotObj.format === "svg" && plotObj.svg) {
        const blob = new Blob([plotObj.svg], { type: "image/svg+xml;charset=utf-8" });
        href = URL.createObjectURL(blob);
        filename += ".svg";
        revoke = true;
      } else if (plotObj.dataUrl) {
        href = plotObj.dataUrl;
        filename += plotObj.format === "jpeg" ? ".jpg" : ".png";
      }
      if (!href) return;
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revoke) setTimeout(() => URL.revokeObjectURL(href), 2000);
    }

    function openFullscreen() {
      if (!currentEntry || !currentEntry.plot || typeof openModalFn !== "function") return;
      const activePlot =
        showingPrev && currentEntry.prev ? currentEntry.prev : currentEntry.plot;
      const modalTitle = activePlot.title || `Cell ${currentEntry.cellIdx + 1} Result`;
      const bodyHtml =
        `<div style="position:relative;width:100%;height:100%;display:flex;flex-direction:column;gap:10px">` +
        `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none">` +
        `<span style="font-size:12.5px;color:var(--ink-3)">${
          showingPrev ? "Previous run" : "Current run"
        } · Cell ${currentEntry.cellIdx + 1}${currentEntry.count != null ? `, run ${currentEntry.count}` : ""}</span>` +
        `<button type="button" class="k-act-btn" id="modal-dl-plot">Download ${
          activePlot.format === "svg" ? "SVG" : "PNG"
        }</button>` +
        `</div>` +
        `<div style="position:relative;flex:1;min-height:0">${renderPlotHtml(activePlot)}</div>` +
        `</div>`;
      const modal = openModalFn(modalTitle, bodyHtml, { bodyClass: "chartbox" });
      const dlBtn = modal.el.querySelector("#modal-dl-plot");
      if (dlBtn) dlBtn.addEventListener("click", () => downloadPlot(activePlot));
    }

    function createChip(cellIdx, plotObj, onSelect) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "plot-chip";
      const label = plotObj.title || `Cell ${cellIdx + 1} plot`;
      const thumbHtml =
        plotObj.format === "svg" && plotObj.svg
          ? `<span class="chip-svg" style="display:inline-flex;width:76px;height:48px;overflow:hidden;border:1px solid #eef0f3;border-radius:4px;background:#fafbfc;align-items:center;justify-content:center">${plotObj.svg}</span>`
          : `<img class="chip-img" src="${escHtml(plotObj.dataUrl || "")}" alt="${escHtml(label)}" />`;
      btn.innerHTML =
        `${thumbHtml}` +
        `<span class="nm">${escHtml(label)}</span>` +
        `<span class="go">shown in Results ↗</span>`;
      btn.addEventListener("click", () => onSelect(cellIdx));
      return btn;
    }

    if (prevBtn) prevBtn.addEventListener("click", togglePrev);
    if (expandBtn) expandBtn.addEventListener("click", openFullscreen);

    render();

    return {
      setResult,
      clear: () => setResult(null, { flash: false }),
      createChip,
      enrichPlotMeta(plotObj, cellCode) {
        if (!plotObj) return plotObj;
        const title =
          plotObj.title || extractTitleFromSvg(plotObj.svg) || inferTitleFromCode(cellCode) || "Simulation output";
        return Object.assign({}, plotObj, { title });
      },
    };
  }

  root.StudioResultsDock = { createResultsDock };
})(window);
