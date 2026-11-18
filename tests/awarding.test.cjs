const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "awarding.js"), "utf8").replace(
  /\n  load\(\);\s*\}\)\(\);\s*$/,
  "\n  globalThis.awardTest = { buildModel, rankRows, sortRows, parseCsv, dateKey, parseScore };\n})();",
);

function app() {
  const context = { document: { querySelector: () => ({ addEventListener() {} }) } };
  vm.runInNewContext(source, context);
  return context.awardTest;
}

function igi(code = "L01", date = "17-11-2026", scores = ["5", "2", "8,954", "4"]) {
  return {
    tgl_proses: date, kode_kantor: code, kode_wilayah: "905", nama_kantor: "Kantor " + code,
    nilai_dup_na: scores[0], nilai_kel_pkbu: scores[1],
    nilai_kel_tk_aktif: scores[2], nilai_kel_tk_na: scores[3], nilai: "19,95",
    beban_dup_na: "0", beban_kel_pkbu: "0", beban_kel_tk_aktif: "43", beban_kel_tk_na: "0",
  };
}

function kpi(code = "L01", date = "17-11-2026", penalty = "0,026", segment = "3") {
  return {
    tgl_proses: date, kode_kantor: code, kode_wilayah: "905",
    pengurang_tk_aktif_baru: penalty, kode_tipe: segment, tk_aktif_baru_nik_invalid: "41",
  };
}

test("awarding sums four full-precision IGI components and adds a negative KPI deduction", () => {
  const { buildModel } = app();
  const [row] = buildModel([igi()], [kpi()]).rows;
  assert.equal(row.igi, 19.954);
  assert.equal(row.penalty, -0.026);
  assert.equal(row.total, 19.928);
  assert.equal(row.burden, 43);
  assert.equal(row.kpiBurden, 41);
});

test("total burden sums the four IGI parameters and is independent of the NIK deduction", () => {
  const { buildModel } = app();
  const source = {
    ...igi(), beban_dup_na: "1.234", beban_kel_pkbu: "12", beban_kel_tk_aktif: "30", beban_kel_tk_na: "0",
  };
  const [row] = buildModel([source], [kpi()]).rows;
  assert.equal(row.burden, 1276);
  assert.equal(row.total, 19.928);
});

test("missing burden stays unknown without changing the awarding score or ranking", () => {
  const { buildModel } = app();
  const [row] = buildModel([{ ...igi(), beban_kel_tk_na: "" }], [kpi()]).rows;
  assert.equal(row.burden, null);
  assert.equal(row.total, 19.928);
});

test("total burden sorts numerically in both directions with missing values last", () => {
  const { sortRows } = app();
  const rows = [
    { code: "L01", burden: 100 }, { code: "L02", burden: 9 }, { code: "L03", burden: null },
  ];
  assert.deepEqual(Array.from(sortRows(rows, { key: "burden", direction: "asc" }), (row) => row.code), ["L02", "L01", "L03"]);
  assert.deepEqual(Array.from(sortRows(rows, { key: "burden", direction: "desc" }), (row) => row.code), ["L01", "L02", "L03"]);
});

test("PU and BPU deductions are accumulated once for an office, regardless of input sign", () => {
  const { buildModel } = app();
  const [row] = buildModel([igi()], [kpi("L01", "17-11-2026", "0.026"), kpi("L01", "17-11-2026", "-0,012", "4")]).rows;
  assert.equal(row.penalty, -0.038);
  assert.equal(row.total, 19.916);
  assert.equal(row.kpiBurden, 82);
});

test("KPI remaining burden uses total invalid TK, not just newly invalid TK", () => {
  const { buildModel } = app();
  const source = { ...kpi(), tk_aktif_baru_nik_invalid: "1.234", tk_baru_nik_invalid: "12" };
  assert.equal(buildModel([igi()], [source]).rows[0].kpiBurden, 1234);
});

test("unknown KPI burden does not turn into zero or change the combined score", () => {
  const { buildModel } = app();
  const [row] = buildModel([igi()], [{ ...kpi(), tk_aktif_baru_nik_invalid: "" }]).rows;
  assert.equal(row.kpiBurden, null);
  assert.equal(row.penalty, -0.026);
  assert.equal(row.total, 19.928);
});

test("a recorded zero deduction is complete, while missing or malformed scores are not zero", () => {
  const { buildModel } = app();
  const rows = buildModel(
    [igi("L00"), igi("L01"), igi("L02", "17-11-2026", ["5", "2", "", "4"]), igi("L03")],
    [kpi("L00", "17-11-2026", "0"), kpi("L02"), kpi("L03", "17-11-2026", "-"), kpi("L04")],
  ).rows;
  const byCode = new Map(rows.map((row) => [row.code, row]));
  assert.equal(byCode.get("L00").total, 19.954);
  assert.equal(byCode.get("L00").penalty, 0);
  for (const code of ["L01", "L02", "L03", "L04"]) assert.equal(byCode.get(code).total, null);
  assert.equal(byCode.get("L01").penalty, null);
  assert.equal(byCode.get("L02").igi, null);
  assert.equal(byCode.get("L03").penalty, null);
});

test("date choices are the exact intersection of both sources, not a stale office join", () => {
  const { buildModel } = app();
  const model = buildModel(
    [igi("L01", "16-11-2026"), igi("L01", "17-11-2026")],
    [kpi("L01", "16-11-2026"), kpi("L01", "18-11-2026")],
  );
  assert.deepEqual(Array.from(model.dates), ["2026-11-16"]);
  assert.equal(model.latestIgi, "2026-11-17");
  assert.equal(model.latestKpi, "2026-11-18");
  assert.equal(model.rows.find((row) => row.date === "2026-11-17").total, null);
});

test("only valid Jateng DIY offices L00-L34 enter the two categories", () => {
  const { buildModel } = app();
  const codes = ["905", "L00", "L11", "L12", "L34", "L35", "L99"];
  const source = codes.map((code) => igi(code));
  source.push({ ...igi("L02"), kode_wilayah: "904" });
  const result = buildModel(source, codes.map((code) => kpi(code)));
  const complete = result.rows.filter((row) => row.total !== null);
  assert.deepEqual(Array.from(complete, (row) => row.code), ["L00", "L11", "L12", "L34"]);
  assert.deepEqual(Array.from(complete, (row) => row.category), ["main", "main", "kcp", "kcp"]);
});

test("ranking uses the combined score, keeps ties, and never ranks incomplete rows", () => {
  const { rankRows, sortRows } = app();
  const result = rankRows([
    { code: "L01", name: "One", total: 19.9 },
    { code: "L02", name: "Two", total: 19.928 },
    { code: "L03", name: "Three", total: 19.928 },
    { code: "L04", name: "Four", total: null },
  ]);
  assert.deepEqual(Array.from(result, (row) => [row.code, row.rank]), [["L02", 1], ["L03", 1], ["L01", 3], ["L04", null]]);
  const reversed = sortRows(result, { key: "total", direction: "asc" });
  assert.equal(reversed[0].code, "L01");
  assert.equal(reversed.at(-1).code, "L04");
});

test("CSV parsing retains quoted office names and comma-decimal scores", () => {
  const { parseCsv } = app();
  const [row] = parseCsv('\uFEFFkode_kantor,nama_kantor,nilai_dup_na\r\nL01,"Kantor, ""Surakarta""","4,987"\r\n');
  assert.equal(row.nama_kantor, 'Kantor, "Surakarta"');
  assert.equal(row.nilai_dup_na, "4,987");
});

test("missing source columns and invalid dates produce explicit errors", () => {
  const { buildModel, dateKey, parseScore } = app();
  assert.throws(() => buildModel([], [kpi()]), /Kolom sheet IGI belum lengkap/);
  assert.throws(() => buildModel([igi()], []), /Kolom tanggal, kantor, atau pengurang/);
  assert.throws(() => buildModel([igi("L01", "16-11-2026")], [kpi()]), /Belum ada tanggal update yang sama/);
  assert.equal(dateKey("31-11-2026"), "");
  assert.equal(parseScore("-0,026"), -0.026);
  assert.equal(parseScore("0.026"), 0.026);
  assert.equal(parseScore(""), null);
});
