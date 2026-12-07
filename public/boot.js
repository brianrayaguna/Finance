(function () {
  try {
    // Kunci penyimpanan 'neraca.*' dipertahankan agar data tersimpan tetap terbaca.
    var p = JSON.parse(localStorage.getItem('neraca.prefs') || '{}');
    var s = (p && p.state) || {};
    var mode = s.theme || 'system';
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var r = document.documentElement;
    var accents = ['forest', 'ocean', 'plum', 'clay', 'graphite'];
    r.dataset.theme = dark ? 'dark' : 'light';
    r.dataset.accent = accents.indexOf(s.accent) >= 0 ? s.accent : 'forest';
    if (s.density) r.dataset.density = s.density;
    if (s.reduceMotion) r.dataset.motion = 'reduce';
    // Mode hemat — sama dengan src/lib/perf.ts (RAM ≤ 4 GB atau CPU ≤ 4 inti).
    var mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
    var low = (mem > 0 && mem <= 4) || (cores > 0 && cores <= 4);
    var perf = s.perfMode || 'auto';
    if (perf === 'on' || (perf === 'auto' && low)) r.dataset.perf = 'lite';
    // Animasi pembuka: sekali per sesi (tiap aplikasi dibuka dari awal), lihat src/components/brand/Intro.tsx.
    if (!sessionStorage.getItem('neraca.intro')) {
      sessionStorage.setItem('neraca.intro', '1');
      r.dataset.intro = s.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'still' : 'play';
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
