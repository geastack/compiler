// The release worker uses a non-login shell. uv's standalone installer
// places the binary under ~/.local/bin, which may be absent from PATH.
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function runLuaPython(args, options) {
  const command = ['run', '--no-project', '--with', 'lupa==2.9', 'python', '-I', '-c', ...args]
  try {
    return execFileSync('uv', command, options)
  } catch (error) {
    // Never retry an actual interpreter or test failure.
    if (error.code !== 'ENOENT' || error.path !== 'uv') throw error
    const binary = process.platform === 'win32' ? 'uv.exe' : 'uv'
    return execFileSync(join(homedir(), '.local', 'bin', binary), command, options)
  }
}
