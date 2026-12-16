/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8');

type Rgb = [number, number, number];

const hex = (rgb: Rgb) => '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('');
const parseHex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, p: number): Rgb => a.map((v, i) => Math.round(v * p + b[i] * (1 - p))) as Rgb;
const rgba = (rgb: Rgb, alpha: number) => `rgba(${rgb.join(', ')}, ${alpha})`;

function declsOf(css: string, selector: string): Record<string, string> {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out: Record<string, string> = {};
  for (const m of css.matchAll(new RegExp(`(?:^\\s*|[{};,]\\s*|\\*/\\s*)${esc}\\s*\\{([^}]*)\\}`, 'g'))) {
    for (const d of m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  return out;
}

function blockAt(start: number): { end: number; body: string } {
  const open = tokens.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i] === '{') depth++;
    else if (tokens[i] === '}' && --depth === 0) return { end: i + 1, body: tokens.slice(open + 1, i) };
  }
  throw new Error('Blok @supports tidak tertutup');
}

function supportsBlock(condition: string): string {
  const start = tokens.indexOf(`@supports not (${condition})`);
  if (start < 0) throw new Error(`Blok @supports not (${condition}) tidak ditemukan`);
  return blockAt(start).body;
}

const main = (() => {
  let out = '';
  let from = 0;
  for (let at = tokens.indexOf('@supports'); at >= 0; at = tokens.indexOf('@supports', from)) {
    out += tokens.slice(from, at);
    from = blockAt(at).end;
  }
  return out + tokens.slice(from);
})();

const light = declsOf(main, ":root[data-theme='light']");
const dark = declsOf(main, ":root[data-theme='dark']");

const pctOf = (val: string) => Number(/(\d+)%/.exec(val)![1]) / 100;

describe('fallback turunan tanpa color-mix() pada sistem desain Monarch', () => {
  const block = supportsBlock('color: color-mix(in srgb, red, blue)');

  it('kaca terang dan gelap sesuai persentase color-mix', () => {
    expect(declsOf(block, ":root[data-theme='light']")['--glass']).toBe(rgba(parseHex(light['--canvas']), pctOf(light['--glass'])));
    expect(declsOf(block, ":root[data-theme='dark']")['--glass']).toBe(rgba(parseHex(dark['--canvas']), pctOf(dark['--glass'])));
  });

  it('token lunak oranye dan teal di tema terang dan gelap selaras dengan color-mix', () => {
    const lightAccent = parseHex(light['--accent']);
    const lightTeal = parseHex(light['--teal']);
    expect(declsOf(block, ":root[data-theme='light']")).toMatchObject({
      '--accent-soft': rgba(lightAccent, pctOf(light['--accent-soft'])),
      '--accent-softer': rgba(lightAccent, pctOf(light['--accent-softer'])),
      '--accent-line': rgba(lightAccent, pctOf(light['--accent-line'])),
      '--teal-line': rgba(lightTeal, pctOf(light['--teal-line'])),
    });

    const darkAccent = parseHex(dark['--accent']);
    const darkTeal = parseHex(dark['--teal']);
    expect(declsOf(block, ":root[data-theme='dark']")).toMatchObject({
      '--accent-wash': hex(mix(darkAccent, parseHex(dark['--surface']), pctOf(dark['--accent-wash']))),
      '--accent-soft': rgba(darkAccent, pctOf(dark['--accent-soft'])),
      '--accent-softer': rgba(darkAccent, pctOf(dark['--accent-softer'])),
      '--accent-line': rgba(darkAccent, pctOf(dark['--accent-line'])),
      '--teal-line': rgba(darkTeal, pctOf(dark['--teal-line'])),
    });
  });
});
