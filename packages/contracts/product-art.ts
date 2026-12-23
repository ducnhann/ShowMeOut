// Synthetic product illustration: a flat SVG drawn from the category and colour the retailer feed states. It stands in for real
// product photos in the demo, so it is labelled as an illustration and contains no script, link or external reference.
const palette: Record<string, string> = {
  'blue': '#2f6fd6', 'navy': '#1f2f5c', 'olive': '#55703a', 'denim blue': '#3d5a80', 'white': '#f4f4f2', 'black': '#26272b',
  'red': '#d23a3a', 'yellow': '#f0c23b', 'grey': '#8a8f98', 'brown': '#8b5a2b', 'beige': '#d8c3a5', 'floral': '#e889b5',
  'cream': '#efe4cc', 'khaki': '#b5a679', 'pink': '#f0a6c1', 'green': '#3f8f5a', 'burgundy': '#7d2338', 'tan': '#c49a6c', 'silver': '#c3c7cc',
};
const shapes: Record<string, string> = {
  tops: 'M70 52 L100 40 Q120 56 140 40 L170 52 L196 92 L170 106 L164 96 L164 200 L76 200 L76 96 L70 106 L44 92 Z',
  bottoms: 'M78 40 L162 40 L170 204 L132 204 L120 100 L108 204 L70 204 Z',
  dresses: 'M92 44 L148 44 L156 84 L190 200 L50 200 L84 84 Z',
  socks: 'M96 36 L136 36 L136 140 Q136 156 152 166 L176 180 Q192 196 172 206 L104 206 Q92 206 92 192 L96 140 Z',
  shoes: 'M36 156 Q40 120 72 114 L108 96 Q126 90 134 106 L148 128 Q188 132 204 152 L206 180 L36 180 Z',
  accessories: 'M64 92 L176 92 L184 204 L56 204 Z M92 92 Q92 52 120 52 Q148 52 148 92 L138 92 Q138 64 120 64 Q102 64 102 92 Z',
};
const escapeXml = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

// The categories the retailer feed uses, in the order a picker should offer them. One list for every surface that filters by them.
export const shopCategoryNames = ['tops', 'bottoms', 'dresses', 'socks', 'shoes', 'accessories'] as const;
export const categoryVi:Record<string,string>={tops:'Áo',bottoms:'Quần',dresses:'Váy và đầm',socks:'Tất',shoes:'Giày',accessories:'Phụ kiện'};
// The catalog's colours in Vietnamese; a colour that is not listed is shown as the shop wrote it.
export const colorVi: Record<string, string> = {
  blue: 'xanh dương', navy: 'xanh navy', olive: 'xanh rêu', 'denim blue': 'xanh denim', white: 'trắng', black: 'đen', red: 'đỏ', yellow: 'vàng',
  grey: 'xám', gray: 'xám', brown: 'nâu', beige: 'be', floral: 'họa tiết hoa', cream: 'kem', khaki: 'kaki', pink: 'hồng', green: 'xanh lá',
  burgundy: 'đỏ rượu', tan: 'nâu nhạt', silver: 'bạc', orange: 'cam', purple: 'tím',
};
export const shopCategoryLabels: Record<(typeof shopCategoryNames)[number], string> =
  { tops: 'Tops', bottoms: 'Bottoms', dresses: 'Dresses & skirts', socks: 'Socks', shoes: 'Shoes', accessories: 'Accessories' };

export function productArt(input: { category?: string; color?: string; label?: string }) {
  const fill = palette[input.color ?? ''] ?? '#9aa4af';
  const shape = shapes[input.category ?? ''] ?? shapes.accessories!;
  const label = escapeXml((input.label ?? '').slice(0, 40));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="${label}">` +
    `<rect width="240" height="240" rx="16" fill="#eef1f4"/><path d="${shape}" fill="${fill}" stroke="#4b5563" stroke-width="3" stroke-linejoin="round"/>` +
    `<text x="120" y="228" font-family="sans-serif" font-size="11" fill="#59636e" text-anchor="middle">Synthetic illustration</text></svg>`;
}
