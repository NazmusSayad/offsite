import { copyFileSync, readFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const apps = path.join(import.meta.dirname, '..', 'apps')
const source = path.join(apps, 'core', 'logo.svg')
const svg = readFileSync(source)

const icons = [
  { name: 'icon-192.png', size: 192, padding: 0 },
  { name: 'icon-512.png', size: 512, padding: 0 },
  { name: 'apple-touch-icon.png', size: 180, padding: 0 },
  { name: 'icon-maskable-512.png', size: 512, padding: 77 },
]

for (const app of ['client', 'web']) {
  copyFileSync(source, path.join(apps, app, 'public', 'icon.svg'))
}

for (const icon of icons) {
  const logo = icon.size - icon.padding * 2
  await sharp(svg, { density: 300 })
    .resize(logo, logo)
    .extend({
      top: icon.padding,
      bottom: icon.padding,
      left: icon.padding,
      right: icon.padding,
      background: 'transparent',
    })
    .png()
    .toFile(path.join(apps, 'client', 'public', icon.name))
}
