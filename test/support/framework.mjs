import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// The framework checkout describes its own package layout. CI and the
// workspace runner supply the checkout explicitly.
export const root = resolve(
  process.env.GEA_CORE_ROOT || join(process.env.GEASTACK_ROOT || resolve(import.meta.dirname, '../../..'), 'core')
)
const paths = JSON.parse(readFileSync(join(root, 'scripts/compiler-fixtures.json'), 'utf8'))
export const framework = {
  core: resolve(root, paths.core),
  host: resolve(root, paths.host),
  plugin: resolve(root, paths.plugin)
}
