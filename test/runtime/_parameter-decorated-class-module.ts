export function mark(_target: object, _key: string | symbol | undefined, _index: number): void {
  console.log('marked')
}

export class Scaled {
  x = 1
  scaled(@mark factor: number): number {
    return this.x * factor
  }
}
