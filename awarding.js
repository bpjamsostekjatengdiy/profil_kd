(() => {
  const sheetId = "2PACX-1vQtw4zahkq1MPDzwQJDjWRDdUN4ffG8O4aokdiIBvxh_YKvxnQ6-hNpTQXkQoidX8TrHZ0bku-VJE4K";
  const scoreColumns = ["nilai_dup_na", "nilai_kel_pkbu", "nilai_kel_tk_aktif", "nilai_kel_tk_na"];
  const burdenColumns = ["beban_dup_na", "beban_kel_pkbu", "beban_kel_tk_aktif", "beban_kel_tk_na"];
  const scoreFormat = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 10 });
  const countFormat = new Intl.NumberFormat("id-ID");
  const state = {
    model: null, date: "", category: "ALL", search: "", loading: false,
    sorts: { main: { key: "total", direction: "desc" }, kcp: { key: "total", direction: "desc" } },
  };
  const ui = Object.fromEntries([
    "Date", "Category", "Search", "Refresh", "SourceNote", "Error", "Tables",
    "MainMeta", "MainHead", "MainBody", "KcpMeta", "KcpHead", "KcpBody",
  ].map((name) => [name, document.querySelector(`#award${name}`)]));
  const clean = (value) => String(value ?? "").trim();
  const compareText = (a, b) => a.localeCompare(b, "id", { numeric: true });
  const roundNoise = (value) => Number(value.toFixed(10));

  function escapeHtml(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }

  function parseCsv(text) {
    const rows = [];
    const input = String(text).replace(/^\uFEFF/, "");
    let row = [], value = "", quoted = false;
    for (let index = 0; index < input.length; index += 1) {
      const char = input[index];
      if (char === '"') {
        if (quoted && input[index + 1] === '"') { value += '"'; index += 1; }
        else quoted = !quoted;
      } else if (char === "," && !quoted) {
        row.push(value); value = "";
      } else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && input[index + 1] === "\n") index += 1;
        row.push(value);
        if (row.some((cell) => clean(cell))) rows.push(row);
        row = []; value = "";
      } else value += char;
    }
    row.push(value);
    if (row.some((cell) => clean(cell))) rows.push(row);
    const headers = (rows.shift() ?? []).map(clean);
    return rows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""])));
  }

  function parseScore(value) {
    const raw = clean(value);
    if (!/^-?\d+(?:[.,]\d+)?$/.test(raw)) return null;
    const number = Number(raw.replace(",", "."));
    return Number.isFinite(number) ? number : null;
  }

  function parseBurden(value) {
    const raw = clean(value);
    const normalized = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw) ? raw.replace(/[.,]/g, "") : raw;
    if (!/^\d+$/.test(normalized)) return null;
    const number = Number(normalized);
    return Number.isSafeInteger(number) ? number : null;
  }

  function dateKey(value) {
    const match = clean(value).match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (!match) return "";
    const [day, month, year] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1 || date.getUTCFullYear() !== year) return "";
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function displayDate(key) {
    return key.split("-").reverse().join("-");
  }

  function officeCategory(code) {
    const match = code.match(/^L(\d{2})$/);
    if (!match || Number(match[1]) > 34) return "";
    return Number(match[1]) <= 11 ? "main" : "kcp";
  }

  function validOffice(row) {
    const code = clean(row.kode_kantor).toUpperCase();
    return officeCategory(code) && (!clean(row.kode_wilayah) || clean(row.kode_wilayah) === "905") ? code : "";
  }

  function buildModel(igiRows, kpiRows) {
    const penaltyColumn = [
      "pengurang_tk_aktif_baru", "pengurang_tk_aktif", "pengurang_tkaktif",
      "pengurang tk aktif", "pengurang_tk)aktif",
    ].find((column) => Object.hasOwn(kpiRows[0] ?? {}, column));
    const invalidColumn = ["tk_aktif_baru_nik_invalid", "tk_aktif_nik_invalid", "nik_invalid"]
      .find((column) => Object.hasOwn(kpiRows[0] ?? {}, column));
    const missingIgi = ["tgl_proses", "kode_kantor", ...scoreColumns]
      .filter((column) => !Object.hasOwn(igiRows[0] ?? {}, column));
    if (missingIgi.length) throw new Error(`Kolom sheet IGI belum lengkap: ${missingIgi.join(", ")}.`);
    if (!penaltyColumn || !Object.hasOwn(kpiRows[0] ?? {}, "tgl_proses") || !Object.hasOwn(kpiRows[0] ?? {}, "kode_kantor")) {
      throw new Error("Kolom tanggal, kantor, atau pengurang NIK pada sheet KPI belum lengkap.");
    }
    const igi = new Map();
    const kpi = new Map();
    const igiDates = new Set();
    const kpiDates = new Set();
    for (const row of igiRows) {
      const code = validOffice(row), date = dateKey(row.tgl_proses);
      if (!code || !date) continue;
      const components = scoreColumns.map((column) => parseScore(row[column]));
      const burdens = burdenColumns.map((column) => parseBurden(row[column]));
      igi.set(`${date}|${code}`, {
        date, code, name: clean(row.nama_kantor) || code, category: officeCategory(code),
        igi: components.every((score) => score !== null) ? roundNoise(components.reduce((sum, score) => sum + score, 0)) : null,
        burden: burdens.every((value) => value !== null) ? burdens.reduce((sum, value) => sum + value, 0) : null,
      });
      igiDates.add(date);
    }
    for (const row of kpiRows) {
      const code = validOffice(row), date = dateKey(row.tgl_proses);
      if (!code || !date) continue;
      const key = `${date}|${code}`;
      const group = kpi.get(key) ?? {
        date, code, name: clean(row.nama_kantor) || code, penalty: 0, complete: true,
        burden: 0, burdenComplete: true,
      };
      const penalty = parseScore(row[penaltyColumn]);
      const burden = parseBurden(row[invalidColumn]);
      if (penalty === null) group.complete = false;
      else group.penalty = roundNoise(group.penalty - Math.abs(penalty));
      if (burden === null) group.burdenComplete = false;
      else group.burden += burden;
      kpi.set(key, group);
      kpiDates.add(date);
    }
    const dates = [...igiDates].filter((date) => kpiDates.has(date)).sort().reverse();
    if (!dates.length) throw new Error("Belum ada tanggal update yang sama pada sheet IGI dan KPI untuk kantor cabang.");
    const rows = [...new Set([...igi.keys(), ...kpi.keys()])].map((key) => {
      const score = igi.get(key), penalty = kpi.get(key);
      const source = score ?? penalty;
      const complete = score?.igi !== null && score?.igi !== undefined && penalty?.complete === true;
      return {
        date: source.date, code: source.code, name: score?.name ?? penalty.name,
        category: officeCategory(source.code),
        igi: score?.igi ?? null,
        burden: score?.burden ?? null,
        penalty: penalty?.complete ? penalty.penalty : null,
        kpiBurden: penalty?.burdenComplete ? penalty.burden : null,
        total: complete ? roundNoise(score.igi + penalty.penalty) : null,
      };
    });
    return { dates, rows, latestIgi: [...igiDates].sort().at(-1), latestKpi: [...kpiDates].sort().at(-1) };
  }

  function rankRows(rows) {
    const ranked = rows.slice().sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity) || compareText(a.code, b.code));
    let rank = null;
    return ranked.map((row, index) => {
      if (row.total !== null && (index === 0 || row.total !== ranked[index - 1].total)) rank = index + 1;
      return { ...row, rank: row.total === null ? null : rank };
    });
  }

  function filteredRows(category) {
    const terms = state.search.toLocaleLowerCase("id").split(/\s+/).filter(Boolean);
    return rankRows(state.model.rows.filter((row) => row.date === state.date && row.category === category))
      .filter((row) => terms.every((term) => `${row.code} ${row.name}`.toLocaleLowerCase("id").includes(term)));
  }

  function sortRows(rows, sort) {
    return rows.slice().sort((a, b) => {
      const left = a[sort.key], right = b[sort.key];
      if (left === null || right === null) return left === right ? compareText(a.code, b.code) : left === null ? 1 : -1;
      const compared = sort.key === "name" ? compareText(`${a.code} ${a.name}`, `${b.code} ${b.name}`) : left - right;
      return compared * (sort.direction === "asc" ? 1 : -1) || compareText(a.code, b.code);
    });
  }

  function sortButton(category, key, label, mini = false, description = label) {
    const sort = state.sorts[category];
    const active = key === sort.key;
    const arrow = !active ? '<path d="m3 7 3-3 3 3m0 10-3 3-3-3"></path>'
      : sort.direction === "asc" ? '<path d="m3 13 3-4 3 4"></path>' : '<path d="m3 10 3 4 3-4"></path>';
    return `<button class="award-sort${active ? " active" : ""}${mini ? " award-sort-mini" : ""}" type="button"
      data-award-sort="${key}" data-award-table="${category}" title="Urutkan ${description}" aria-label="Urutkan ${description}">
      <span>${label}</span><svg viewBox="0 0 12 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">${arrow}</svg>
    </button>`;
  }

  function renderHeaders(category, head) {
    const sort = state.sorts[category];
    head.innerHTML = `<tr>${[
      ["rank", "#"], ["name", "Kantor"], ["igi", "IGI", "burden"],
      ["penalty", "Pengurang KPI", "kpiBurden"], ["total", "Nilai Akhir"],
    ].map(([key, label, burdenKey]) => {
      const active = key === sort.key || (burdenKey && burdenKey === sort.key);
      const direction = active ? sort.direction === "asc" ? "ascending" : "descending" : "none";
      return `<th aria-sort="${direction}">${sortButton(category, key, label)}
        ${burdenKey ? `<div class="award-pair-labels">
          ${sortButton(category, key, "Skor", true, `skor ${label}`)}
          <span aria-hidden="true">|</span>
          ${sortButton(category, burdenKey, "Sisa", true, `sisa beban ${label}`)}
        </div>` : ""}
      </th>`;
    }).join("")}</tr>`;
  }

  function renderScorePair(score, burden, isKpi = false) {
    const value = score === null ? "-" : scoreFormat.format(score);
    const remaining = burden === null ? "-" : countFormat.format(burden);
    const label = isKpi ? `Pengurang KPI ${value}, sisa NIK invalid ${remaining}`
      : `Score IGI ${value}, total sisa beban IGI ${remaining}`;
    return `<span class="award-score-pair" title="${label}" aria-label="${label}">
      <span class="award-pair-score${isKpi ? ` award-penalty${score === 0 ? " zero" : ""}` : ""}">${value}</span>
      <span class="award-pair-divider" aria-hidden="true">|</span>
      <span class="award-pair-burden ${isKpi ? "award-kpi-burden" : "award-igi-burden"}">${remaining}</span>
    </span>`;
  }

  function renderTable(category, name) {
    const rows = sortRows(filteredRows(category), state.sorts[category]);
    renderHeaders(category, ui[`${name}Head`]);
    const incomplete = rows.filter((row) => row.total === null).length;
    ui[`${name}Meta`].textContent = `${rows.length} kantor | ${displayDate(state.date)}${incomplete ? ` | ${incomplete} belum lengkap` : ""}`;
    ui[`${name}Body`].innerHTML = rows.length ? rows.map((row) => `
      <tr class="${row.rank === 1 ? "award-first" : ""}${row.total === null ? " award-incomplete" : ""}" data-office="${row.code}">
        <td class="award-rank">${row.rank === null ? "-" : `#${row.rank}`}</td>
        <td class="award-office" title="${row.code} - ${escapeHtml(row.name)}"><span><strong>${row.code}</strong> - ${escapeHtml(row.name)}</span></td>
        <td class="num">${renderScorePair(row.igi, row.burden)}</td>
        <td class="num">${renderScorePair(row.penalty, row.kpiBurden, true)}</td>
        <td class="num award-total">${row.total === null ? '<span title="Data IGI atau KPI belum lengkap">-</span>' : scoreFormat.format(row.total)}</td>
      </tr>`).join("") : '<tr><td colspan="5" class="award-empty">Tidak ada kantor sesuai filter.</td></tr>';
  }

  function render() {
    for (const [category, name] of [["main", "Main"], ["kcp", "Kcp"]]) {
      const panel = document.querySelector(`[data-award-category="${category}"]`);
      panel.hidden = state.category !== "ALL" && state.category !== category;
      renderTable(category, name);
    }
    ui.Tables.classList.toggle("single-category", state.category !== "ALL");
    const latest = state.model.latestIgi !== state.model.latestKpi
      ? ` | Terbaru IGI ${displayDate(state.model.latestIgi)}, KPI ${displayDate(state.model.latestKpi)}` : "";
    ui.SourceNote.textContent = `Update ${displayDate(state.date)} | Kanwil Jateng DIY | IGI dan KPI pada tanggal yang sama${latest}.`;
  }

  async function fetchSheet(gid) {
    const url = `https://docs.google.com/spreadsheets/d/e/${sheetId}/pub?gid=${gid}&single=true&output=csv`;
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Gagal membaca sheet ${gid === "0" ? "IGI" : "KPI"} (HTTP ${response.status}).`);
    const text = await response.text();
    if (/^\s*</.test(text)) throw new Error("Spreadsheet belum mengirim data CSV.");
    return parseCsv(text);
  }

  async function load() {
    if (state.loading) return;
    state.loading = true;
    [ui.Date, ui.Category, ui.Search, ui.Refresh].forEach((input) => { input.disabled = true; });
    ui.Error.hidden = true;
    ui.SourceNote.textContent = "Memuat nilai IGI dan pengurang NIK...";
    try {
      const [igiRows, kpiRows] = await Promise.all([fetchSheet("0"), fetchSheet("315150517")]);
      const followLatest = !state.date || state.date === state.model?.dates[0];
      state.model = buildModel(igiRows, kpiRows);
      state.date = !followLatest && state.model.dates.includes(state.date) ? state.date : state.model.dates[0];
      ui.Date.innerHTML = state.model.dates.map((date) => `<option value="${date}">${displayDate(date)}</option>`).join("");
      ui.Date.value = state.date;
      render();
    } catch (error) {
      ui.SourceNote.textContent = state.model ? "Pembaruan gagal. Data sebelumnya masih ditampilkan." : "Data awarding belum dapat dimuat.";
      ui.Error.textContent = error.message;
      ui.Error.hidden = false;
      if (!state.model) {
        ui.MainBody.innerHTML = ui.KcpBody.innerHTML = '<tr><td colspan="5" class="award-empty">Data belum tersedia.</td></tr>';
      }
    } finally {
      state.loading = false;
      [ui.Date, ui.Category, ui.Search].forEach((input) => { input.disabled = !state.model; });
      ui.Refresh.disabled = false;
    }
  }

  ui.Date.addEventListener("change", (event) => { state.date = event.target.value; render(); });
  ui.Category.addEventListener("change", (event) => { state.category = event.target.value; render(); });
  ui.Search.addEventListener("input", (event) => { state.search = event.target.value.trim(); render(); });
  ui.Refresh.addEventListener("click", load);
  ui.Tables.addEventListener("click", (event) => {
    const button = event.target.closest("[data-award-sort]");
    if (!button) return;
    const current = state.sorts[button.dataset.awardTable];
    const key = button.dataset.awardSort;
    state.sorts[button.dataset.awardTable] = {
      key, direction: current.key === key ? current.direction === "asc" ? "desc" : "asc" : ["rank", "name"].includes(key) ? "asc" : "desc",
    };
    render();
  });
  load();
})();
