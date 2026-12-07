(() => {
  const announcementOnly = false;
  if (!announcementOnly) return;
  const target = new URL("index.html", document.currentScript.src);
  const preview = new URLSearchParams(location.search).get("preview");
  const storageKey = `kualitasData.featurePreview:${target.pathname}`;
  let previewEnabled = preview === "1";
  try {
    if (preview === "1") sessionStorage.setItem(storageKey, "1");
    else if (preview === "0") sessionStorage.removeItem(storageKey);
    else previewEnabled = sessionStorage.getItem(storageKey) === "1";
  } catch {
    // A direct preview link still works if tab storage is unavailable.
  }
  if (previewEnabled) return;
  if (location.pathname === target.pathname || location.pathname === target.pathname.replace(/index\.html$/, "")) return;
  document.documentElement.style.visibility = "hidden";
  location.replace(target.href);
})();
