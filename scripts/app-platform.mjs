import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { targetSetting } from './manifest-targets.mjs'

/**
 * The platform an app declares for itself, or `null` when it declares none.
 *
 * Read from the app's own manifest rather than inferred from what its emitted
 * C++ happens to name: the manifest is what the shipping build reads, and a
 * second rule here could disagree with it.
 */
export const appPlatform = (appDir) => {
  const manifest = join(appDir, 'package.json')
  if (!existsSync(manifest)) return null
  try {
    const targets = JSON.parse(readFileSync(manifest, 'utf8'))?.gea?.targets ?? {}
    return targetSetting(targets, 'ios') ? 'ios' : null
  } catch {
    return null
  }
}
