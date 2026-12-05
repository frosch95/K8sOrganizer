import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/

function fail(message) {
  console.error(`::error::${message}`)
  process.exit(1)
}

function run(command, args) {
  return spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function parse(version) {
  const match = semverPattern.exec(version)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  }
}

function compare(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  return a.patch - b.patch
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
  } else {
    console.log(`${name}=${value}`)
  }
}

if (!existsSync('package.json')) {
  fail('package.json was not found in the repository root.')
}

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'))
const packageVersion = packageJson.version
const packageSemver = parse(packageVersion)
if (!packageSemver) {
  fail(`"${packageVersion}" is not a valid semantic version.`)
}

const tagsResult = run('git', ['tag', '--list', 'v*', '--sort=-v:refname'])
if (tagsResult.status !== 0) {
  fail(`Unable to list Git tags: ${tagsResult.stderr.trim()}`)
}

const latestTag = tagsResult.stdout
  .split(/\r?\n/)
  .map((tag) => tag.trim())
  .find((tag) => /^v/.test(tag) && parse(tag.slice(1)))

let resolved
if (!latestTag) {
  resolved = packageVersion
} else {
  const latestVersion = latestTag.slice(1)
  const latestSemver = parse(latestVersion)
  const taggedPackage = run('git', ['show', `${latestTag}:package.json`])
  let taggedPackageVersion
  if (taggedPackage.status === 0) {
    try {
      taggedPackageVersion = JSON.parse(taggedPackage.stdout).version
    } catch {
      fail(`Unable to read package.json from ${latestTag}.`)
    }
  }

  if (compare(packageSemver, latestSemver) > 0) {
    resolved = packageVersion
  } else if (packageVersion === latestVersion || packageVersion === taggedPackageVersion) {
    resolved = `${latestSemver.major}.${latestSemver.minor + 1}.0`
  } else {
    fail(
      `package.json version ${packageVersion} is not newer than latest tag ${latestTag}. Set it to a new baseline, or keep the last tagged package version unchanged to increment the minor version.`,
    )
  }
}

const resolvedSemver = parse(resolved)
if (!resolvedSemver) {
  fail(`Resolved version "${resolved}" is not valid semantic version.`)
}

const tag = `v${resolved}`
const localTag = run('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])
if (localTag.status === 0) {
  fail(`Tag ${tag} already exists. A version cannot be released twice.`)
}

const remoteTag = run('git', ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`])
if (remoteTag.status === 0) {
  fail(`Tag ${tag} already exists on the remote. A version cannot be released twice.`)
}

const release = run('gh', ['release', 'view', tag, '--repo', process.env.GITHUB_REPOSITORY])
if (release.status === 0) {
  fail(`GitHub release ${tag} already exists. A version cannot be released twice.`)
}

setOutput('version', resolved)
setOutput('tag', tag)
console.log(`Resolved release ${tag}`)
