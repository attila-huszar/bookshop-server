import sharp from 'sharp'
import { imageSchema } from '@/validation/commonSchemas'
import { imageProcessingPolicy } from '@/constants/fileLimits'
import { TimeMs } from '@/constants/time'
import { BadRequest } from '@/errors/BadRequest'
import { UserErrorCode } from '@/types/enums'

/** Decode every frame and store raster output, including for SVG input. */
export async function prepareImage(file: File): Promise<File> {
  if (!imageSchema.safeParse(file).success) {
    throw new BadRequest('Invalid image', UserErrorCode.InvalidImage)
  }

  try {
    const image = sharp(await file.arrayBuffer(), {
      animated: true,
      limitInputPixels: imageProcessingPolicy.maxInputPixels,
      failOn: 'warning',
    })
    const metadata = await image.metadata()

    if (!metadata.mediaType?.startsWith('image/')) {
      throw new Error('File contents are not an image')
    }

    const output = await image
      .autoOrient()
      .resize({
        width: imageProcessingPolicy.maxDimensionPixels,
        height: imageProcessingPolicy.maxDimensionPixels,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: imageProcessingPolicy.webpQuality })
      .timeout({ seconds: imageProcessingPolicy.timeoutMs / TimeMs.OneSecond })
      .toBuffer()

    return new File([new Uint8Array(output)], 'image.webp', {
      type: 'image/webp',
    })
  } catch {
    throw new BadRequest('Invalid image contents', UserErrorCode.InvalidImage)
  }
}

type Rgb = [number, number, number]

function toHexColor([red, green, blue]: Rgb): string {
  return `#${[red, green, blue]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`
}

function averageRegion(
  data: Uint8Array,
  width: number,
  channels: number,
  xFrom: number,
  xTo: number,
  yFrom: number,
  yTo: number,
): Rgb {
  const sums: Rgb = [0, 0, 0]
  let count = 0

  for (let y = yFrom; y < yTo; y += 1) {
    for (let x = xFrom; x < xTo; x += 1) {
      const offset = (y * width + x) * channels
      const red = data[offset] ?? 0
      const green = channels >= 3 ? (data[offset + 1] ?? 0) : red
      const blue = channels >= 3 ? (data[offset + 2] ?? 0) : red

      sums[0] += red
      sums[1] += green
      sums[2] += blue
      count += 1
    }
  }

  if (count === 0) {
    return [0, 0, 0]
  }

  return [
    Math.round((sums[0] ?? 0) / count),
    Math.round((sums[1] ?? 0) / count),
    Math.round((sums[2] ?? 0) / count),
  ]
}

/** Average color of each image edge as #rrggbb values, top/right/bottom/left. */
export async function coverPaletteFromBytes(
  bytes: Uint8Array,
): Promise<string[]> {
  const { data, info } = await sharp(bytes)
    .resize(64, 64, { fit: 'inside' })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const { width, height, channels } = info
  const thickness = Math.max(1, Math.round(Math.min(width, height) * 0.15))

  const regions: [number, number, number, number][] = [
    [0, width, 0, thickness],
    [width - thickness, width, 0, height],
    [0, width, height - thickness, height],
    [0, thickness, 0, height],
  ]

  return regions.map(([xFrom, xTo, yFrom, yTo]) =>
    toHexColor(averageRegion(data, width, channels, xFrom, xTo, yFrom, yTo)),
  )
}
