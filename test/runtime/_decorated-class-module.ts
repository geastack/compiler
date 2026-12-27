export function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

@tag
export class Unused {
  x = 1
}
