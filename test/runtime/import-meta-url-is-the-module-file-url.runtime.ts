//! expect: scheme file:
//! expect: names itself true

// `import.meta.url` is the module's own URL (ECMA-262 16.2.1.6.4: the host
// supplies it). A compiled program has no loader to ask, and the module is
// fixed at build time, so its value is the source file's `file:` URL.
const url = import.meta.url
console.log('scheme', url.slice(0, 5))
console.log('names itself', url.endsWith('/import-meta-url-is-the-module-file-url.runtime.ts'))
export {}
