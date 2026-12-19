//! expect-refusal: `import.meta.glob` is host-defined, not ECMAScript

// A bundler extends `import.meta` with build-time members (a file glob that
// expands to a table of asset URLs). They are not ECMAScript, and a native
// build's host defines only `import.meta.url`, so the read is refused by name
// rather than reported as an unmodelled syntax kind.
declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, string>
  }
}
const found = import.meta.glob('./assets/*.png')
console.log('found', Object.keys(found).length)
export {}
