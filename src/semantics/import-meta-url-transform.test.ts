import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createImportMetaUrlTransform } from './import-meta-url-transform.js'

test('relocating a project keeps emitted URLs identical and preserves distinct module names', () => {
  for (const checkout of ['private-user', 'other machine']) {
    const root = resolve(checkout, 'app')
    const transform = createImportMetaUrlTransform(join(root, 'tsconfig.json'))
    for (const folder of ['a', 'b']) {
      const fileName = join(root, folder, 'a #%.ts')
      assert.equal(transform({ fileName, text: 'import.meta.url' }), '"file:///project/' + folder + '/a%20%23%25.ts"')
    }
  }
})

test('entry-relative URLs keep outside modules distinct without disclosing their directories', () => {
  const transform = createImportMetaUrlTransform(resolve('private-user/app/main.ts'))
  const url = (fileName: string) => transform({ fileName: resolve('private-user', fileName), text: 'import.meta.url' })
  assert.equal(url('app/main.ts'), '"file:///project/main.ts"')
  assert.match(String(url('secret/main.ts')), /^"file:\/\/\/external\/[a-f0-9]{64}\/main\.ts"$/)
  assert.notEqual(url('secret/main.ts'), url('sibling/main.ts'))
  assert.equal(transform({ fileName: 'x.ts', text: '"import.meta.url" // import.meta.url' }), null)
})
