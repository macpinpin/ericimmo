export function hdSize(width: number, height: number) {
  const scale = Math.min(1, 1280 / Math.max(width, height), 720 / Math.min(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export async function hdImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const { width, height } = hdSize(bitmap.width, bitmap.height)
    if (width === bitmap.width && height === bitmap.height && file.size < 3 * 1024 * 1024 &&
        ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Conversion indisponible')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp'
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.87))
    if (!blob) throw new Error('Conversion impossible')
    const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1]
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type })
  } finally {
    bitmap.close()
  }
}
