// Colores personalizables de la pantalla principal (fondo, acento primario, botones
// secundarios). Se persisten en AsyncStorage; esto son solo los valores de fábrica y helpers.

export const FACTORY_THEME = {
  background: '#faf5fc',
  primary: '#6b1b8f',
  secondary: '#334155',
};

export const PRESET_THEMES = [
  { name: 'Xiriox (morado)', background: '#faf5fc', primary: '#6b1b8f', secondary: '#334155' },
  { name: 'Azul', background: '#f0f6ff', primary: '#1d4ed8', secondary: '#334155' },
  { name: 'Verde', background: '#f0fdf4', primary: '#15803d', secondary: '#334155' },
  { name: 'Gris', background: '#f8fafc', primary: '#334155', secondary: '#64748b' },
  { name: 'Vino', background: '#fdf2f4', primary: '#9f1239', secondary: '#334155' },
];

export function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x) =>
    Math.round(255 * x)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

// Inversa aproximada de hslToHex, solo para ubicar la perilla del selector en el matiz que
// corresponde al color guardado (no hace falta que sea exacta si la saturación/luminosidad
// no calzan perfecto con backgroundFromHue/accentFromHue — es únicamente para el punto de
// partida visual del slider).
export function hexToHue(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return Math.round(h);
}

// Estos rangos de saturación/luminosidad están fijos a propósito: dejan elegir cualquier
// tono (matiz) libremente, pero evitan que el fondo quede oscuro/ilegible o que un botón
// quede tan claro que el texto blanco no se lea encima.
export function backgroundFromHue(hue) {
  return hslToHex(hue, 45, 96);
}

export function accentFromHue(hue) {
  return hslToHex(hue, 65, 34);
}
