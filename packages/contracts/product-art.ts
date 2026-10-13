// Synthetic product illustration: a flat SVG drawn from the category and colour the retailer feed states. It stands in for real
// product photos in the demo, so it is labelled as an illustration and contains no script, link or external reference.
const palette: Record<string, string> = {
  'xanh': '#2f6fd6', 'xanh navy': '#1f2f5c', 'xanh rêu': '#55703a', 'xanh denim': '#3d5a80', 'trắng': '#f4f4f2', 'đen': '#26272b',
  'đỏ': '#d23a3a', 'vàng': '#f0c23b', 'xám': '#8a8f98', 'nâu': '#8b5a2b', 'be': '#d8c3a5', 'hoa': '#e889b5',
};
const shapes: Record<string, string> = {
  ao: 'M70 52 L100 40 Q120 56 140 40 L170 52 L196 92 L170 106 L164 96 L164 200 L76 200 L76 96 L70 106 L44 92 Z',
  quan: 'M78 40 L162 40 L170 204 L132 204 L120 100 L108 204 L70 204 Z',
  vay: 'M92 44 L148 44 L156 84 L190 200 L50 200 L84 84 Z',
  vo: 'M96 36 L136 36 L136 140 Q136 156 152 166 L176 180 Q192 196 172 206 L104 206 Q92 206 92 192 L96 140 Z',
  phu_kien: 'M64 92 L176 92 L184 204 L56 204 Z M92 92 Q92 52 120 52 Q148 52 148 92 L138 92 Q138 64 120 64 Q102 64 102 92 Z',
};
const escapeXml = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

export function productArt(input: { category?: string; color?: string; label?: string }) {
  const fill = palette[input.color ?? ''] ?? '#9aa4af';
  const shape = shapes[input.category ?? ''] ?? shapes.phu_kien!;
  const label = escapeXml((input.label ?? '').slice(0, 40));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="${label}">` +
    `<rect width="240" height="240" rx="16" fill="#eef1f4"/><path d="${shape}" fill="${fill}" stroke="#4b5563" stroke-width="3" stroke-linejoin="round"/>` +
    `<text x="120" y="228" font-family="sans-serif" font-size="11" fill="#59636e" text-anchor="middle">Ảnh minh họa giả lập</text></svg>`;
}
