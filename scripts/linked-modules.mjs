import { lstatSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'

export const installUnlessLinked = (directory, argv, run, fs = { lstatSync, readlinkSync }) => {
  const modules = join(directory, 'node_modules')
  let entry
  try {
    entry = fs.lstatSync(modules)
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`release setup: cannot inspect ${modules}: ${error.message}`)
  }
  if (entry?.isSymbolicLink()) {
    let target
    try {
      target = fs.readlinkSync(modules)
    } catch (error) {
      target = `a target that cannot be read (${error.message})`
    }
    throw new Error(`release setup: ${modules} is a link to ${target}; npm would install into that checkout`)
  }
  return run(directory, argv)
}
