import { expect, test, type Page } from '@playwright/test';

/**
 * Matriks tata letak: lebar × tema × ukuran huruf, untuk setiap halaman utama dengan data contoh.
 * Pemeriksaan:
 *   - tidak ada elemen yang melewati tepi kanan/kiri layar (overflow horizontal);
 *   - tidak ada teks yang terpotong oleh wadah ber-overflow tersembunyi (kecuali elipsis/line-clamp yang disengaja)
 *     atau meluber keluar kotaknya sendiri;
 *   - tidak ada dua teks yang saling menimpa, dan kotak teks terpisah yang sebaris tidak saling menempel;
 *   - di compact, tab bawah tidak menutupi konten terakhir halaman setelah digulir ke dasar;
 *   - formulir Catat Transaksi lolos pemeriksaan yang sama di dalam dialognya.
 * Ukuran huruf 130% disimulasikan dengan `html { font-size: 130% }` sejak halaman dimuat; semua ukuran huruf
 * memakai rem, sehingga setara dengan text zoom WebView yang dibatasi 130%.
 */

const WIDTHS = [360, 412, 600, 1024, 1280];
const THEMES = ['light', 'dark'] as const;
const SCALES = ['100%', '130%'];
const ROUTES = [
  '/',
  '/transaksi',
  '/transaksi?tampil=kalender',
  '/anggaran',
  '/dompet',
  '/hutang-piutang',
  '/persediaan',
  '/laporan',
  '/jurnal',
  '/buku-besar',
  '/neraca-saldo',
  '/akun',
  '/aset',
  '/pengaturan/tampilan',
];

async function prepare(page: Page, theme: (typeof THEMES)[number], scale: string) {
  // Lewati animasi pembuka (hanya tampil sekali per sesi).
  await page.addInitScript(() => sessionStorage.setItem('neraca.intro', '1'));
  // Ukuran huruf dipasang sejak elemen <html> dibuat, seperti text zoom WebView yang berlaku sejak
  // halaman dimuat. Mengubahnya setelah tampil tidak selalu menghitung ulang container query berbasis rem.
  await page.addInitScript((size) => {
    new MutationObserver((_, obs) => {
      if (!document.documentElement) return;
      document.documentElement.style.fontSize = size;
      obs.disconnect();
    }).observe(document, { childList: true });
  }, scale);
  await page.goto('/');
  await page.waitForSelector('.page');
  // Modul aplikasi dimuat dari server pengembangan; ditulis sebagai teks agar `import()` tidak diubah
  // oleh transpiler pengujian.
  await page.evaluate(`(async () => {
    const { buildSampleData } = await import('/src/store/sample.ts');
    const { replaceData, getData } = await import('/src/store/data.ts');
    const { usePrefs } = await import('/src/store/ui.ts');
    replaceData(buildSampleData({ ...getData().profile, onboarded: true }), 'Data contoh');
    usePrefs.getState().set({ theme: ${JSON.stringify(theme)} });
    // Isi di luar layar ikut ditata agar posisi teksnya bisa diperiksa.
    const st = document.createElement('style');
    st.textContent = '@layer tokens { * { content-visibility: visible !important; } }';
    document.head.append(st);
  })()`);
}

async function visit(page: Page, url: string) {
  await page.evaluate((u) => {
    history.pushState({}, '', u);
    dispatchEvent(new PopStateEvent('popstate'));
  }, url);
  await page.waitForFunction((u) => location.pathname + location.search === u && !!document.querySelector('.page'), url);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
}

/**
 * Dijalankan di halaman: kembalikan daftar masalah tata letak yang terlihat di dalam `rootSel`.
 * Untuk dialog, badan dialog yang menggulir menjadi bingkai pengganti layar.
 */
function inspect(rootSel: string): string[] {
  const issues: string[] = [];
  const root = document.querySelector(rootSel) ?? document.body;
  const frame = root.querySelector('.modal-body');
  const fr = frame?.getBoundingClientRect();
  const minX = fr ? fr.left : 0;
  const vw = fr ? fr.right : window.innerWidth;
  const boundary = (n: Element) => n === document.body || n === frame;
  const label = (el: Element) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    return el.tagName.toLowerCase() + cls;
  };
  const isHidden = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || n.getAttribute('aria-hidden') === 'true') return true;
    }
    return false;
  };
  const clippers = (el: Element) => {
    const out: Element[] = [];
    for (let n = el.parentElement; n && !boundary(n); n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowX + cs.overflowY)) break;
      if (/(hidden|clip)/.test(cs.overflowX + cs.overflowY)) out.push(n);
    }
    return out;
  };
  const truncatesOnPurpose = (el: Element) => {
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) return true;
    }
    return false;
  };
  const inScroller = (el: Element) => {
    for (let n = el.parentElement; n && !boundary(n); n = n.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  };

  // 1. Overflow horizontal: elemen terlihat yang sebagian melewati tepi layar.
  for (const el of (frame ?? root).querySelectorAll('*')) {
    if (el.closest('svg, .recharts-wrapper')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= minX || r.left >= vw) continue;
    if (r.right <= vw + 1 && r.left >= minX - 1) continue;
    if (inScroller(el) || isHidden(el)) continue;
    if (clippers(el).some((c) => { const cr = c.getBoundingClientRect(); return cr.right <= vw + 1 && cr.left >= minX - 1; })) continue;
    issues.push(`overflow-x ${label(el)} [${Math.round(r.left)}, ${Math.round(r.right)}] > ${Math.round(vw)}`);
  }

  // 2. Teks terpotong oleh wadah overflow tersembunyi, meluber dari kotaknya, atau menimpa teks lain.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seen = new Set<Element>();
  const placed: { el: Element; r: DOMRect; text: string; layer: Element | null }[] = [];
  // Lapisan tetap (bilah atas, tab bawah): isi halaman memang menggulir di bawahnya, jadi tumpang tindih
  // hanya dibandingkan di dalam lapisan yang sama.
  const fixedLayer = (el: Element) => {
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).position === 'fixed') return n;
    }
    return null;
  };
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement;
    if (!el || seen.has(el) || !t.textContent?.trim() || el.closest('svg, .recharts-wrapper, .sr-only')) continue;
    seen.add(el);
    const range = document.createRange();
    range.selectNodeContents(t);
    const tr = range.getBoundingClientRect();
    if (tr.width < 1 || tr.height < 1 || isHidden(el)) continue;
    // Label yang sengaja disembunyikan secara visual (kotak 1px) bukan teks terpotong.
    let tiny = false;
    for (let n: Element | null = el; n && n !== document.body && !tiny; n = n.parentElement) {
      const nr = n.getBoundingClientRect();
      if (nr.width <= 1 || nr.height <= 1) tiny = true;
    }
    if (tiny) continue;
    if (!inScroller(el) && !el.closest('.tooltip, .popover, .toast, [role="dialog"]')) {
      // Bagian teks yang benar-benar tampil: dipangkas oleh wadah ber-overflow (termasuk elipsis).
      let { left, right, top, bottom } = tr;
      for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
        const ns = getComputedStyle(n);
        if (ns.overflowX === 'visible' && ns.overflowY === 'visible') continue;
        const nr = n.getBoundingClientRect();
        left = Math.max(left, nr.left); right = Math.min(right, nr.right);
        top = Math.max(top, nr.top); bottom = Math.min(bottom, nr.bottom);
      }
      if (right - left >= 1 && bottom - top >= 1) {
        placed.push({ el, r: new DOMRect(left, top, right - left, bottom - top), text: t.textContent.trim().slice(0, 30), layer: fixedLayer(el) });
      }
    }
    if (truncatesOnPurpose(el)) continue;
    // Teks yang meluber keluar kotaknya sendiri menabrak tetangganya (mis. label tab bawah).
    const er = el.getBoundingClientRect();
    if (getComputedStyle(el).display !== 'inline' && (tr.left < er.left - 1 || tr.right > er.right + 1)) {
      issues.push(`spills "${t.textContent.trim().slice(0, 30)}" out of ${label(el)}`);
      continue;
    }
    for (const c of clippers(el)) {
      const cr = c.getBoundingClientRect();
      if (cr.width < 2 || cr.height < 2) break; // wadah yang sengaja diciutkan (akordeon, label tersembunyi)
      const cut = tr.left < cr.left - 1 || tr.right > cr.right + 1 || tr.top < cr.top - 1 || tr.bottom > cr.bottom + 1;
      if (cut) {
        issues.push(`clipped "${t.textContent.trim().slice(0, 30)}" in ${label(el)} by ${label(c)}`);
        break;
      }
    }
  }
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j];
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // Dua kotak teks terpisah (bukan potongan kalimat yang sama) sebaris butuh jarak; yang menempel
      // terbaca sebagai satu kata, seperti "RingkasanTransaksi".
      const separate = getComputedStyle(a.el).display !== 'inline' && getComputedStyle(b.el).display !== 'inline';
      if (h > 2 && (w > 1 || (separate && w > -2))) issues.push(`${w > 1 ? 'overlap' : 'touch'} "${a.text}" × "${b.text}"`);
    }
  }
  return issues;
}

/** Compact: konten terakhir halaman tetap di atas tab bawah setelah digulir ke dasar. */
async function tabbarCovers(page: Page): Promise<string | null> {
  return page.evaluate(async () => {
    const bar = document.querySelector('.tabbar');
    if (!bar || getComputedStyle(bar).display === 'none') return null;
    document.scrollingElement!.scrollTo(0, document.scrollingElement!.scrollHeight);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const top = bar.getBoundingClientRect().top;
    let bottom = 0;
    let last = '';
    for (const el of document.querySelectorAll('.page *')) {
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed' || cs.position === 'sticky' || cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0) continue;
      // Bagian yang terlihat saja: isi di dalam wadah gulir/terpotong dibatasi tepi bawah wadahnya.
      let visible = r.bottom;
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        const ps = getComputedStyle(n);
        if (ps.overflowX !== 'visible' || ps.overflowY !== 'visible') visible = Math.min(visible, n.getBoundingClientRect().bottom);
      }
      if (visible > bottom) { bottom = visible; last = el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]; }
    }
    document.scrollingElement!.scrollTo(0, 0);
    return bottom > top + 1 ? `tabbar covers ${last} (${Math.round(bottom)} > ${Math.round(top)})` : null;
  });
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    for (const scale of SCALES) {
      test(`${width}px · ${theme} · huruf ${scale}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await prepare(page, theme, scale);
        const problems: string[] = [];
        for (const url of ROUTES) {
          await visit(page, url);
          for (const issue of await page.evaluate(inspect, '.app')) problems.push(`${url}: ${issue}`);
          const covered = await tabbarCovers(page);
          if (covered) problems.push(`${url}: ${covered}`);
        }
        // Formulir transaksi: layar ditinggikan agar seluruh isi dialog tampil tanpa digulir.
        await page.setViewportSize({ width, height: 1600 });
        await page.evaluate(`import('/src/store/ui.ts').then(({ useUI }) => useUI.getState().openTx())`);
        await page.waitForSelector('.modal-dialog .tx-when');
        await page.waitForTimeout(400);
        for (const issue of await page.evaluate(inspect, '.modal-dialog')) problems.push(`formulir transaksi: ${issue}`);
        expect(problems, problems.join('\n')).toEqual([]);
      });
    }
  }
}
