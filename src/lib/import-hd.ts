import sharp from 'sharp'
import { hdSize } from './hd-image'

export async function importHD(buffer: Buffer) {
  const image = sharp(buffer, { limitInputPixels: 60_000_000 })
  const { autoOrient } = await image.metadata()
  const size = hdSize(autoOrient.width, autoOrient.height)
  return image.autoOrient().resize({ ...size, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 87 }).toBuffer()
}
