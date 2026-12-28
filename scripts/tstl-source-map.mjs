// Adapt geatsc's IR locations to the upstream builder's source-map format.
// The injected ES library reference and host wrappers have no TS source.
import { posix, resolve } from 'node:path'

export function mapLua(SourceMapGenerator, options, entry, files, mappings, prefix, lua, original, bundlePath) {
  const root = resolve(options.rootDir ?? posix.dirname(entry))
  const output = bundlePath ? resolve(bundlePath) : options.outDir ? resolve(options.outDir, posix.relative(root, entry)) : entry
  const path = (file) => posix.relative(posix.dirname(output), file)
  const sourceRoot = (options.sourceRoot || '').replaceAll('\\', '/').replace(/\/?$/, (s) => (options.sourceRoot ? '/' : s))
  const generator = new SourceMapGenerator({
    file: bundlePath ? posix.basename(output) : posix.basename(output).replace(/\.[^.]+$/, '.lua'),
    sourceRoot
  })
  const traceback = new Map()
  const offset = prefix.split('\n').length - 1 + Number(!!options.sourceMapTraceback)
  const sources = new Map()
  const actual = files.get(entry)
  const firstLine = actual.startsWith('#!') ? 2 : 1
  const inserted = actual === original ? 0 : 1
  const content = (file) => {
    if (!sources.has(file)) {
      const text = file === entry ? original : files.get(file)
      if (text == null) return
      // Match TypeScript's line table, including standalone CR, LS and PS.
      sources.set(file, text.split(/\r\n?|\n|\u2028|\u2029/))
      if (options.inlineSources) generator.setSourceContent(path(file), text)
    }
    return sources.get(file)
  }
  content(entry)
  for (const point of mappings) {
    const file = resolve(point.file)
    const line = point.line - (file === entry && point.line >= firstLine ? inserted : 0)
    if (line < 1 || point.column < 0) continue
    const text = content(file)?.[line - 1]
    if (text == null || point.column > text.length) continue
    const generated = point.generatedLine + offset
    if (options.sourceMapTraceback && !traceback.has(generated)) traceback.set(generated, { file: path(file), line })
    const name = point.name
    generator.addMapping({
      generated: { line: point.generatedLine + offset, column: point.generatedColumn },
      original: { line, column: point.column },
      source: path(file),
      ...(name ? { name } : {})
    })
  }
  const map = generator.toJSON()
  // Even an entirely pruned entry belongs to the source file set.
  if (!map.sources.includes(path(entry))) {
    map.sources.push(path(entry))
    if (options.inlineSources) (map.sourcesContent ??= []).push(original)
  }
  map.sourceRoot = sourceRoot
  const luaSourceMap = JSON.stringify(map)
  const suffix = options.inlineSourceMap
    ? '\n--# sourceMappingURL=data:application/json;base64,' + Buffer.from(luaSourceMap).toString('base64') + '\n'
    : ''
  if (options.sourceMapTraceback) {
    // Module-local host input. Do not write to the ambient Lua environment.
    const fields = [...traceback].map(([n, { file, line }]) => {
      const value = map.sources.length > 1 ? '{file=' + JSON.stringify(file) + ',line=' + line + '}' : line
      // Lua's JSON bridge treats numeric keys as dense array indices.
      // Traceback rows are sparse, keyed by the decimal line spelling.
      return '[' + JSON.stringify(String(n)) + ']=' + value
    })
    // The test VM nests a main chunk in its own wrapper. Measure the
    // wrapper's length in that VM, keeping mapping rows chunk-relative.
    prefix +=
      "local __TS__sourcemapOrigin = debug and debug.getinfo and debug.getinfo(1,'l').currentline - " +
      offset +
      ' or 0; local __TS__sourcemap={[' +
      JSON.stringify(map.file) +
      ']={' +
      fields.join(',') +
      '}}\n'
  }
  return { luaSourceMap, luaSource: prefix + lua + suffix }
}
