//! expect-refusal: the `arguments` object of a function whose signature carries no arguments frame
//! expect-refusal: the `arguments` frame of a TypeScript function whose callers are not all closed and typed

// A TypeScript function reading `arguments` takes a trailing frame of the
// arguments its callers pass -- unless it declares a rest parameter, which
// already packs that tail, and then the object has no frame to read. And the
// frame is typed by its callers, so a function that escapes into a table
// whose calls this compiler cannot enumerate has no type for it: both stay
// refused at the site rather than boxing the frame.
function last(first: number, ...rest: number[]): number {
  return arguments.length > 1 ? (rest[rest.length - 1] ?? first) : first
}
function escaped(first: number, second?: number): number {
  return arguments.length + first + (second ?? 0)
}
const table: { [key: string]: (first: number, second?: number) => number } = { escaped }
console.log('last', last(1, 2, 3), table['escaped']?.(1))
export {}
