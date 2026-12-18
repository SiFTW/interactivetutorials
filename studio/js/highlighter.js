/**
 * StudioHighlighter — Golden gliding spotlight, typed inline step comments,
 * token highlights, and offscreen jump pills (adapted from Ibrahim Amro's prototype).
 */
(function (root) {
  "use strict";

  function reducedMotion() {
    return (
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function createHighlighter() {
    let cur = null;
    const boxes = new Map();
    let gen = 0;

    function boxFor(container) {
      let entry = boxes.get(container);
      if (!entry || !entry.box.isConnected) {
        const layer = container.querySelector(":scope > .hl-layer");
        if (!layer) return null;
        const box = document.createElement("div");
        box.className = "hl-box";
        const tag = document.createElement("div");
        tag.className = "hl-tag";
        layer.appendChild(box);
        layer.appendChild(tag);
        entry = { box, tag, shown: false };
        boxes.set(container, entry);
      }
      return entry;
    }

    function place(entry, rect, instant, fastResize) {
      const { box, tag } = entry;
      if (instant) {
        box.classList.add("instant");
        tag.style.transition = "opacity .3s ease";
      } else if (fastResize) {
        box.style.transitionDuration = "200ms, 200ms, 200ms, .3s";
        tag.style.transitionDuration = "200ms, .3s";
      }
      box.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
      box.style.width = `${rect.w}px`;
      box.style.height = `${rect.h}px`;
      tag.style.transform = `translate(${rect.x}px, ${Math.max(0, rect.y - 20)}px)`;
      if (instant || fastResize) {
        box.offsetWidth;
        requestAnimationFrame(() => {
          box.classList.remove("instant");
          box.style.transitionDuration = "";
          tag.style.transition = "";
          tag.style.transitionDuration = "";
        });
      }
    }

    function hideBox(entry) {
      if (!entry) return;
      entry.box.classList.remove("on");
      entry.tag.classList.remove("on");
      entry.shown = false;
    }

    function hide() {
      boxes.forEach((entry) => hideBox(entry));
      checkOffscreen();
    }

    async function clearDecorations(animate) {
      const prev = cur;
      if (!prev) return;
      cur = null;
      (prev.marks || []).forEach((m) => {
        try {
          m.clear();
        } catch (_e) {
          // ignore
        }
      });
      if (prev.rangeMarker) {
        try {
          prev.rangeMarker.clear();
        } catch (_e) {
          // ignore
        }
      }
      const widgets = prev.widgets || [];
      if (widgets.length) {
        if (animate && !reducedMotion()) {
          widgets.forEach((w) => {
            w.node.style.height = `${w.node.offsetHeight}px`;
          });
          document.body.offsetWidth;
          widgets.forEach((w) => {
            w.node.style.height = "0px";
            w.node.style.opacity = "0";
          });
          await pause(200);
        }
        widgets.forEach((w) => {
          try {
            w.widget.clear();
          } catch (_e) {
            // ignore
          }
        });
      }
    }

    function resolveLines(cm, target, startFrom) {
      const total = cm.lineCount();
      const findLine = (needle, after) => {
        for (let i = after || 0; i < total; i++) {
          if (cm.getLine(i).includes(needle)) return i;
        }
        return -1;
      };
      if (!target || target.whole) {
        return { a: 0, b: Math.max(0, total - 1), whole: true };
      }
      let a = target.from ? findLine(target.from, startFrom || 0) : 0;
      if (a < 0) return { a: 0, b: Math.max(0, total - 1), whole: true };
      let b = target.to ? findLine(target.to, a) : a;
      if (b < 0) b = a;
      return { a, b, whole: false };
    }

    function rectFor(item) {
      if (!item || !item.container) return null;
      const cont = item.container;
      const cRect = cont.getBoundingClientRect();
      const ox = -cRect.left + cont.scrollLeft;
      const oy = -cRect.top + cont.scrollTop;
      const target = item.target;

      if (target.files) {
        const rows = Array.from(cont.querySelectorAll('.file-row[data-starter="1"]'));
        const list = rows.length ? rows : Array.from(cont.querySelectorAll(".file-row")).slice(0, 5);
        if (!list.length) return null;
        const first = list[0].getBoundingClientRect();
        const last = list[list.length - 1].getBoundingClientRect();
        return {
          x: first.left + ox + 3,
          y: first.top + oy - 2,
          w: Math.max(20, first.width - 6),
          h: Math.max(24, last.bottom - first.top + 4),
        };
      }

      if (target.output) {
        const outEl = item.outEl;
        if (!outEl || !outEl.children.length) return null;
        const oRect = outEl.getBoundingClientRect();
        return {
          x: oRect.left + ox - 4,
          y: oRect.top + oy - 3,
          w: oRect.width + 8,
          h: oRect.height + 6,
        };
      }

      const cm = item.cm;
      if (!cm) return null;
      const wrapRect = cm.getWrapperElement().getBoundingClientRect();
      let fromLine = null;
      let toLine = null;
      let whole = Boolean(item.lines && item.lines.whole);
      if (item.rangeMarker && !whole) {
        const range = item.rangeMarker.find();
        if (range) {
          fromLine = range.from.line;
          toLine = range.to.line;
        } else {
          whole = true;
        }
      }
      if (whole || fromLine == null) {
        return {
          x: wrapRect.left + ox - 6,
          y: wrapRect.top + oy - 5,
          w: wrapRect.width + 12,
          h: wrapRect.height + 10,
        };
      }
      const topY = cm.heightAtLine(fromLine, "window", true);
      const handle = cm.getLineHandle(toLine);
      const botY = cm.heightAtLine(toLine, "window", true) + (handle ? handle.height : 20);
      return {
        x: wrapRect.left + ox - 6,
        y: topY + oy - 3,
        w: wrapRect.width + 12,
        h: Math.max(22, botY - topY + 6),
      };
    }

    function scrollTo(container, rect, smooth) {
      const vh = container.clientHeight;
      let st = container.scrollTop;
      if (rect.h > vh - 68 || rect.y < st + 34) {
        st = rect.y - 34;
      } else if (rect.y + rect.h > st + vh - 34) {
        st = rect.y + rect.h - vh + 34;
      }
      st = Math.max(0, st);
      if (Math.abs(st - container.scrollTop) > 2) {
        container.scrollTo({ top: st, behavior: smooth && !reducedMotion() ? "smooth" : "auto" });
      }
    }

    function checkOffscreen() {
      if (!cur || !cur.offscreenPills) return;
      const { top: topPill, bottom: botPill } = cur.offscreenPills;
      if (!topPill || !botPill) return;
      if (!cur.rect || cur.target.files) {
        topPill.classList.remove("show");
        botPill.classList.remove("show");
        return;
      }
      const cont = cur.container;
      const r = cur.rect;
      topPill.classList.toggle("show", r.y + r.h < cont.scrollTop + 6);
      botPill.classList.toggle("show", r.y > cont.scrollTop + cont.clientHeight - 6);
    }

    function scrollIntoView() {
      if (!cur) return;
      if (cur.target.file && typeof cur.activateFileTab === "function") {
        cur.activateFileTab(cur.target.file);
      } else if (!cur.target.files && typeof cur.activateNotebookTab === "function") {
        cur.activateNotebookTab();
      }
      if (cur.target.files && typeof cur.openFilesSidebar === "function") {
        cur.openFilesSidebar();
      }
      const rect = rectFor(cur);
      if (rect) {
        scrollTo(cur.container, rect, true);
      }
      const entry = boxes.get(cur.container);
      if (entry && entry.box.animate) {
        entry.box.animate(
          [
            { boxShadow: "0 0 0 1.5px #efb400, 0 0 0 14px rgba(255,212,59,.45)" },
            { boxShadow: "0 0 0 1.5px #efb400, 0 0 0 7px rgba(255,212,59,.22)" },
          ],
          { duration: 700, easing: "ease-out" }
        );
      }
    }

    async function typeComments(widgets, myGen) {
      if (!widgets.length) return;
      if (reducedMotion()) {
        widgets.forEach((w) => {
          w.typed.textContent = w.full;
          w.rest.textContent = "";
          w.widget.changed();
        });
        return;
      }
      for (const w of widgets) {
        if (myGen !== gen) return;
        w.node.classList.add("typing");
        const step = Math.max(1, Math.ceil(w.full.length / 40));
        for (let i = 0; i <= w.full.length; i += step) {
          if (myGen !== gen) return;
          w.typed.textContent = w.full.slice(0, i);
          w.rest.textContent = w.full.slice(i);
          refresh(true);
          await pause(15);
        }
        w.typed.textContent = w.full;
        w.rest.textContent = "";
        w.node.classList.remove("typing");
        refresh(true);
      }
    }

    async function show(stepSpec, ctx) {
      const myGen = ++gen;
      const target = stepSpec && stepSpec.target;
      const sameTarget = Boolean(
        cur &&
          target &&
          ((target.files && cur.target.files) ||
            (target.file && cur.target.file === target.file) ||
            (!target.file && !target.files && target.cell === cur.target.cell && Boolean(target.output) === Boolean(cur.target.output)))
      );

      await clearDecorations(sameTarget);
      if (myGen !== gen) return;

      if (!target) {
        hide();
        return;
      }

      let container = null;
      let cm = null;
      let outEl = null;

      if (target.files) {
        if (ctx.openFilesSidebar) ctx.openFilesSidebar();
        container = ctx.fileListEl;
      } else if (target.file) {
        if (ctx.openFileTab) await ctx.openFileTab(target.file);
        if (myGen !== gen) return;
        const fPanel = ctx.getFilePanel && ctx.getFilePanel(target.file);
        if (fPanel) {
          container = fPanel.scrollEl;
          cm = fPanel.cm;
        }
      } else {
        if (ctx.activateNotebookTab) ctx.activateNotebookTab();
        const cellObj = ctx.cells && ctx.cells[target.cell];
        if (cellObj) {
          container = ctx.nbScrollEl;
          cm = cellObj.cm;
          outEl = cellObj.outEl;
          if (ctx.setActiveCell) ctx.setActiveCell(target.cell);
        }
      }

      if (!container) {
        hide();
        return;
      }

      // Hide boxes in any other containers
      boxes.forEach((entry, k) => {
        if (k !== container) hideBox(entry);
      });

      let lines = null;
      let rangeMarker = null;
      const marks = [];
      const widgets = [];

      if (cm && !target.output && !target.files) {
        lines = resolveLines(cm, target, 0);
        if (!lines.whole) {
          const endLen = (cm.getLine(lines.b) || "").length;
          rangeMarker = cm.markText(
            { line: lines.a, ch: 0 },
            { line: lines.b, ch: endLen },
            { inclusiveLeft: true, inclusiveRight: true }
          );
        }

        // Inline expression tokens
        (stepSpec.tokens || []).forEach((tok) => {
          const pos = resolveLines(cm, { from: tok.at, to: tok.at }, lines.a);
          const lineStr = cm.getLine(pos.a) || "";
          let chStart = -1;
          let chLen = 0;
          if (tok.text) {
            chStart = lineStr.indexOf(tok.text);
            chLen = tok.text.length;
          } else if (tok.re) {
            const m = lineStr.match(new RegExp(tok.re));
            if (m) {
              const targetSub = m[1] != null ? m[1] : m[0];
              chStart = m[1] != null ? m.index + m[0].indexOf(m[1]) : m.index;
              chLen = targetSub.length;
            }
          }
          if (chStart >= 0 && chLen > 0) {
            marks.push(
              cm.markText(
                { line: pos.a, ch: chStart },
                { line: pos.a, ch: chStart + chLen },
                { className: "hl-token" }
              )
            );
          }
        });

        // Inline typed step comment widgets
        const prefix = ctx.commentPrefix || "#";
        (stepSpec.comments || []).forEach((c) => {
          const pos = resolveLines(cm, { from: c.at, to: c.at }, lines.a);
          const lineNum = pos.a;
          const indent = ((cm.getLine(lineNum) || "").match(/^\s*/) || [""])[0];
          const node = document.createElement("div");
          node.className = "hl-comment";
          const txt = String(c.text || "");
          node.innerHTML = `${escHtml(indent)}<span class="hash">${escHtml(prefix)} </span><span class="note"><span class="typed"></span><span class="rest">${escHtml(txt)}</span></span>`;
          const widget = cm.addLineWidget(lineNum, node, { above: true, noHScroll: false });
          widgets.push({
            node,
            widget,
            typed: node.querySelector(".typed"),
            rest: node.querySelector(".rest"),
            full: txt,
          });
        });
      }

      cur = {
        target,
        container,
        cm,
        outEl,
        lines,
        rangeMarker,
        marks,
        widgets,
        rect: null,
        offscreenPills: ctx.offscreenPills,
        openFilesSidebar: ctx.openFilesSidebar,
        activateFileTab: ctx.openFileTab,
        activateNotebookTab: ctx.activateNotebookTab,
      };

      const entry = boxFor(container);
      if (entry) {
        entry.tag.textContent = `Step ${(ctx.stepIdx || 0) + 1}`;
        const rect = rectFor(cur);
        cur.rect = rect;
        if (rect) {
          const wasShown = entry.shown;
          place(entry, rect, !wasShown, false);
          entry.box.classList.add("on");
          entry.tag.classList.add("on");
          entry.shown = true;
          scrollTo(container, rect, Boolean(wasShown));
        } else {
          hideBox(entry);
        }
      }
      checkOffscreen();

      if (widgets.length) {
        await pause(reducedMotion() ? 0 : 120);
        if (myGen === gen) {
          await typeComments(widgets, myGen);
        }
      }
    }

    function refresh(fastResize) {
      if (!cur) return;
      const entry = boxFor(cur.container);
      if (!entry) return;
      const rect = rectFor(cur);
      cur.rect = rect;
      if (rect) {
        place(entry, rect, !entry.shown, Boolean(fastResize));
        entry.box.classList.add("on");
        entry.tag.classList.add("on");
        entry.shown = true;
      } else {
        hideBox(entry);
      }
      checkOffscreen();
    }

    return {
      show,
      hide,
      refresh,
      scrollIntoView,
      checkOffscreen,
      getCurrent: () => cur,
      reset() {
        gen++;
        clearDecorations(false);
        boxes.forEach((entry) => hideBox(entry));
        boxes.clear();
      },
    };
  }

  root.StudioHighlighter = { createHighlighter };
})(window);
