import sharp from 'sharp'

const PIXELS = 128
const FAINT = 0.14
const SHAPE_LOGO = 0.5
const DENSITY = 288
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])
const DECODED_TYPES = ['image/webp', 'image/svg+xml']
const ICON_TYPES = ['image/x-icon', 'image/vnd.microsoft.icon']

export async function tintedLogo(logo: string, color: string) {
  const header = /^data:([^;,]+);base64,/.exec(logo)
  if (header === null) {
    return null
  }
  const data = Buffer.from(logo.slice(header[0].length), 'base64')
  const image = DECODED_TYPES.includes(header[1])
    ? data
    : ICON_TYPES.includes(header[1])
      ? largestIconPng(data)
      : null
  if (image === null) {
    return null
  }
  const pixels = await sharp(image, { density: DENSITY })
    .resize(PIXELS, PIXELS, { fit: 'cover' })
    .ensureAlpha()
    .raw()
    .toBuffer()
  const levels = logoLevels(pixels)
  const red = Number.parseInt(color.slice(1, 3), 16)
  const green = Number.parseInt(color.slice(3, 5), 16)
  const blue = Number.parseInt(color.slice(5, 7), 16)
  const tinted = Buffer.alloc(pixels.length)
  for (let index = 0; index < levels.length; index++) {
    tinted[index * 4] = red
    tinted[index * 4 + 1] = green
    tinted[index * 4 + 2] = blue
    tinted[index * 4 + 3] = Math.round(pixels[index * 4 + 3] * levels[index])
  }
  return await sharp(tinted, {
    raw: { width: PIXELS, height: PIXELS, channels: 4 },
  })
    .png()
    .toBuffer()
}

function logoLevels(pixels: Buffer) {
  const count = pixels.length / 4
  const luminance = Array.from(
    { length: count },
    (_, index) =>
      0.2126 * pixels[index * 4] +
      0.7152 * pixels[index * 4 + 1] +
      0.0722 * pixels[index * 4 + 2]
  )
  const visible = luminance.filter((_, index) => pixels[index * 4 + 3] >= 128)
  if (1 - visible.length / count >= SHAPE_LOGO) {
    return luminance.map(() => 1)
  }
  const background = visible.toSorted((a, b) => a - b)[
    Math.floor(visible.length / 2)
  ]
  const spread = Math.max(
    ...visible.map((value) => Math.abs(value - background))
  )
  if (spread === 0) {
    return luminance.map(() => 1)
  }
  return luminance.map(
    (value) =>
      FAINT + (1 - FAINT) * Math.min(1, Math.abs(value - background) / spread)
  )
}

function largestIconPng(icon: Buffer) {
  let largest: { size: number; png: Buffer } | null = null
  for (let entry = 0; entry < icon.readUInt16LE(4); entry++) {
    const offset = 6 + entry * 16
    const size = icon[offset] === 0 ? 256 : icon[offset]
    const start = icon.readUInt32LE(offset + 12)
    const png = icon.subarray(start, start + icon.readUInt32LE(offset + 8))
    if (
      png.subarray(0, 8).equals(PNG_SIGNATURE) &&
      (largest === null || size > largest.size)
    ) {
      largest = { size, png }
    }
  }
  return largest === null ? null : largest.png
}
