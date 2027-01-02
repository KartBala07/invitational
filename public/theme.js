// Light, dark or the same as the device. Runs before the page is drawn, so it never flashes the wrong one.
(function () {
  var dark = window.matchMedia("(prefers-color-scheme: dark)");
  function paint() {
    var choice = null;
    try { choice = localStorage.getItem("theme"); } catch { /* Storage is off: follow the device. */ }
    document.documentElement.classList.toggle("dark", choice === "dark" || (choice !== "light" && dark.matches));
  }
  paint();
  dark.addEventListener("change", paint);
  window.addEventListener("storage", paint); // another tab
  window.addEventListener("themechange", paint); // ThemeSwitch.tsx
})();
