import type { ColormapName } from '../types';

type RGB = [number, number, number];

const STOPS: Record<ColormapName, RGB[]> = {
  viridis: [
    [68, 1, 84],
    [59, 82, 139],
    [33, 145, 140],
    [94, 201, 98],
    [253, 231, 37],
  ],
  plasma: [
    [13, 8, 135],
    [126, 3, 168],
    [204, 71, 120],
    [248, 149, 64],
    [240, 249, 33],
  ],
  inferno: [
    [0, 0, 4],
    [87, 16, 110],
    [188, 55, 84],
    [249, 142, 9],
    [252, 255, 164],
  ],
  ocean: [
    [10, 22, 60],
    [16, 78, 139],
    [0, 152, 186],
    [69, 212, 198],
    [214, 250, 242],
  ],
};

export function sampleColormap(name: ColormapName, t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const stops = STOPS[name];
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return [
    (a[0] + (b[0] - a[0]) * frac) / 255,
    (a[1] + (b[1] - a[1]) * frac) / 255,
    (a[2] + (b[2] - a[2]) * frac) / 255,
  ];
}

export function colormapGradientCss(name: ColormapName): string {
  const stops = STOPS[name].map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`);
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}
