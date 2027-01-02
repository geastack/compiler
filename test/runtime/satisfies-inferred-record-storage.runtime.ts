//! expect: steel 2
export const finishes = { light: 'nickel', dark: 'steel' } as const satisfies Record<string, string>
const palette = { night: { rgb: [0, 1, 2] }, day: { rgb: [3, 4, 5] } } as const satisfies Record<
  string,
  { rgb: readonly [number, number, number] }
>
console.log(finishes.dark, palette.night.rgb[2])
