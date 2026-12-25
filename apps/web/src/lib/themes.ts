import type { Prefs } from './api';

/**
 * Tables are designed like real gaming tables: a cloth (with weave, lamp light and vignette), a printed
 * double line around the play area, one finely drawn emblem printed in the middle, and a frame made of a
 * real material with bevel lighting.
 */
export interface TableTheme {
  id: string;
  name: string;
  /** Layered background of the cloth */
  felt: string;
  /** Frame material */
  rim: string;
  /** Inlay line between frame and cloth */
  trim: string;
  /** Colour of the printed lines and emblem (rgba) */
  print: string;
  accent: string;
}

const svg = (body: string, w: number, h = w) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`)}")`;

/** Star polygon points. */
function star(cx: number, cy: number, R: number, r: number, n: number, rot = -90) {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

/**
 * The table emblem: a fine-line Islamic rosette (16-fold) inside a double ring with a bead border,
 * printed tone-on-tone like the logo on a casino table.
 */
function emblem(ink: string) {
  const beads = Array.from({ length: 48 }, (_, i) => {
    const a = (i * 7.5 * Math.PI) / 180;
    return `<circle cx='${(200 + 176 * Math.cos(a)).toFixed(1)}' cy='${(200 + 176 * Math.sin(a)).toFixed(1)}' r='${i % 2 ? 1.6 : 2.6}' fill='${ink}'/>`;
  }).join('');
  const petals = Array.from({ length: 16 }, (_, i) => `<ellipse cx='200' cy='118' rx='9' ry='30' transform='rotate(${i * 22.5} 200 200)' fill='none' stroke='${ink}' stroke-width='1.4'/>`).join('');
  return svg(
    `<g fill='none' stroke='${ink}'>
      <circle cx='200' cy='200' r='190' stroke-width='2'/>
      <circle cx='200' cy='200' r='184' stroke-width='0.8'/>
      <circle cx='200' cy='200' r='166' stroke-width='0.8'/>
      <polygon points='${star(200, 200, 160, 122, 16)}' stroke-width='1.6'/>
      <polygon points='${star(200, 200, 118, 70, 8)}' stroke-width='1.6'/>
      <polygon points='${star(200, 200, 118, 70, 8, -67.5)}' stroke-width='1'/>
      <circle cx='200' cy='200' r='60' stroke-width='1.2'/>
    </g>
    ${beads}${petals}
    <polygon points='${star(200, 200, 40, 17, 8)}' fill='${ink}'/>
    <circle cx='200' cy='200' r='6' fill='none' stroke='${ink}' stroke-width='3'/>`,
    400,
  );
}

/** Fine cloth weave (the subject's own texture). */
const weave = svg(`<path d='M0 0.5h3M0 2h3' stroke='#000' stroke-opacity='.07' stroke-width='.6'/><path d='M0.5 0v3' stroke='#fff' stroke-opacity='.03' stroke-width='.6'/>`, 3);

/** Warm overhead lamp. */
const lamp = (tint: string, a: number) => `radial-gradient(ellipse 70% 58% at 50% 44%, rgba(${tint},${a}) 0%, rgba(${tint},0) 72%)`;
const vignette = 'radial-gradient(ellipse 120% 100% at 50% 46%, transparent 52%, rgba(0,0,0,.42) 100%)';
const printed = (ink: string) => `${emblem(ink)} center 46% / min(58vmin, 440px) no-repeat`;

const cloth = (base: string, tint: string, a: number, ink: string, extra = '') =>
  `${lamp(tint, a)}, ${vignette}, ${printed(ink)}, ${extra ? extra + ', ' : ''}${weave}, ${base}`;

/** Frame materials, each with bevel light from above. */
const bevel = 'linear-gradient(180deg, rgba(255,255,255,.22), rgba(255,255,255,0) 18%, rgba(0,0,0,0) 82%, rgba(0,0,0,.28))';
const grain = (line: string, base: string) =>
  `${bevel}, ${svg(`<rect width='160' height='26' fill='${base}'/><path d='M0 5c40-3 80 3 160 0M0 13c50 4 100-4 160 0M0 21c40-2 90 2 160-1' stroke='${line}' stroke-width='1.2' fill='none' stroke-opacity='.55'/>`, 160, 26)}`;
const plaster = `${bevel}, ${svg(`<rect width='40' height='40' fill='#efe9dd'/><circle cx='7' cy='9' r='.7' fill='#cfc5b2'/><circle cx='27' cy='22' r='.6' fill='#d6cdbb'/><circle cx='15' cy='33' r='.5' fill='#cbc0ac'/>`, 40)}`;
const glazedTile = `${bevel}, ${svg(`<rect width='30' height='30' fill='#1f6b5d'/><rect x='.5' y='.5' width='29' height='29' fill='none' stroke='#164f45' stroke-width='1'/><rect x='3' y='3' width='12' height='8' fill='#fff' fill-opacity='.06'/>`, 30)}`;
const limestone = `${bevel}, ${svg(`<rect width='40' height='40' fill='#ddcba6'/><circle cx='9' cy='12' r='.8' fill='#c4ae84'/><circle cx='30' cy='26' r='1' fill='#c9b48b'/><circle cx='18' cy='35' r='.6' fill='#bba57a'/>`, 40)}`;
const bronze = `${bevel}, linear-gradient(135deg, #b8793f, #7a4520 45%, #a86a36 70%, #6b3c1c)`;
const nightStars = svg(
  Array.from({ length: 14 }, (_, i) => `<circle cx='${(i * 53) % 220}' cy='${(i * 89) % 220}' r='${i % 3 ? 0.6 : 1.1}' fill='#fff' fill-opacity='${i % 2 ? 0.5 : 0.8}'/>`).join(''),
  220,
);

export const TABLES: TableTheme[] = [
  {
    id: 'sidi',
    name: 'Sidi Bou Saïd',
    felt: cloth('linear-gradient(180deg, #1a5aa6, #0c3770)', '255,240,215', 0.2, 'rgba(255,255,255,.13)'),
    rim: plaster,
    trim: '#1d5fa8',
    print: 'rgba(255,255,255,.16)',
    accent: '#f6f9fc',
  },
  {
    id: 'cafe',
    name: 'Café Chaouch',
    felt: cloth('linear-gradient(180deg, #226e46, #11432a)', '255,226,170', 0.24, 'rgba(244,224,170,.14)'),
    rim: grain('#3a1f0e', '#5a321a'),
    trim: '#c9a25a',
    print: 'rgba(244,224,170,.2)',
    accent: '#f7e7b0',
  },
  {
    id: 'kairouan',
    name: 'Kairouan',
    felt: cloth('linear-gradient(180deg, #8c1f28, #530e16)', '255,214,160', 0.2, 'rgba(233,185,73,.18)'),
    rim: grain('#000', '#231510'),
    trim: '#d9a441',
    print: 'rgba(233,185,73,.24)',
    accent: '#f6d68c',
  },
  {
    id: 'medina',
    name: 'Médina',
    felt: cloth('linear-gradient(180deg, #ad5532, #72301a)', '255,232,200', 0.2, 'rgba(255,240,215,.15)'),
    rim: glazedTile,
    trim: '#f2e6cf',
    print: 'rgba(255,240,215,.2)',
    accent: '#fff1d8',
  },
  {
    id: 'djerba',
    name: 'Djerba',
    felt: cloth('linear-gradient(180deg, #158684, #0a5357)', '230,255,250', 0.18, 'rgba(255,255,255,.14)'),
    rim: limestone,
    trim: '#b9532e',
    print: 'rgba(255,255,255,.18)',
    accent: '#ffffff',
  },
  {
    id: 'sahara',
    name: 'Sahara',
    felt: cloth('linear-gradient(180deg, #1c1f4c, #2c2358 58%, #452b50)', '255,205,150', 0.16, 'rgba(255,214,160,.15)', nightStars),
    rim: bronze,
    trim: '#e7bf7a',
    print: 'rgba(255,214,160,.2)',
    accent: '#ffe4bc',
  },
];

export interface BackPattern {
  id: string;
  name: string;
}

export const BACK_PATTERNS: BackPattern[] = [
  { id: 'zellige', name: 'Khatam' },
  { id: 'khomsa', name: 'Bab' },
  { id: 'hout', name: 'Hout' },
  { id: 'yasmine', name: 'Yasmine' },
  { id: 'mergoum', name: 'Mergoum' },
  { id: 'classic', name: 'Classique' },
];

export const BACK_COLORS = ['#0e4f94', '#a3221b', '#1d6b45', '#5a2a8c', '#b5651d', '#1f2430', '#0d6f72', '#8e1d4e'];

export const DEFAULT_PREFS: Prefs = {
  lang: navigator.language?.startsWith('fr') ? 'fr' : 'tn',
  mode: 'auto',
  table: 'sidi',
  back0: 'zellige',
  back1: 'zellige',
  color0: '#0e4f94',
  color1: '#a3221b',
  face: 'big',
  courtArt: true,
  botLevel: 'easy',
  fourColor: false,
  sound: true,
  volume: 0.8,
  ambience: true,
  vibrate: true,
};

export const tableById = (id: string) => TABLES.find((t) => t.id === id) ?? TABLES[0];
