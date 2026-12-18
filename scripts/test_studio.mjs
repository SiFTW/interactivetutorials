import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function loadStudioData(bundleDir) {
  const code = fs.readFileSync(path.join(bundleDir, "data.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  assert.ok(sandbox.window.__STUDIO_DATA__, `window.__STUDIO_DATA__ missing in ${bundleDir}`);
  return sandbox.window.__STUDIO_DATA__;
}

function loadChapterMap(jsFile) {
  const code = fs.readFileSync(jsFile, "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox);
  assert.ok(sandbox.window.__STUDIO_CHAPTER_MAP__, `window.__STUDIO_CHAPTER_MAP__ missing in ${jsFile}`);
  return sandbox.window.__STUDIO_CHAPTER_MAP__;
}

function validateCourseBundle(courseLabel, pubDir, expectedTutorials, expectedParts) {
  const studioDir = path.join(pubDir, "studio");
  const requiredFiles = [
    "index.html",
    "data.js",
    "chapter-map.json",
    "assets/fonts.css",
    "assets/studio.css",
    "assets/codemirror-bundle.js",
    "js/kernel-client.js",
    "js/highlighter.js",
    "js/results-dock.js",
    "js/studio-app.js",
  ];
  for (const rel of requiredFiles) {
    assert.ok(
      fs.existsSync(path.join(studioDir, rel)),
      `${courseLabel}: missing studio asset ${rel}`
    );
  }

  const data = loadStudioData(studioDir);
  assert.equal(data.tutorials.length, expectedTutorials, `${courseLabel}: tutorial count`);
  assert.equal(Object.keys(data.parts).length, expectedParts, `${courseLabel}: chapter part count`);

  const imgSrcRe = /<img[^>]+src="([^"]+)"/gi;
  for (const [pid, part] of Object.entries(data.parts)) {
    assert.ok(Array.isArray(part.cells) && part.cells.length >= 1, `${courseLabel} ${pid}: needs >= 1 cell`);
    assert.ok(Array.isArray(part.steps) && part.steps.length >= 1, `${courseLabel} ${pid}: needs >= 1 step`);
    assert.ok(part.kernel === "julia" || part.kernel === "python3", `${courseLabel} ${pid}: invalid kernel ${part.kernel}`);

    for (let si = 0; si < part.steps.length; si++) {
      const st = part.steps[si];
      assert.ok(st.title, `${courseLabel} ${pid} step ${si}: missing title`);
      const h = st.html || "";
      assert.ok(!h.includes("data-apply="), `${courseLabel} ${pid} step ${si}: leftover data-apply attribute`);
      assert.ok(!/<hr\b/i.test(h), `${courseLabel} ${pid} step ${si}: leftover <hr> divider`);
      const plain = h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      assert.ok(plain.length > 0 || /<(img|svg|figure|table)\b/i.test(h), `${courseLabel} ${pid} step ${si}: empty slide HTML`);
      assert.ok(!h.includes("mitchell-open-lab-inline"), `${courseLabel} ${pid} step ${si}: unconverted mitchell-open-lab-inline`);
      assert.ok(!h.includes("mitchell-lab-target"), `${courseLabel} ${pid} step ${si}: leftover mitchell-lab-target`);
      assert.ok(!h.includes("image-reference"), `${courseLabel} ${pid} step ${si}: leftover clickable image-reference anchor`);
      assert.ok(!/Activate Live Editable/i.test(h), `${courseLabel} ${pid} step ${si}: classic-book Activate Live wording`);
      assert.ok(!/Present Slides/i.test(h), `${courseLabel} ${pid} step ${si}: classic-book Present Slides wording`);

      if (pid.startsWith("t9") || pid.startsWith("t10")) {
        assert.equal((st.solutions || []).length, 0, `${courseLabel} ${pid} step ${si}: unexpected worked solution button`);
      }

      for (const sol of st.solutions || []) {
        assert.equal(sol.solutionIndex, undefined, `${courseLabel} ${pid} step ${si}: unresolved solutionIndex`);
        assert.ok(
          (typeof sol.replaceCode === "string" && sol.replaceCode.trim().length > 0) ||
            (Array.isArray(sol.patch) && sol.patch.length > 0),
          `${courseLabel} ${pid} step ${si}: solution needs replaceCode or non-empty patch`
        );
        if (sol.replaceCode != null) {
          assert.ok(sol.replaceCode.trim().length > 0, `${courseLabel} ${pid} step ${si}: empty solution replaceCode`);
          assert.ok(!/^\s*['"]?\s*\(\s*\n/m.test(sol.replaceCode), `${courseLabel} ${pid} step ${si}: corrupted solution formatting`);
          // Pygments token-per-line bug turned short blocks into hundreds of 1-token lines
          const lines = sol.replaceCode.split("\n");
          const avgLen = sol.replaceCode.length / Math.max(1, lines.length);
          assert.ok(lines.length < 15 || avgLen >= 10, `${courseLabel} ${pid} step ${si}: suspicious token-per-line solution (lines=${lines.length}, avg=${avgLen.toFixed(1)})`);
        }
        if (Array.isArray(sol.patch)) {
          for (const p of sol.patch) {
            assert.ok(!String(p.replace || "").trimEnd().includes("\n"), `${courseLabel} ${pid} step ${si}: multiline newline artifact in single-line patch`);
          }
        }
      }

      const t = st.target;
      if (t && t.cell != null) {
        assert.ok(
          Number.isInteger(t.cell) && t.cell >= 0 && t.cell < part.cells.length,
          `${courseLabel} ${pid} step ${si}: target.cell=${t.cell} out of bounds (cells=${part.cells.length})`
        );
        const cellCode = part.cells[t.cell];
        for (const sol of st.solutions || []) {
          let nextCode = cellCode;
          if (sol.replaceCode != null) {
            nextCode = sol.replaceCode;
          } else if (Array.isArray(sol.patch)) {
            for (const p of sol.patch) {
              assert.ok(nextCode.includes(p.find), `${courseLabel} ${pid} step ${si}: patch.find missing in cell ${t.cell}`);
              nextCode = nextCode.replace(p.find, p.replace);
            }
          }
          assert.notEqual(nextCode, cellCode, `${courseLabel} ${pid} step ${si}: solution left cell ${t.cell} unchanged`);
        }
        if (t.from) {
          assert.ok(cellCode.includes(t.from), `${courseLabel} ${pid} step ${si}: target.from not in cell ${t.cell}`);
        }
        if (t.to) {
          assert.ok(cellCode.includes(t.to), `${courseLabel} ${pid} step ${si}: target.to not in cell ${t.cell}`);
        }
        for (const cm of st.comments || []) {
          assert.ok(cellCode.includes(cm.at), `${courseLabel} ${pid} step ${si}: comment.at='${cm.at}' missing in cell ${t.cell}`);
        }
        for (const tk of st.tokens || []) {
          assert.ok(cellCode.includes(tk.at), `${courseLabel} ${pid} step ${si}: token.at='${tk.at}' missing in cell ${t.cell}`);
          if (tk.text) {
            assert.ok(cellCode.includes(tk.text), `${courseLabel} ${pid} step ${si}: token.text='${tk.text}' missing in cell ${t.cell}`);
          } else if (tk.re) {
            const matchedLine = cellCode.split("\n").find((l) => l.includes(tk.at)) || "";
            assert.ok(new RegExp(tk.re).test(matchedLine), `${courseLabel} ${pid} step ${si}: token.re='${tk.re}' did not match line '${matchedLine}'`);
          }
        }
      }

      // Check local image paths exist on disk
      let m;
      while ((m = imgSrcRe.exec(h)) !== null) {
        const src = m[1];
        if (src.startsWith("data:") || src.startsWith("http://") || src.startsWith("https://")) continue;
        const resolved = path.resolve(studioDir, src);
        assert.ok(fs.existsSync(resolved), `${courseLabel} ${pid} step ${si}: missing image ${src} -> ${resolved}`);
      }
    }

    if (part.kernel === "julia") {
      part.cells.forEach((cellCode, ci) => {
        assert.ok(!/^const\s+/m.test(cellCode), `${courseLabel} ${pid} cell ${ci}: top-level const breaks re-run idempotency`);
      });
    }
  }
  return data;
}

test("ODE Tutorials Split-Screen Studio bundle is complete and valid", () => {
  const pubDir = path.join(REPO_ROOT, "publish", "tutorials");
  const data = validateCourseBundle("ODE", pubDir, 11, 27);
  assert.equal(data.courseId, "ode");

  for (const pid of ["t9p1", "t9p2", "t10p1", "t10p2", "t11p1", "t11p2"]) {
    const p = data.parts[pid];
    assert.ok(p, `Missing BTNCAD part ${pid}`);
    assert.equal(p.workdir, "multiscale_btncad", `${pid} workdir`);
    assert.equal(p.notebook, "multiscale_btncad/runMM_tutorial.ipynb", `${pid} notebook`);
    assert.equal(p.cells.length, 30, `${pid} should expose all 30 runMM_tutorial code cells`);
  }

  // Ensure curated T1-T2 still keep interactive solution patches
  assert.ok(
    data.parts.t1p1.steps.some((s) => Array.isArray(s.solutions) && s.solutions.length > 0),
    "t1p1 should include curated interactive solution patches"
  );

  // Classic chapter map matches all 27 ODE chapters
  const map = loadChapterMap(path.join(pubDir, "_static", "studio-map.js"));
  assert.equal(Object.keys(map).length, 27);
  for (const pid of Object.values(map)) {
    assert.ok(data.parts[pid], `Chapter map points to missing ODE part ${pid}`);
  }
});

test("BSMS SSC Split-Screen Studio bundle is complete and selects Python/Julia kernels properly", () => {
  const pubDir = path.join(REPO_ROOT, "publish", "ssc");
  const data = validateCourseBundle("SSC", pubDir, 6, 18);
  assert.equal(data.courseId, "ssc");

  for (const [pid, part] of Object.entries(data.parts)) {
    if (part.original.includes("molecular-dynamics/")) {
      assert.equal(part.kernel, "python3", `${pid} MD chapter must run Python 3`);
    } else {
      assert.equal(part.kernel, "julia", `${pid} non-MD chapter must run Julia`);
    }
  }

  const map = loadChapterMap(path.join(pubDir, "_static", "studio-map.js"));
  assert.equal(Object.keys(map).length, 18);
  for (const pid of Object.values(map)) {
    assert.ok(data.parts[pid], `Chapter map points to missing SSC part ${pid}`);
  }
});

test("Credits to Mitchell Lab and Ibrahim Amro appear in Studio UI and Classic Book intros", () => {
  const appJs = fs.readFileSync(path.join(REPO_ROOT, "studio", "js", "studio-app.js"), "utf8");
  assert.match(appJs, /home-credit/);
  assert.match(appJs, /Mitchell Lab/);
  assert.match(appJs, /Ibrahim Amro/);

  for (const introPath of [
    path.join(REPO_ROOT, "book", "intro.md"),
    path.join(REPO_ROOT, "ssc", "intro.md"),
  ]) {
    const md = fs.readFileSync(introPath, "utf8");
    assert.match(md, /Mitchell Lab/, `${introPath} missing Mitchell Lab credit`);
    assert.match(md, /Ibrahim Amro/, `${introPath} missing Ibrahim Amro credit`);
    assert.match(md, /\.\/studio\/#\//, `${introPath} missing Split-Screen Studio link`);
  }

  for (const builtHtml of [
    path.join(REPO_ROOT, "publish", "tutorials", "tutorial-1", "01-running-the-toy-model.html"),
    path.join(REPO_ROOT, "publish", "ssc", "molecular-dynamics", "02-exploring-pdb-structures.html"),
  ]) {
    const html = fs.readFileSync(builtHtml, "utf8");
    assert.match(html, /studio-map\.js/, `${builtHtml} should load studio-map.js`);
  }
});
