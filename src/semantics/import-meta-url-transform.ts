import { createHash } from 'node:crypto'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import type { SourceTransform } from './source-transform-protocol.js'

/**
 * Native modules have no source tree at run time. Give the program one
 * virtual root, shared by every imported module, before either the emitted
 * gate or the linker sees the literal. Keep the gate sensitive to path leaks.
 */
export const createImportMetaUrlTransform = (projectOrEntry: string | undefined): SourceTransform => {
  const root = projectOrEntry ? dirname(resolve(projectOrEntry)) : process.cwd()
  return function importMetaUrlTransform({ fileName, text }) {
    if (!text.includes('import.meta.url')) return null
    const path = relative(root, fileName)
    // A symlinked dependency or a sibling project can be outside the root.
    // Avoid publishing its parent directories or aliasing same-named files.
    const url =
      isAbsolute(path) || path === '..' || path.startsWith('..' + sep)
        ? 'file:///external/' +
          createHash('sha256').update(dirname(path).split(sep).join('/')).digest('hex') +
          '/' +
          encodeURIComponent(basename(fileName))
        : 'file:///project/' + path.split(sep).map(encodeURIComponent).join('/')
    return replaceModuleUrl(text, JSON.stringify(url))
  }
}

const replaceModuleUrl = (text: string, literal: string): string | null => {
  const needle = 'import.meta.url'
  const isIdentifierChar = (code: number): boolean =>
    (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 36 || code === 95
  let out = ''
  let changed = false
  let index = 0
  while (index < text.length) {
    const ch = text.charCodeAt(index)
    // Line and block comments.
    if (ch === 47 && text.charCodeAt(index + 1) === 47) {
      const end = text.indexOf('\n', index)
      const stop = end < 0 ? text.length : end
      out += text.slice(index, stop)
      index = stop
      continue
    }
    if (ch === 47 && text.charCodeAt(index + 1) === 42) {
      const end = text.indexOf('*/', index + 2)
      const stop = end < 0 ? text.length : end + 2
      out += text.slice(index, stop)
      index = stop
      continue
    }
    // String and template literals.
    if (ch === 39 || ch === 34 || ch === 96) {
      let cursor = index + 1
      while (cursor < text.length && text.charCodeAt(cursor) !== ch) cursor += text.charCodeAt(cursor) === 92 ? 2 : 1
      out += text.slice(index, cursor + 1)
      index = cursor + 1
      continue
    }
    if (
      text.startsWith(needle, index) &&
      (index === 0 || (!isIdentifierChar(text.charCodeAt(index - 1)) && text.charCodeAt(index - 1) !== 46)) &&
      !isIdentifierChar(text.charCodeAt(index + needle.length))
    ) {
      out += literal
      index += needle.length
      changed = true
      continue
    }
    out += text[index]
    index++
  }
  return changed ? out : null
}
