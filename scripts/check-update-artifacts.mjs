import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const releaseDirectory = 'release'

function fail(message) {
  console.error(`::error::${message}`)
  process.exitCode = 1
}

if (!existsSync(releaseDirectory)) {
  fail(
    `"${releaseDirectory}" was not found. Package the application before checking update assets.`,
  )
} else {
  const metadataFiles = readdirSync(releaseDirectory).filter((name) =>
    /^latest(?:-[\w-]+)?\.yml$/.test(name),
  )

  if (metadataFiles.length === 0) {
    fail('No electron-updater metadata files were found in the release directory.')
  }

  for (const metadataFile of metadataFiles) {
    const metadata = readFileSync(join(releaseDirectory, metadataFile), 'utf8')
    const references = [
      ...new Set(
        [...metadata.matchAll(/^\s*(?:url|path):\s+(.+?)\s*$/gm)].map((match) => match[1]),
      ),
    ]

    if (references.length === 0) {
      fail(`${metadataFile} does not reference any update assets.`)
      continue
    }

    for (const reference of references) {
      if (!existsSync(join(releaseDirectory, reference))) {
        fail(`${metadataFile} references "${reference}", but that file was not packaged.`)
      }
    }
  }
}
