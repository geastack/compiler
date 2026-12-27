import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { createProgram, defaultCompilerOptions } from './program.js'

const withFiles = (files: Record<string, string>, body: (root: string) => void): void => {
  const root = mkdtempSync(join(tmpdir(), 'augmentation-order-'))
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), text)
    }
    body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// A package entry re-exports its defining module; one of the package's own
// modules augments that module directly, and the application's project
// declaration file augments the same interface through the entry.
const files: Record<string, string> = {
  'lib/object.ts': 'export interface UserData {}\nexport class Thing { userData: UserData = {} }\n',
  'lib/index.ts': "export * from './object.js'\n",
  'lib/loader.ts': "export {}\ndeclare module './object.js' { interface UserData { loaded?: boolean } }\n",
  'app/fields.d.ts': "export {}\ndeclare module 'lib' { interface UserData { pattern?: number } }\n",
  'app/main.ts':
    "import { Thing } from 'lib'\nimport '../lib/loader.js'\n" +
    'const thing = new Thing()\nconst pattern: number | undefined = thing.userData.pattern\n' +
    'const loaded: boolean | undefined = thing.userData.loaded\nexport { pattern, loaded }\n',
  'tsconfig.json': JSON.stringify({
    compilerOptions: { strict: true, types: [], module: 'ESNext', moduleResolution: 'Bundler', paths: { lib: ['./lib/index.ts'] } },
    include: ['app/fields.d.ts', 'app/main.ts']
  })
}

test("a project declaration file's augmentation through a package entry survives the package's own direct augmentation", () => {
  withFiles(files, (root) => {
    for (const statedModuleSet of [false, true]) {
      const result = createProgram({
        rootFileNames: [join(root, 'app/main.ts')],
        projectFileName: join(root, 'tsconfig.json'),
        options: { ...defaultCompilerOptions, types: [] },
        ...(statedModuleSet ? { statedModuleSet: true } : {})
      })
      assert.deepEqual(
        result.diagnostics.map((item) => ts.flattenDiagnosticMessageText(item.messageText, ' ')),
        [],
        `statedModuleSet ${statedModuleSet}`
      )
    }
  })
})
