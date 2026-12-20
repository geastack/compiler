export let revision = 2
export function advance(value: number): number {
  revision += value
  return revision
}
