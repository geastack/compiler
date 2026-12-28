import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const workspace = resolve(process.env.GEASTACK_ROOT || join(import.meta.dirname, '../..'))
await import(pathToFileURL(join(workspace, 'pipelines/scripts/release-setup.mjs')))
