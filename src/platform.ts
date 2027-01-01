import { win32 } from 'node:path'

export const BUNDLED_ORCA_CLI = '/Applications/Orca.app/Contents/Resources/bin/orca'
export const DOCKER_CANDIDATES = ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', '/usr/bin/docker', '/snap/bin/docker']

export function isSupportedLocalPlatform(platform: string): boolean {
  return platform === 'darwin' || platform === 'linux' || platform === 'win32'
}

// A terminal's command is quoted for a POSIX shell (shellQuote). A Windows terminal runs PowerShell or cmd, which read
// those quotes differently, so no terminal opens on a local Windows host. SSH hosts are not affected.
export function supportsLocalTerminals(platform: string): boolean {
  return platform !== 'win32'
}

type Env = Record<string, string | undefined>

// The full paths `file` could have in PATH on Windows, in PATH order: on a drive, and on a network share (\\server\...), which
// Windows may take many seconds to answer for when the server is away. Relative entries are left out, so a program in
// the current directory is never run.
function onWindowsPath(env: Env, file: string): { drive: string[]; network: string[] } {
  const paths = (env.PATH ?? env.Path ?? '').split(';')
    .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
    .filter((dir) => /^(?:[A-Za-z]:[\\/]|\\\\)/.test(dir))
    .map((dir) => win32.join(dir, file))
  const isNetwork = (path: string) => path.startsWith('\\\\')
  return { drive: paths.filter((path) => !isNetwork(path)), network: paths.filter(isNetwork) }
}

export const DOCKER_DESKTOP_WINDOWS = 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe'
// Where docker may be on this computer. On Windows that is PATH, then Docker Desktop, then the network shares in
// PATH; no login shell is asked there.
export function dockerCandidates(platform: string, env: Env): readonly string[] {
  if (platform !== 'win32') return DOCKER_CANDIDATES
  const { drive, network } = onWindowsPath(env, 'docker.exe')
  return [...drive, DOCKER_DESKTOP_WINDOWS, ...network]
}

export const POSIX_SSH = '/usr/bin/ssh'
// On Windows: the OpenSSH client that comes with Windows, else ssh.exe in PATH, network shares left out (this check waits for its
// answer). Always a full path.
export function resolveSshPath(platform: string, env: Env, exists: (path: string) => boolean): string {
  if (platform !== 'win32') return POSIX_SSH
  const system = win32.join(env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
  return [system, ...onWindowsPath(env, 'ssh.exe').drive].find((path) => exists(path)) ?? system
}

// What the panel and the messages call the computer Orca runs on.
// The worker's names for the local host; the panel's catalog translates exactly these.
export type LocalHostLabel = 'This Mac' | 'This computer'
export function localName(platform: string): LocalHostLabel {
  return platform === 'darwin' ? 'This Mac' : 'This computer'
}

// The same name inside a sentence: "this Mac" / "this computer".
export function localNameInText(platform: string): string {
  return platform === 'darwin' ? 'this Mac' : 'this computer'
}

// The shell whose login startup files can tell where docker is: $SHELL when it is an absolute path to a POSIX shell
// that exists, else zsh, else sh. (A fish or csh login shell would not understand `-lc 'command -v docker'` the same way.)
const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh'])
export function loginShellFor(env: Record<string, string | undefined>, exists: (path: string) => boolean): string {
  const shell = env.SHELL
  if (shell && shell.startsWith('/') && POSIX_SHELLS.has(shell.slice(shell.lastIndexOf('/') + 1)) && exists(shell)) return shell
  return exists('/bin/zsh') ? '/bin/zsh' : '/bin/sh'
}

// `uname -s` of an SSH host: Linux, or Darwin for a Mac.
export function isSupportedRemoteKernel(kernel: string | null): boolean {
  return kernel === 'Linux' || kernel === 'Darwin'
}

// On Linux a bare `orca` is usually the GNOME screen reader (/usr/bin/orca); Orca's own CLI there is `orca-ide`
// (the deb and rpm packages link it as /usr/bin/orca-ide). `platform` is required, so no caller can fall back to a
// bare `orca` on Linux by leaving it out.
export const LINUX_ORCA_CLI = '/usr/bin/orca-ide'
export function resolveOrcaCliPath(env: Env, exists: (path: string) => boolean, platform: string, execPath = ''): string {
  const fromEnv = env.ORCA_CLI_COMMAND
  if (platform === 'win32') return windowsOrcaCli(fromEnv, exists, execPath)
  if (fromEnv && exists(fromEnv)) return fromEnv
  if (platform === 'linux') return exists(LINUX_ORCA_CLI) ? LINUX_ORCA_CLI : 'orca-ide'
  if (exists(BUNDLED_ORCA_CLI)) return BUNDLED_ORCA_CLI
  return 'orca'
}

// On Windows only orca.exe will do: Node cannot start orca.cmd without a shell. ORCA_CLI_COMMAND (or the orca.exe beside it
// when it names the .cmd), else resources\bin\orca.exe in the nearest directory above the running program. Never a bare
// `orca`: when nothing is found, the path that was expected is returned, so the error names it.
function windowsOrcaCli(fromEnv: string | undefined, exists: (path: string) => boolean, execPath: string): string {
  if (fromEnv) {
    const exe = /\.exe$/i.test(fromEnv) ? fromEnv : win32.join(win32.dirname(fromEnv), 'orca.exe')
    if (win32.isAbsolute(exe) && exists(exe)) return exe
  }
  const inDir = (dir: string) => win32.join(dir, 'resources', 'bin', 'orca.exe')
  const first = win32.dirname(execPath)
  for (let dir = first; ; dir = win32.dirname(dir)) {
    if (win32.isAbsolute(dir) && exists(inDir(dir))) return inDir(dir)
    if (dir === win32.dirname(dir)) return inDir(first)
  }
}

// The environment for Orca CLI calls, or undefined to inherit the worker's. On Windows the CLI finds the running Orca
// through APPDATA; when the worker has none, it comes from the per-user install path, else from USERPROFILE.
export function orcaCliEnv(platform: string, env: Env, execPath: string): Env | undefined {
  if (platform !== 'win32' || env.APPDATA) return undefined
  const appData = /^(.+\\AppData)\\Local\\/i.exec(execPath)?.[1] ?? (env.USERPROFILE ? win32.join(env.USERPROFILE, 'AppData') : undefined)
  return appData === undefined ? undefined : { ...env, APPDATA: win32.join(appData, 'Roaming') }
}

export function shellQuote(word: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word)) return word
  return `'${word.replaceAll("'", `'\\''`)}'`
}

export function shellCommand(argv: readonly string[]): string {
  return argv.map(shellQuote).join(' ')
}
