const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "progress.js"), "utf8");
const definitions = source.slice(0, source.indexOf('\nels.officeModeFilter.addEventListener("change"'));

function app() {
  return vm.runInNewContext(`${definitions}
    ({ state, calculateIgiTotalScores, formatTotalScore, renderTotalScoreCard,
       renderTotalScoreChangeTag, trendPointFields, getTotalScoreDelta });
  `, { document: { querySelector: () => null } });
}

const purwokerto = {
  kode_kantor: "L09", tgl_proses: "19-11-2026", nilai: "20",
  nilai_dup_na: "5", nilai_kel_pkbu: "2", nilai_kel_tk_aktif: "8,995", nilai_kel_tk_na: "4",
};

test("branch total comes from precise parameter values, not the rounded total column", () => {
  const { calculateIgiTotalScores } = app();
  const [row] = calculateIgiTotalScores([purwokerto]);
  assert.equal(row.nilai, 19.995);
  assert.equal(row.nilai_kel_tk_aktif, "8,995");
  assert.equal(purwokerto.nilai, "20");
});

test("total-score display omits trailing zeros, keeps up to five decimals, and never rounds a score up", () => {
  const { formatTotalScore } = app();
  for (const [value, expected] of [
    [19.995, "19,995"], [19.996, "19,996"], ["19,995", "19,995"], [19.99, "19,99"],
    [20, "20"], [0, "0"], [24.6, "24,6"], [-0.123, "-0,123"],
    [-0.001, "-0,001"], [-0.0000001, "0"], [19.999999, "19,99999"], [19.9951239, "19,99512"],
    ["19.9420000", "19,942"], ["19,9420000", "19,942"], [19.90001, "19,90001"],
  ]) assert.equal(formatTotalScore(value), expected);
});

test("missing parameter data and the Kanwil row retain their source total", () => {
  const { calculateIgiTotalScores } = app();
  const rows = calculateIgiTotalScores([
    { ...purwokerto, nilai_kel_tk_na: "" },
    { ...purwokerto, kode_kantor: "905" },
  ]);
  assert.deepEqual(Array.from(rows, (row) => row.nilai), ["20", "20"]);
});

test("card, office table, and total-score chart labels consistently omit trailing zeros", () => {
  const ui = app();
  const [row] = ui.calculateIgiTotalScores([purwokerto]);
  const card = ui.renderTotalScoreCard(row, null);
  assert.match(card, /Nilai asli: 19,995 poin">19,995<\/strong>/);
  assert.equal((card.match(/19,995 dari 20/g) ?? []).length, 2);
  ui.state.igiRows = [row];
  assert.match(ui.renderTotalScoreChangeTag(row), /Nilai asli: 19,995 poin">19,995<\/span>/);
  const step = { score: row.nilai, burden: 5, scoreDelta: null, burdenDelta: null };
  assert.equal(ui.trendPointFields(step, "Progres TK", true)[0].value, "19,995");
});

test("progress calculations retain the raw decimal precision behind the display", () => {
  const ui = app();
  ui.state.igiRows = ui.calculateIgiTotalScores([
    { ...purwokerto, tgl_proses: "17-11-2026", nilai_kel_tk_aktif: "8,996" },
    purwokerto,
  ]);
  assert.ok(Math.abs(ui.getTotalScoreDelta(ui.state.igiRows[1]) - (-0.001)) < 1e-10);
});
