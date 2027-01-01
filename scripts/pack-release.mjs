// Whitelist-only release packager for AnimeStore (cross-platform via Python zipfile).
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const version = process.env.RELEASE_VERSION || `v${pkg.version}`
const dist = path.join(ROOT, 'dist')
fs.mkdirSync(dist, {recursive: true})

// Explicit whitelist: never bundles tests, research caches, personal data, or binaries.
const EXTENSION_FILES = [
  ['edge-progress/manifest.json', 'manifest.json'],
  ['edge-progress/progress.js', 'progress.js'],
]

const RUNTIME_FILES = [
  'README.md',
  'LICENSE',
  'package.json',
  'package-lock.json',
  'requirements.txt',
  'server/server.mjs',
  'server/subscriptions.mjs',
  'server/launch.mjs',
  'server/check-links.mjs',
  'public/index.html',
  'public/app.js',
  'public/shelf.js',
  'public/style.css',
  'public/logo.svg',
  'edge-progress/manifest.json',
  'edge-progress/progress.js',
  'scripts/refresh.py',
  'scripts/season_feed.py',
  'scripts/tv_schedule.py',
  'scripts/bangumi_index.py',
  'scripts/link_health.py',
  'scripts/add_sources.py',
  'scripts/build_catalog.py',
  'scripts/tikhub_sync.py',
  'config/collections.json',
  'config/tv-map.json',
  'config/bangumi-overrides.json',
].map(rel => [rel, `animestore-${version}/${rel}`])

function createZip(outputPath, entries) {
  for (const [src] of entries) {
    const abs = path.join(ROOT, src)
    if (!fs.existsSync(abs)) throw new Error(`Missing release file: ${src}`)
  }
  const py = process.platform === 'win32' ? 'python' : 'python3'
  const script = `
import json, sys, zipfile
out_path, root_dir = sys.argv[1], sys.argv[2]
entries = json.loads(sys.stdin.read())
with zipfile.ZipFile(out_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for src, arc in entries:
        zf.write(root_dir + '/' + src, arc)
`
  execFileSync(py, ['-X', 'utf8', '-c', script, outputPath, ROOT], {
    input: JSON.stringify(entries),
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}

const extZip = path.join(dist, `animestore-extension-${version}.zip`)
const appZip = path.join(dist, `animestore-${version}.zip`)

createZip(extZip, EXTENSION_FILES)
createZip(appZip, RUNTIME_FILES)

const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const sums = [extZip, appZip].map(f => `${sha256(f)}  ${path.basename(f)}`).join('\n') + '\n'
const sumsFile = path.join(dist, 'SHA256SUMS.txt')
fs.writeFileSync(sumsFile, sums, 'utf8')

for (const f of [extZip, appZip, sumsFile]) {
  console.log(`${path.basename(f)}  ${fs.statSync(f).size} bytes`)
}
