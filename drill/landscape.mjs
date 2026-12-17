// Fixed coordinates keep the offline illustration reproducible across runs.
export function landscape() {
  const stars = Array.from({length: 136}, (_, i) =>
    `<circle cx="${i * 197 % 900}" cy="${i * i * 17 % 199}" r="${i % 4 ? .65 : 1.25}"/>`).join('');
  const ridges = [];
  for (let row = 0; row < 33; row++) {
    const points = [];
    for (let x = 0; x <= 900; x += 5) {
      const z = row / 32;
      const u = x + row * 2;
      const slope = Math.min(1, Math.abs(x - 550) / 242);
      const waves = 31 * Math.cos(u / 64) + 14 * Math.sin(u / 23)
        + 5 * Math.sin(x / 8 + row / 7) + 2 * Math.cos(u / 3);
      const y = 222 + 120 * z ** 1.6 - (1 - z * .66) * slope * (80 + waves);
      points.push(x + ',' + Math.round(y));
    }
    ridges.push(`<path d="M${points.join(' ')}V365H0Z" stroke-opacity="${(0.9 - row / 46).toFixed(2)}"/>`);
  }
  return stars + '<g fill="#201837" stroke="url(#light)" stroke-width="1.15">' + ridges.join('') + '</g>';
}
