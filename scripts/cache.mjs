import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => (entry.parentPath + '/' + entry.name).replaceAll('\\', '/').replace(/^dist\//, ''))
  .sort()
const worker = readFileSync('src/sw.js', 'utf8')
const hash = createHash('sha256').update(worker)
for (const file of files) hash.update(file).update(readFileSync('dist/' + file))
const version = hash.digest('hex').slice(0, 16)
writeFileSync('dist/sw.js', `const version = "${version}"\nconst files = ${JSON.stringify(files.map(file => file === 'index.html' ? './' : file))}\n` + worker)
