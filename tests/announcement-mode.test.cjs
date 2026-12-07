const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const script = fs.readFileSync(path.join(root, "announcement-mode.js"), "utf8");
const pages = fs.readdirSync(root).filter((name) => name.endsWith(".html") && name !== "index.html");

function simulate(pathname, code = script, storage = new Map()) {
  const style = {};
  const url = new URL(pathname, "https://example.github.io");
  let redirect;
  vm.runInNewContext(code, {
    URL, URLSearchParams,
    document: { currentScript: { src: "https://example.github.io/profil_kd/announcement-mode.js" }, documentElement: { style } },
    location: { pathname: url.pathname, search: url.search, replace: (url) => { redirect = url; } },
    sessionStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
  });
  return { style, redirect, storage };
}

test("all feature entry pages redirect before their content and application scripts", () => {
  for (const name of pages) {
    const html = fs.readFileSync(path.join(root, name), "utf8");
    assert.match(html.slice(0, html.indexOf("</head>")), /<script src="announcement-mode\.js"><\/script>/);
    assert.ok(html.indexOf('src="announcement-mode.js"') < html.indexOf("<body"), name);
    const result = simulate("/profil_kd/" + name);
    assert.equal(result.redirect, "https://example.github.io/profil_kd/index.html");
    assert.equal(result.style.visibility, "hidden");
  }
});

test("announcement entry paths do not redirect to themselves", () => {
  for (const pathname of ["/profil_kd/", "/profil_kd/index.html"]) {
    const result = simulate(pathname);
    assert.equal(result.redirect, undefined);
    assert.equal(result.style.visibility, undefined);
  }
});

test("turning off announcement mode restores direct feature access", () => {
  const disabled = script.replace("announcementOnly = true", "announcementOnly = false");
  assert.equal(simulate("/profil_kd/progress.html", disabled).redirect, undefined);
});

test("a preview link opens features and persists only in its tab session", () => {
  const storage = new Map();
  const initial = simulate("/profil_kd/summary.html?preview=1", script, storage);
  assert.equal(initial.redirect, undefined);
  assert.equal(initial.style.visibility, undefined);
  assert.equal(simulate("/profil_kd/progress.html", script, storage).redirect, undefined);
  assert.equal(simulate("/profil_kd/progress.html").redirect, "https://example.github.io/profil_kd/index.html");
});

test("preview=0 clears preview access and restores the announcement redirect", () => {
  const storage = new Map();
  simulate("/profil_kd/summary.html?preview=1", script, storage);
  const exit = simulate("/profil_kd/summary.html?preview=0", script, storage);
  assert.equal(exit.redirect, "https://example.github.io/profil_kd/index.html");
  assert.equal(storage.size, 0);
  assert.equal(simulate("/profil_kd/progress.html", script, storage).redirect, "https://example.github.io/profil_kd/index.html");
});

test("direct preview works when session storage is blocked without unblocking normal visitors", () => {
  const blocked = {
    get() { throw new Error("Storage blocked"); },
    set() { throw new Error("Storage blocked"); },
    delete() { throw new Error("Storage blocked"); },
  };
  assert.equal(simulate("/profil_kd/progress.html?preview=1", script, blocked).redirect, undefined);
  assert.equal(simulate("/profil_kd/progress.html", script, blocked).redirect, "https://example.github.io/profil_kd/index.html");
});

test("the old summary is preserved separately and sidebar points to its new location", () => {
  const html = fs.readFileSync(path.join(root, "summary.html"), "utf8");
  assert.match(html, /id="summaryHeatmapPanel"/);
  assert.match(html, /src="summary\.js"/);
  const sidebar = fs.readFileSync(path.join(root, "sidebar.js"), "utf8");
  assert.match(sidebar, /href: "summary\.html", icon: "summary"/);
});

test("landing contains the announcement and an explicit dashboard entry without data scripts", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /Ready for/);
  assert.match(html, /Awarding/);
  assert.match(html, /Kualitas Data/);
  assert.match(html, /2026/);
  assert.doesNotMatch(html, /<(?:aside|nav|button|select|input)\b/);
  assert.doesNotMatch(html, /<script\b/);
  assert.match(html, /id="openDashboard"[^>]*href="summary\.html\?preview=1">Buka Dashboard<\/a>/);
  assert.match(html, /Selamat kepada:/);
  const offices = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((match) => match[1]);
  assert.deepEqual(offices, [
    "Cabang Pekalongan", "Cabang Cilacap", "Cabang Ungaran",
    "Cabang Kulon Progo", "Cabang Gunung Kidul", "Cabang Blora",
  ]);
  assert.doesNotMatch(html, /Masa pengerjaan Kualitas Data IGI sudah selesai/);
  assert.doesNotMatch(html, /class="announcement-eyebrow"/);
  const header = html.match(/<header\b[\s\S]*?<\/header>/)[0];
  assert.doesNotMatch(header, /Kanwil|Jawa Tengah/);
  assert.match(header, /alt="BPJS Ketenagakerjaan"/);
  for (const asset of ["assets/awarding-announcement-engraved.png", "assets/bpjs-ketenagakerjaan-logo.svg", "announcement.css"]) {
    assert.ok(fs.existsSync(path.join(root, asset)), asset);
  }
});
