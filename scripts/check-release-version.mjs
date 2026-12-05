import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const semverPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/

function fail(message) {
  console.error(`::error::${message}`)
  process.exit(1)
}

function readPackageVersion() {
  if (!existsSync('package.json')) {
    fail('package.json was not found in the repository root.')
  }

  const packageJson = JSON.parse(readFileSync('package.json', 'utf8'))
  if (!packageJson.version) {
    fail('package.json does not define a version.')
  }
  return packageJson.version
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
  } else {
    console.log(`${name}=${value}`)
  }
}

function readStdin() {
  return new Promise((resolve) => {
    let input = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => {
      input += chunk
    })
    process.stdin.on('end', () => resolve(input))
  })
}

function run(command, args) {
  return spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function resolveRemoteUrl(remote) {
  if (!remote) return null
  const result = run('git', ['remote', 'get-url', remote])
  return result.status === 0 ? result.stdout.trim() : null
}

async function main() {
  const version = readPackageVersion()
  if (!semverPattern.test(version)) {
    fail(`"${version}" is not a valid semantic version (MAJOR.MINOR.PATCH).`)
  }

  const tag = `v${version}`
  const prerelease = version.includes('-') ? 'true' : 'false'
  const isPrePush = process.argv.includes('--pre-push')

  if (isPrePush) {
    const input = await readStdin()
    const pushesMain = input
      .split(/\r?\n/)
      .filter(Boolean)
      .some((line) => {
        const [, , remoteRef] = line.split(/\s+/)
        return remoteRef === 'refs/heads/main'
      })

    if (!pushesMain) {
      process.exit(0)
    }

    const remoteName = process.argv[3]
    const remoteUrl = process.argv[4] || resolveRemoteUrl(remoteName)
    if (!remoteUrl) {
      fail('Unable to determine the remote URL for this push.')
    }

    const tags = run('git', ['tag', '--list', 'v*', '--sort=-v:refname'])
    if (tags.status !== 0) {
      fail(`Unable to check local tags: ${tags.stderr.trim()}`)
    }

    const latestTag = tags.stdout
      .split(/\r?\n/)
      .map((item) => item.trim())
      .find((item) => item && semverPattern.test(item.slice(1)))

    const taggedPackage = latestTag && run('git', ['show', `${latestTag}:package.json`])
    let taggedPackageVersion
    if (taggedPackage && taggedPackage.status === 0) {
      try {
        taggedPackageVersion = JSON.parse(taggedPackage.stdout).version
      } catch {
        fail(`Unable to read package.json from ${latestTag}.`)
      }
    }

    if (latestTag && (version === latestTag.slice(1) || version === taggedPackageVersion)) {
      console.log(
        `Package version ${tag} is the released baseline; merged PRs will calculate the next minor version.`,
      )
      process.exit(0)
    }

    const remoteTags = run('git', ['ls-remote', '--tags', remoteUrl, `refs/tags/${tag}`])
    if (remoteTags.status !== 0) {
      fail(`Unable to check remote tags: ${remoteTags.stderr.trim()}`)
    }

    if (remoteTags.stdout.trim()) {
      fail(
        `Cannot push version ${version}: tag ${tag} already exists on the destination remote. A new manual baseline must be newer than the latest release.`,
      )
    }

    console.log(`Manual release baseline ${tag} is available.`)
    process.exit(0)
  }

  const remoteTags = run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`])
  if (remoteTags.status !== 0) {
    fail(`Unable to check remote tags: ${remoteTags.stderr.trim()}`)
  }
  if (remoteTags.stdout.trim()) {
    fail(`Cannot release ${tag}: that tag already exists.`)
  }

  const repository = process.env.GITHUB_REPOSITORY
  if (repository) {
    const existingRelease = run('gh', ['release', 'view', tag, '--repo', repository])
    if (existingRelease.status === 0) {
      fail(`Cannot release ${tag}: a GitHub release already exists for that version.`)
    }
  }

  setOutput('version', version)
  setOutput('tag', tag)
  setOutput('prerelease', prerelease)
  console.log(`Release version ${tag} is available.`)
}

await main()
