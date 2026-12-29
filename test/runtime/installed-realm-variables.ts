//! expect: updated published

declare global {
  var published: string
  var readPublished: () => string
  var updated: string
}

export function inspect() {
  globalThis.published = 'published'
  updated = 'updated'
  readPublished = () => published
  console.log(globalThis.updated, globalThis.readPublished())
}

inspect()
