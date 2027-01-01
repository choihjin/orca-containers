import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUNDLED_ORCA_CLI, DOCKER_CANDIDATES, DOCKER_DESKTOP_WINDOWS, dockerCandidates, orcaCliEnv, resolveSshPath, supportsLocalTerminals, isSupportedLocalPlatform, isSupportedRemoteKernel, localName, localNameInText, loginShellFor, resolveOrcaCliPath, shellCommand, shellQuote } from './platform.ts'

test('macOS, Linux and Windows are supported local platforms', () => {
  assert.equal(isSupportedLocalPlatform('darwin'), true)
  assert.equal(isSupportedLocalPlatform('linux'), true)
  assert.equal(isSupportedLocalPlatform('win32'), true)
  assert.equal(isSupportedLocalPlatform('freebsd'), false)
})
test('the local host is called This Mac on macOS and This computer elsewhere', () => {
  assert.equal(localName('darwin'), 'This Mac')
  assert.equal(localName('linux'), 'This computer')
  assert.equal(localNameInText('darwin'), 'this Mac')
  assert.equal(localNameInText('linux'), 'this computer')
})
// On Linux a bare `orca` is usually the GNOME screen reader (/usr/bin/orca): Orca's own CLI there is `orca-ide`.
test('on Linux the Orca CLI is ORCA_CLI_COMMAND, else orca-ide, never a bare orca', () => {
  const all = () => true, none = () => false
  assert.equal(resolveOrcaCliPath({ ORCA_CLI_COMMAND: '/x/orca' }, all, 'linux'), '/x/orca')
  assert.equal(resolveOrcaCliPath({}, all, 'linux'), '/usr/bin/orca-ide') // the deb/rpm link, when it is there
  assert.equal(resolveOrcaCliPath({}, (p) => p === '/usr/bin/orca', 'linux'), 'orca-ide') // never /usr/bin/orca
  assert.equal(resolveOrcaCliPath({ ORCA_CLI_COMMAND: '/x/orca' }, none, 'linux'), 'orca-ide')
})
test('the login shell used to find docker is $SHELL when it is a POSIX shell that exists, else zsh, else sh', () => {
  const has = (...paths: string[]) => (p: string) => paths.includes(p)
  assert.equal(loginShellFor({ SHELL: '/bin/bash' }, has('/bin/bash', '/bin/zsh')), '/bin/bash')
  assert.equal(loginShellFor({ SHELL: '/usr/bin/fish' }, has('/usr/bin/fish', '/bin/zsh')), '/bin/zsh')
  assert.equal(loginShellFor({ SHELL: '/bin/bash' }, has('/bin/zsh')), '/bin/zsh')
  assert.equal(loginShellFor({}, has()), '/bin/sh')
  assert.equal(loginShellFor({ SHELL: 'bash' }, has('bash', '/bin/zsh')), '/bin/zsh') // not an absolute path
  assert.equal(loginShellFor({ SHELL: '/usr/local/bin/bash' }, has('/usr/local/bin/bash')), '/usr/local/bin/bash')
  assert.equal(loginShellFor({ SHELL: '/bin/csh' }, has('/bin/csh')), '/bin/sh')
})
test('local docker candidates, in lookup order', () => {
  assert.deepEqual([...DOCKER_CANDIDATES], ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', '/usr/bin/docker', '/snap/bin/docker'])
})
test('Linux and macOS are supported remote kernels', () => {
  assert.equal(isSupportedRemoteKernel('Linux'), true)
  assert.equal(isSupportedRemoteKernel('Darwin'), true)
  assert.equal(isSupportedRemoteKernel('FreeBSD'), false)
  assert.equal(isSupportedRemoteKernel('linux'), false)
  assert.equal(isSupportedRemoteKernel(''), false)
  assert.equal(isSupportedRemoteKernel(null), false)
})
test('prefers ORCA_CLI_COMMAND, then the bundled CLI, then orca on PATH', () => {
  const all = () => true, none = () => false
  assert.equal(resolveOrcaCliPath({ ORCA_CLI_COMMAND: '/x/orca' }, all, 'darwin'), '/x/orca')
  assert.equal(resolveOrcaCliPath({}, all, 'darwin'), BUNDLED_ORCA_CLI)
  assert.equal(resolveOrcaCliPath({ ORCA_CLI_COMMAND: '/x/orca' }, none, 'darwin'), 'orca')
})
test('quotes words for a POSIX shell', () => {
  assert.equal(shellQuote('abc'), 'abc')
  assert.equal(shellQuote("it's"), `'it'\\''s'`)
  assert.equal(shellQuote(''), "''")
  assert.equal(shellCommand(['docker', 'exec', '-it', 'ab12', 'sh', '-c', 'a && b']), "docker exec -it ab12 sh -c 'a && b'")
})

const PROGRAMS = 'C:\\Users\\Jo Doe\\AppData\\Local\\Programs\\Orca'
const ORCA_EXE = `${PROGRAMS}\\Orca.exe`
const CLI_EXE = `${PROGRAMS}\\resources\\bin\\orca.exe`
const only = (...paths: string[]) => (p: string) => paths.includes(p)
test('on Windows the Orca CLI is an orca.exe given by full path, never orca.cmd or a bare orca', () => {
  const at = (env: Record<string, string>, exists: (p: string) => boolean, execPath = ORCA_EXE) => resolveOrcaCliPath(env, exists, 'win32', execPath)
  assert.equal(at({ ORCA_CLI_COMMAND: 'D:\\x\\orca.exe' }, () => true), 'D:\\x\\orca.exe')
  assert.equal(at({ ORCA_CLI_COMMAND: 'D:\\x\\orca.cmd' }, () => true), 'D:\\x\\orca.exe') // the launcher beside the .cmd
  assert.equal(at({ ORCA_CLI_COMMAND: 'D:\\x\\orca.cmd' }, only('D:\\x\\orca.cmd', CLI_EXE)), CLI_EXE)
  assert.equal(at({ ORCA_CLI_COMMAND: 'orca.exe' }, only('orca.exe', CLI_EXE)), CLI_EXE) // not a full path
  assert.equal(at({}, only(CLI_EXE)), CLI_EXE)
  assert.equal(at({}, only(CLI_EXE), `${PROGRAMS}\\resources\\runtime\\node.exe`), CLI_EXE) // a runtime inside Orca's folder
  assert.equal(at({}, () => false), CLI_EXE) // nothing found: the expected path, for the error
})
test('the Orca CLI gets APPDATA only on Windows and only when the worker has none', () => {
  const roaming = 'C:\\Users\\Jo Doe\\AppData\\Roaming'
  assert.deepEqual(orcaCliEnv('win32', { PATH: 'x' }, ORCA_EXE), { PATH: 'x', APPDATA: roaming })
  assert.deepEqual(orcaCliEnv('win32', { USERPROFILE: 'C:\\Users\\Jo Doe' }, 'C:\\Program Files\\Orca\\Orca.exe')?.APPDATA, roaming)
  assert.equal(orcaCliEnv('win32', { APPDATA: 'D:\\r' }, ORCA_EXE), undefined)
  assert.equal(orcaCliEnv('win32', {}, 'C:\\Program Files\\Orca\\Orca.exe'), undefined)
  for (const platform of ['darwin', 'linux']) assert.equal(orcaCliEnv(platform, {}, ORCA_EXE), undefined)
})
test('ssh is /usr/bin/ssh, and on Windows its own OpenSSH, then ssh.exe in PATH', () => {
  const system = 'C:\\Windows\\System32\\OpenSSH\\ssh.exe', git = 'C:\\Program Files\\Git\\usr\\bin\\ssh.exe'
  const env = { SystemRoot: 'C:\\Windows', PATH: '.;C:\\Program Files\\Git\\usr\\bin' }
  for (const platform of ['darwin', 'linux']) assert.equal(resolveSshPath(platform, env, () => true), '/usr/bin/ssh')
  assert.equal(resolveSshPath('win32', env, () => true), system)
  assert.equal(resolveSshPath('win32', env, only('ssh.exe', git)), git)
  assert.equal(resolveSshPath('win32', {}, () => false), system)
  const asked: string[] = []
  resolveSshPath('win32', { PATH: '\\\\srv\\tools;C:\\a' }, (p) => { asked.push(p); return false })
  assert.deepEqual(asked, [system, 'C:\\a\\ssh.exe']) // no network share
})
test('on Windows docker is looked up in the full paths of PATH, then in Docker Desktop', () => {
  assert.deepEqual(dockerCandidates('win32', { PATH: 'C:\\a b;"D:\\c";.;bin;;\\rooted' }), ['C:\\a b\\docker.exe', 'D:\\c\\docker.exe', DOCKER_DESKTOP_WINDOWS])
  // A network share comes last: looking there can be slow.
  assert.deepEqual(dockerCandidates('win32', { PATH: '\\\\srv\\tools;C:\\a' }), ['C:\\a\\docker.exe', DOCKER_DESKTOP_WINDOWS, '\\\\srv\\tools\\docker.exe'])
  assert.deepEqual(dockerCandidates('win32', {}), [DOCKER_DESKTOP_WINDOWS])
  for (const platform of ['darwin', 'linux']) assert.equal(dockerCandidates(platform, { PATH: '/x' }), DOCKER_CANDIDATES)
})
test('only a local Windows host opens no terminal', () => {
  assert.deepEqual(['darwin', 'linux', 'win32'].map(supportsLocalTerminals), [true, true, false])
})
