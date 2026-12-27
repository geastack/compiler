import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

/**
 * Write a file only when its content changes.
 *
 * The C++ build decides what to recompile by mtime -- its own objects against
 * the units, and through depfiles against every header a unit includes. An
 * emit that rewrote every file made every generation a full rebuild: 20
 * unchanged units and both precompiled headers were rebuilt after one source
 * was touched, because the header and `gea_runtime.h` were newer than every
 * object. The emitted text is deterministic, so identical content is the same
 * fact and leaves the file, and its mtime, alone.
 */
export const writeIfChanged = (path: string, content: string): void => {
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return
  writeFileSync(path, content)
}

/**
 * The runtime files distributed verbatim beside emitted C++. A build driver
 * reusing a certified program can stage this same set before compiling its
 * native dependencies. Re-read the inventory on every check and copy.
 */
export function compilerRuntime(root: string) {
  const directory = join(root, 'src/targets/cpp/runtime')
  const files = (): string[] => [
    ...readdirSync(directory)
      .filter((name) => name.endsWith('.h'))
      .sort()
      .map((name) => join(directory, name)),
    join(directory, 'gea_runtime_builtins.cpp')
  ]
  return {
    files,
    sync(output: string): void {
      for (const source of files()) writeIfChanged(join(output, basename(source)), readFileSync(source, 'utf8'))
    }
  }
}
