const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const app = fs.readFileSync(path.join(__dirname, "..", "wilayah.js"), "utf8")
  .replace(/\nloadWilayahInsight\(\);\s*$/, "");

function loadApp() {
  const document = { querySelector: () => null, addEventListener() {} };
  return vm.runInNewContext(`${app}
    ({ buildCabangSnapshots, buildWilayahSnapshots, wilayahState, wilayahMetrics, wilayahFmtBranchScore,
       renderRankMetricCell, sortRowsBySubMetric, scoreDelta });
  `, { document });
}

function progres(date, code, values = ["5", "1.98", "8.94", "4"], total = "19,9") {
  return {
    tgl_data: date,
    "Kode Kantor": code,
    Kategori: code === "905" ? "WIL" : "KCI",
    "Bobot Duplikasi TK Non Aktif": values[0],
    "Bobot Kelengkapan PKBU": values[1],
    "Bobot Kelengkapan TK Aktif": values[2],
    "Bobot Kelengkapan TK Non Aktif": values[3],
    "Total Bobot": total,
  };
}

function igi(date, code, values = ["5", "1,978", "8,941", "4"]) {
  return {
    tgl_proses: date, kode_kantor: code,
    nilai_dup_na: values[0], nilai_kel_pkbu: values[1],
    nilai_kel_tk_aktif: values[2], nilai_kel_tk_na: values[3],
    nilai: "0",
  };
}

test("cabang sums the four IGI scores for the same code and date, not either sheet's total", () => {
  const { buildCabangSnapshots, buildWilayahSnapshots } = loadApp();
  const rows = [
    progres("16-11-2026", "L04"),
    progres("16-11-2026", "905", ["5", "1", "8", "4"], "17,9"),
    progres("16-11-2026", "L06"),
  ];
  const [matched, unmatched] = buildCabangSnapshots(rows, [
    igi("15-11-2026", "L04", ["0", "0", "0", "0"]),
    igi("16-11-2026", "l04", ["5", "1,978", "8.941", "-0,123"]),
  ]);
  assert.equal(matched.scores.nilai, 15.796);
  assert.equal(matched.scores.kel_tk_na, -0.123);
  assert.equal(unmatched.scores.nilai, 19.92);
  assert.equal(buildWilayahSnapshots(rows)[0].scores.nilai, 17.9);
});

test("a missing or invalid IGI component falls back to the four Progres parameters", () => {
  const { buildCabangSnapshots } = loadApp();
  const rows = [progres("16-11-2026", "L04", ["0", "0", "8,923", "4"], "0")];
  const [branch] = buildCabangSnapshots(rows, [
    igi("16-11-2026", "L04", ["5", "", "8,941", "4"]),
  ]);
  assert.equal(branch.scores.nilai, 12.923);
  assert.equal(branch.scores.dup_na, 0);
});

test("total and progress display and sort by the unrounded branch sums", () => {
  const app = loadApp();
  const dates = ["15-11-2026", "16-11-2026"];
  const rows = dates.flatMap((date) => ["L04", "L06"].map((code) => progres(date, code)));
  app.wilayahState.branchSnapshots = app.buildCabangSnapshots(rows, [
    igi(dates[0], "L04"), igi(dates[1], "L04", ["5", "1,978", "8,942", "4"]),
    igi(dates[0], "L06"), igi(dates[1], "L06"),
  ]);
  const latest = app.wilayahState.branchSnapshots.filter((row) => row.date === dates[1]);
  const sorted = app.sortRowsBySubMetric(latest, { metricKey: "nilai", part: "score", direction: "desc" });
  assert.equal(sorted[0].code, "L04");
  assert.equal(app.scoreDelta("L04", "nilai", dates[1], dates[0]), 0.001);
  assert.equal(app.scoreDelta("L06", "nilai", dates[1], dates[0]), 0);
  const html = app.renderRankMetricCell(sorted[0], app.wilayahMetrics[0], dates[0], app.wilayahFmtBranchScore);
  assert.match(html, /<strong>19,92<\/strong>/);
  assert.match(html, /class="tag good">\+0,001<\/span>/);
});
