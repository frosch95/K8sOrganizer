import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'

test('electron-builder dependencies can create an ASAR for universal packaging', async () => {
  const require = createRequire(import.meta.url)
  const builderRequire = createRequire(require.resolve('electron-builder'))
  const appBuilderRequire = createRequire(builderRequire.resolve('app-builder-lib'))
  const universalPath = appBuilderRequire.resolve('@electron/universal')
  const universalRequire = createRequire(universalPath)
  const asar = await import(pathToFileURL(universalRequire.resolve('@electron/asar')).href)
  const universal = await import(pathToFileURL(universalPath).href)
  const directory = await mkdtemp(join(tmpdir(), 'k8sorganizer-asar-'))

  try {
    const source = join(directory, 'source')
    const archive = join(directory, 'app.asar')
    await mkdir(source)
    await writeFile(join(source, 'package.json'), '{"name":"test"}')

    await asar.createPackage(source, archive)

    expect(await readFile(archive)).not.toHaveLength(0)
    expect(asar.extractFile(archive, 'package.json').toString()).toBe('{"name":"test"}')
    expect(universal.makeUniversalApp).toBeTypeOf('function')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}, 10000)
