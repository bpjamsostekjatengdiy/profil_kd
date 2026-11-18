const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "pkbu.js"), "utf8");
const baseUrl = "https://docs.google.com/spreadsheets/d/e/test-publication/pub";
const csv = "kode kantor,NPP,NIK_QUALITY\nL00,TEST-NPP,INACCURATE";
const reply = (status, text = "") => ({ ok: status >= 200 && status < 300, status, text: async () => text });

function loader(fetch, config = {}) {
  const context = vm.createContext({
    URL, AbortSignal, fetch,
    window: { PROFILER_CONFIG: { subject: "TK Aktif", dataOnly: true, ...config }, setTimeout: (callback) => callback() },
    localStorage: { getItem: () => null },
    document: { querySelector: () => null },
    DOMParser: class {
      parseFromString(text) {
        return { querySelectorAll: () => [{ textContent: text }] };
      }
    },
  });
  vm.runInContext(source, context);
  return (url, name) => context.fetchProfilerSheet(url, name);
}

test("valid CSV loads directly and canonicalizes headers", async () => {
  const requests = [];
  const load = loader(async (url) => { requests.push(new URL(url)); return reply(200, csv); });
  const result = await load(`${baseUrl}?gid=1`, "TK aktif update");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].searchParams.get("gid"), "1");
  assert.ok(requests[0].searchParams.has("_"));
  assert.deepEqual(Array.from(result.headers), ["KODE_KANTOR", "NPP", "NIK_QUALITY"]);
  assert.equal(result.rows[0].KODE_KANTOR, "L00");
});

for (const status of [400, 404]) {
  test(`replaced tab recovers by its exact name after HTTP ${status}`, async () => {
    const requests = [];
    const catalog = 'items.push({name: "Copy of TK aktif H-1", gid: "8"});'
      + 'items.push({name: "TK aktif H-1", pageUrl: "unused", gid: "9", initialSheet: false});';
    const load = loader(async (input) => {
      const url = new URL(input);
      requests.push(url);
      if (url.pathname.endsWith("/pubhtml")) return reply(200, catalog);
      return url.searchParams.get("gid") === "9" ? reply(200, csv) : reply(status);
    });
    const result = await load(`${baseUrl}?gid=1&single=true&output=csv`, "TK aktif H-1");
    assert.equal(result.rows.length, 1);
    assert.equal(requests.length, 3);
    assert.equal(requests[1].pathname, "/spreadsheets/d/e/test-publication/pubhtml");
    assert.equal(requests[2].searchParams.get("gid"), "9");
    assert.equal(requests[2].searchParams.get("output"), "csv");
    assert.equal(requests[2].searchParams.get("single"), "true");
  });
}

test("unpublished H-1 reports the missing tab instead of using the update tab", async () => {
  const load = loader(async (url) => new URL(url).pathname.endsWith("/pubhtml")
    ? reply(200, 'items.push({name: "TK aktif update", gid: "9"});') : reply(400));
  await assert.rejects(load(`${baseUrl}?gid=1`, "TK aktif H-1"), /Sheet TK aktif H-1 tidak ditemukan/);
});

test("retries use the recovered ID when its first CSV request fails", async () => {
  const gids = [];
  let recoveredRequests = 0;
  const load = loader(async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/pubhtml")) return reply(200, 'items.push({name: "TK aktif H-1", gid: "9"});');
    const gid = url.searchParams.get("gid");
    gids.push(gid);
    if (gid === "1") return reply(400);
    recoveredRequests += 1;
    return recoveredRequests === 1 ? reply(503) : reply(200, csv);
  });
  await load(`${baseUrl}?gid=1`, "TK aktif H-1");
  assert.deepEqual(gids, ["1", "9", "9"]);
});

test("authorization errors do not trigger tab discovery", async () => {
  const requests = [];
  const load = loader(async (url) => { requests.push(new URL(url)); return reply(403); });
  await assert.rejects(load(`${baseUrl}?gid=1`, "TK aktif H-1"), /Sheet TK aktif H-1.*HTTP 403/);
  assert.equal(requests.length, 3);
  assert.ok(requests.every((url) => url.pathname.endsWith("/pub")));
});

test("schema errors name the actual source sheet", async () => {
  const load = loader(async () => reply(200, "KODE_KANTOR,NPP\nL00,TEST-NPP"));
  await assert.rejects(load(`${baseUrl}?gid=1`, "TK aktif H-1"), /Sheet TK aktif H-1.*NIK_QUALITY/);
});

test("default source configuration resolves the current tab", async () => {
  const load = loader(async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/pubhtml")) return reply(200, 'items.push({name: "TK aktif update", gid: "9"});');
    return url.searchParams.get("gid") === "9" ? reply(200, csv) : reply(400);
  }, { autoSourceUrl: `${baseUrl}?gid=1`, autoSourceSheetName: "TK aktif update" });
  assert.equal((await load()).rows.length, 1);
});

test("legacy callers without a sheet name retain direct-fetch behavior", async () => {
  let requests = 0;
  const load = loader(async () => { requests += 1; return reply(400); });
  await assert.rejects(load(`${baseUrl}?gid=1`), /HTTP 400/);
  assert.equal(requests, 3);
});
