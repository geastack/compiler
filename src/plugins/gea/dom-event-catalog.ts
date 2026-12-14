import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Document, Window and NodeHandle register into the same engine registry. */
export const geaSourceEventRegistryDomain = Symbol('Gea source event registry')

export const nativeListenerDeliveryNames = (
  declaration: string | null | undefined
): { readonly document: readonly string[]; readonly ambient: readonly string[] } | null => {
  if (!declaration) return null
  let catalog: string
  try {
    catalog = readFileSync(join(dirname(declaration), 'include', 'dom_event_catalog.def'), 'utf8')
  } catch {
    return null
  }
  const entries = new Map<string, string>()
  for (const raw of catalog.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('//')) continue
    const node = /^GEA_DOM_NODE_EVENT\(([a-z]+),\s*\d+\)$/.exec(line)
    const extra = /^GEA_DOM_(DOCUMENT|WINDOW)_EVENT\(([a-z]+)\)$/.exec(line)
    const name = node?.[1] ?? extra?.[2]
    if (!name || entries.has(name)) return null
    entries.set(name, node ? 'NODE' : extra![1]!)
  }
  if (![...entries.values()].includes('NODE')) return null
  return {
    document: [...entries].filter(([, target]) => target !== 'WINDOW').map(([name]) => name),
    ambient: ['', ...entries.keys()]
  }
}
