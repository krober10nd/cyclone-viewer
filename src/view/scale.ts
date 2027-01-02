/** Colors of wind speeds, the same for barbs, shading and wind radii. */
export interface WindClass {
  readonly fromKt: number;
  readonly color: string;
  readonly name: string;
}

/** The steps are those of tropical cyclone warnings and of the Saffir-Simpson scale. */
export const WIND_CLASSES: readonly WindClass[] = [
  { fromKt: 0, color: '#8a94a0', name: 'under 20' },
  { fromKt: 20, color: '#3f8fd2', name: '20' },
  { fromKt: 34, color: '#15966b', name: '34' },
  { fromKt: 50, color: '#d99a00', name: '50' },
  { fromKt: 64, color: '#e2572b', name: '64' },
  { fromKt: 83, color: '#c01f5e', name: '83' },
  { fromKt: 96, color: '#7d2a9c', name: '96' },
  { fromKt: 113, color: '#3c1a63', name: '113 and more' },
];

/** Changes in speed, in knots. */
export const CHANGE_CLASSES: readonly WindClass[] = [
  { fromKt: -Infinity, color: '#1f4e9c', name: '-30' },
  { fromKt: -30, color: '#4d86c9', name: '-20' },
  { fromKt: -20, color: '#8fb8e3', name: '-10' },
  { fromKt: -10, color: '#cfe1f4', name: '-3' },
  { fromKt: -3, color: '#ffffff', name: '' },
  { fromKt: 3, color: '#fbd9cd', name: '3' },
  { fromKt: 10, color: '#f2a48c', name: '10' },
  { fromKt: 20, color: '#dd6a4f', name: '20' },
  { fromKt: 30, color: '#b0302a', name: '30' },
];

export function classOf(classes: readonly WindClass[], value: number): WindClass {
  let found = classes[0]!;
  for (const c of classes) if (value >= c.fromKt) found = c;
  return found;
}
