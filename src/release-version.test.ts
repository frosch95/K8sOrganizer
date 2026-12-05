import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const resolver = resolve('scripts/resolve-release-version.mjs')
const guard = resolve('scripts/check-release-version.mjs')
let dir: string
let remote: string

function git(...args: string[]) {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr)
}

function setVersion(version: string) {
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }))
}

function tagVersion(tag: string, version: string) {
  setVersion(version)
  git('add', 'package.json')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', tag)
  git('tag', tag)
}

function runScript(script: string, args: string[] = [], input?: string) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: 'utf8',
    input,
    env: { ...process.env, GITHUB_OUTPUT: '', GITHUB_REPOSITORY: '', GH_TOKEN: '' },
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'release-version-'))
  remote = join(dir, 'remote.git')
  git('init', '--bare', remote)
  git('init')
  git('remote', 'add', 'origin', remote)
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('release version resolution', { timeout: 30_000 }, () => {
  it('uses the package version for the first release', () => {
    setVersion('1.0.0')
    const result = runScript(resolver)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('version=1.0.0')
  })

  it('increments the latest tag across consecutive releases without changing package.json', () => {
    tagVersion('v1.0.0', '1.0.0')
    expect(runScript(resolver).stdout).toContain('version=1.1.0')
    git('tag', 'v1.1.0')
    const result = runScript(resolver)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('version=1.2.0')
  })

  it('accepts a newer manual baseline and rejects a different older version', () => {
    tagVersion('v1.1.0', '1.0.0')
    setVersion('2.0.0')
    expect(runScript(resolver).stdout).toContain('version=2.0.0')
    setVersion('0.9.0')
    const result = runScript(resolver)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('not newer than latest tag')
  })

  it('uses a package version newer than the tag even if it is unchanged', () => {
    tagVersion('v1.1.0', '2.0.0')
    const result = runScript(resolver)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('version=2.0.0')
  })

  it('allows the unchanged tagged baseline through the pre-push guard', () => {
    tagVersion('v1.0.0', '1.0.0')
    git('--git-dir', remote, 'fetch', dir, 'refs/tags/v1.0.0:refs/tags/v1.0.0')
    git('tag', 'v1.1.0')
    const result = runScript(
      guard,
      ['--pre-push', 'origin', remote],
      'HEAD abc refs/heads/main def\n',
    )
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('released baseline')
  })

  it('still rejects a different version already tagged on the remote', () => {
    tagVersion('v1.0.0', '1.0.0')
    git('--git-dir', remote, 'fetch', dir, 'refs/tags/v1.0.0:refs/tags/v1.0.0')
    tagVersion('v1.1.0', '1.1.0')
    setVersion('1.0.0')
    const result = runScript(
      guard,
      ['--pre-push', 'origin', remote],
      'HEAD abc refs/heads/main def\n',
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('tag v1.0.0 already exists')
  })
})
