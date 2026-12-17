import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import * as Glyphs from '../glyphs';
import { ICON_GROUPS, ICONS } from '../icons';

describe('sistem ikon kustom gaya Monarch', () => {
  const entries = Object.entries(Glyphs).filter(([, v]) => typeof v === 'function') as [string, Glyphs.Glyph][];

  it('mengekspor seluruh ikon sebagai komponen SVG 24x24 dengan kelas .ico', () => {
    expect(entries.length).toBeGreaterThanOrEqual(225);
    for (const [name, Icon] of entries) {
      const regular = renderToStaticMarkup(<Icon />);
      expect(regular, name).toMatch(/^<svg /);
      expect(regular, name).toContain('viewBox="0 0 24 24"');
      expect(regular, name).toContain('class="ico"');
      expect(regular, name).toContain('aria-hidden="true"');
      expect(regular, name).not.toContain('fi-rr-');
      expect(regular, name).not.toContain('fi-sr-');

      const solid = renderToStaticMarkup(<Icon solid />);
      expect(solid, `${name} solid`).toMatch(/^<svg /);
      expect(solid, `${name} solid`).toContain('viewBox="0 0 24 24"');
    }
  });

  it('menerapkan ukuran, kelas tambahan, dan aksesibilitas label dengan benar', () => {
    const html = renderToStaticMarkup(<Glyphs.House size={18} className="custom-nav" aria-label="Dasbor" solid />);
    expect(html).toContain('class="ico custom-nav"');
    expect(html).toContain('font-size:18px');
    expect(html).toContain('aria-label="Dasbor"');
    expect(html).not.toContain('aria-hidden');
  });

  it('seluruh grup pemilih ikon di icons.tsx merujuk ikon SVG yang valid', () => {
    for (const group of ICON_GROUPS) {
      for (const key of group.icons) {
        const Icon = ICONS[key];
        expect(Icon, `${group.label}: ${key}`).toBeTypeOf('function');
        const html = renderToStaticMarkup(<Icon />);
        expect(html, key).toContain('<svg ');
      }
    }
  });
});
