/**
 * Card backs, drawn as one symmetric illustration per card (like quality playing cards), not a repeated tile.
 * viewBox 100 × 142 · coloured field · cream double frame · gold hairline · central medallion.
 */

const CREAM = '#f6efe0';
const GOLD = '#e3b55a';

const W = 100;
const H = 142;
const CX = 50;
const CY = 71;

/** Star polygon with n points, outer radius R, inner radius r. */
function star(cx: number, cy: number, R: number, r: number, n: number, rot = -90) {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

/** Points evenly spread along a circle. */
const ring = (cx: number, cy: number, r: number, n: number, rot = 0) =>
  Array.from({ length: n }, (_, i) => {
    const a = ((rot + (i * 360) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });

const field = (color: string) => `
  <defs>
    <radialGradient id="light" cx="50%" cy="45%" r="75%">
      <stop offset="0" stop-color="#fff" stop-opacity=".14"/>
      <stop offset=".6" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".28"/>
    </radialGradient>
    <clipPath id="inner"><rect x="7" y="7" width="86" height="128" rx="3"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="${color}"/>`;

const frame = () => `
  <rect width="${W}" height="${H}" fill="url(#light)"/>
  <rect x="4" y="4" width="92" height="134" rx="5" fill="none" stroke="${CREAM}" stroke-opacity=".9" stroke-width="1.1"/>
  <rect x="7" y="7" width="86" height="128" rx="3" fill="none" stroke="${GOLD}" stroke-opacity=".85" stroke-width=".55"/>`;

/** Small eight-point stars in the four inner corners. */
const corners = (fill = GOLD) =>
  [
    [12.5, 12.5],
    [87.5, 12.5],
    [12.5, 129.5],
    [87.5, 129.5],
  ]
    .map(([x, y]) => `<polygon points="${star(x, y, 3.6, 1.5, 8)}" fill="${fill}"/>`)
    .join('');

const DESIGNS: Record<string, (c: string) => string> = {
  // Khatam: field of tiny zellige stars around a great sixteen-point rosette
  zellige: (c) => `
    <defs><pattern id="z" width="9" height="9" patternUnits="userSpaceOnUse">
      <polygon points="${star(4.5, 4.5, 3, 1.25, 8)}" fill="${CREAM}" fill-opacity=".16"/>
    </pattern></defs>
    <g clip-path="url(#inner)"><rect width="${W}" height="${H}" fill="url(#z)"/></g>
    <circle cx="${CX}" cy="${CY}" r="27" fill="${c}"/>
    ${ring(CX, CY, 30.5, 24).map(([x, y]) => `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r=".8" fill="${GOLD}"/>`).join('')}
    <circle cx="${CX}" cy="${CY}" r="27" fill="none" stroke="${GOLD}" stroke-width=".7"/>
    <polygon points="${star(CX, CY, 25, 15, 16)}" fill="${CREAM}"/>
    <polygon points="${star(CX, CY, 16, 7, 8)}" fill="${c}"/>
    <polygon points="${star(CX, CY, 8, 3.4, 8, -67.5)}" fill="${GOLD}"/>
    <circle cx="${CX}" cy="${CY}" r="1.8" fill="${c}"/>
    ${corners()}`,

  // Bab: two mirrored Sidi Bou Saïd arches studded with nails, joined by a medallion
  khomsa: (c) => {
    // nails every 15° along both arches
    const arc = (cy: number, from: number) =>
      Array.from({ length: 13 }, (_, i) => {
        const ang = ((from + i * 15) * Math.PI) / 180;
        return `<circle cx="${(CX + 25 * Math.cos(ang)).toFixed(2)}" cy="${(cy + 25 * Math.sin(ang)).toFixed(2)}" r="1.15" fill="${CREAM}"/>`;
      }).join('');
    const studs = arc(44, 180) + arc(98, 0);
    const side = [52, 60, 68, 76, 84, 92].map((y) => `<circle cx="25" cy="${y}" r="1.15" fill="${CREAM}"/><circle cx="75" cy="${y}" r="1.15" fill="${CREAM}"/>`).join('');
    return `
      <path d="M25 44 A25 25 0 0 1 75 44 V98 A25 25 0 0 1 25 98 Z" fill="#000" fill-opacity=".14"/>
      <path d="M31 44 A19 19 0 0 1 69 44 V98 A19 19 0 0 1 31 98 Z" fill="none" stroke="${CREAM}" stroke-opacity=".55" stroke-width=".7"/>
      ${studs}${side}
      <circle cx="${CX}" cy="${CY}" r="10.5" fill="${c}" stroke="${GOLD}" stroke-width=".8"/>
      <polygon points="${star(CX, CY, 9, 4, 8)}" fill="${CREAM}"/>
      <circle cx="${CX}" cy="${CY}" r="2.4" fill="${GOLD}"/>
      <polygon points="${star(CX, 30, 4.5, 2, 8)}" fill="${GOLD}"/>
      <polygon points="${star(CX, 112, 4.5, 2, 8)}" fill="${GOLD}"/>
      ${corners(CREAM)}`;
  },

  // Hout: fish-scale field, two fish circling in the medallion (Tunisian good-luck symbol)
  hout: (c) => `
    <defs><pattern id="s" width="8" height="5" patternUnits="userSpaceOnUse">
      <path d="M0 5 A4 4 0 0 1 8 5 M-4 2.5 A4 4 0 0 1 4 2.5 M4 2.5 A4 4 0 0 1 12 2.5" fill="none" stroke="${CREAM}" stroke-opacity=".2" stroke-width=".55"/>
    </pattern></defs>
    <g clip-path="url(#inner)"><rect width="${W}" height="${H}" fill="url(#s)"/></g>
    <circle cx="${CX}" cy="${CY}" r="24" fill="${c}" stroke="${GOLD}" stroke-width=".8"/>
    <circle cx="${CX}" cy="${CY}" r="20.5" fill="none" stroke="${CREAM}" stroke-opacity=".5" stroke-width=".5"/>
    <g fill="${CREAM}">
      <path d="M33 66 C38 57 52 56 59 64 C52 71 39 71 33 66 Z M59 64 L66 59 L65 69 Z"/>
      <path d="M67 76 C62 85 48 86 41 78 C48 71 61 71 67 76 Z M41 78 L34 83 L35 73 Z"/>
    </g>
    <circle cx="39" cy="64.5" r="1.2" fill="${c}"/>
    <circle cx="61" cy="77.5" r="1.2" fill="${c}"/>
    ${corners()}`,

  // Yasmine: diagonal trellis with jasmine at every crossing, one large blossom in the centre
  yasmine: (c) => {
    const flower = (x: number, y: number, r: number, fill: string, op = 1) =>
      [0, 72, 144, 216, 288].map((a) => `<ellipse cx="${x}" cy="${y - r}" rx="${r * 0.52}" ry="${r}" transform="rotate(${a} ${x} ${y})" fill="${fill}" fill-opacity="${op}"/>`).join('');
    return `
      <defs><pattern id="t" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45 50 71)">
        <path d="M0 0H12M0 0V12" stroke="${CREAM}" stroke-opacity=".2" stroke-width=".5"/>
        ${flower(0, 0, 1.4, CREAM, 0.45)}${flower(12, 12, 1.4, CREAM, 0.45)}${flower(12, 0, 1.4, CREAM, 0.45)}${flower(0, 12, 1.4, CREAM, 0.45)}
      </pattern></defs>
      <g clip-path="url(#inner)"><rect width="${W}" height="${H}" fill="url(#t)"/></g>
      <circle cx="${CX}" cy="${CY}" r="21" fill="${c}" stroke="${GOLD}" stroke-width=".8"/>
      ${flower(CX, CY, 9.5, CREAM)}
      <circle cx="${CX}" cy="${CY}" r="3.4" fill="${GOLD}"/>
      ${corners()}`;
  },

  // Mergoum: Berber kilim — stacked hooked lozenges with zigzag borders
  mergoum: (c) => {
    const loz = (y: number, w: number, h: number) => `
      <path d="M${CX} ${y - h} L${CX + w} ${y} L${CX} ${y + h} L${CX - w} ${y} Z" fill="${CREAM}"/>
      <path d="M${CX} ${y - h + 4.5} L${CX + w - 6} ${y} L${CX} ${y + h - 4.5} L${CX - w + 6} ${y} Z" fill="${c}"/>
      <path d="M${CX} ${y - h + 9} L${CX + w - 12} ${y} L${CX} ${y + h - 9} L${CX - w + 12} ${y} Z" fill="${GOLD}"/>
      <path d="M${CX + w} ${y} l4 -3 v6 Z M${CX - w} ${y} l-4 -3 v6 Z" fill="${CREAM}"/>`;
    const zig = (x: number) => {
      let d = `M${x} 12`;
      for (let y = 12, i = 0; y < 130; y += 5, i++) d += ` L${x + (i % 2 ? -3 : 3)} ${y + 5}`;
      return `<path d="${d}" fill="none" stroke="${CREAM}" stroke-opacity=".65" stroke-width=".9"/>`;
    };
    return `
      ${zig(15)}${zig(85)}
      ${loz(36, 22, 18)}${loz(CY, 25, 20)}${loz(106, 22, 18)}
      ${corners()}`;
  },

  // Classique: fine crosshatch with an oval cartouche, as on traditional cards
  classic: (c) => `
    <defs><pattern id="x" width="5" height="5" patternUnits="userSpaceOnUse">
      <path d="M0 0L5 5M5 0L0 5" stroke="${CREAM}" stroke-opacity=".28" stroke-width=".45"/>
    </pattern></defs>
    <g clip-path="url(#inner)"><rect width="${W}" height="${H}" fill="url(#x)"/></g>
    <ellipse cx="${CX}" cy="${CY}" rx="19" ry="28" fill="${c}" stroke="${CREAM}" stroke-width="1"/>
    <ellipse cx="${CX}" cy="${CY}" rx="15.5" ry="24.5" fill="none" stroke="${GOLD}" stroke-width=".55"/>
    <polygon points="${star(CX, CY, 9, 3.8, 8)}" fill="${GOLD}"/>
    <polygon points="${star(CX, 52, 3, 1.3, 4)}" fill="${CREAM}"/>
    <polygon points="${star(CX, 90, 3, 1.3, 4)}" fill="${CREAM}"/>
    ${corners(CREAM)}`,
};

const cache = new Map<string, string>();

/** The back illustration as a CSS background-image value. */
export function backImage(pattern: string, color: string): string {
  const key = `${pattern}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const draw = DESIGNS[pattern] ?? DESIGNS.zellige;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${field(color)}${draw(color)}${frame()}</svg>`;
  const uri = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  cache.set(key, uri);
  return uri;
}
