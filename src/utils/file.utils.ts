import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { env } from '@/config/env'
import { Folder } from '@/types/enums'
import { prepareImage } from './image.utils'

const immutableCacheControl = 'public, max-age=31536000, immutable'

export function imageStoragePrefix(folder: Folder): string {
  return `${folder}/${env.databaseNamespace}/`
}

export function storedImageUrl(key: string): string {
  const encodedKey = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')

  return `https://s3.${env.awsRegion}.amazonaws.com/${env.awsBucket}/${encodedKey}`
}

function createS3Client(): S3Client {
  return new S3Client({
    region: env.awsRegion!,
    credentials: {
      accessKeyId: env.awsAccessKeyId!,
      secretAccessKey: env.awsSecretAccessKey!,
    },
  })
}

export const uploadFile = async (
  file: File,
  folder: Folder,
): Promise<string> => {
  const image = await prepareImage(file)

  try {
    const key = `${imageStoragePrefix(folder)}${crypto.randomUUID()}.webp`
    const client = createS3Client()

    await client.send(
      new PutObjectCommand({
        Bucket: env.awsBucket!,
        Key: key,
        Body: new Uint8Array(await image.arrayBuffer()),
        ContentType: 'image/webp',
        CacheControl: immutableCacheControl,
      }),
    )

    return storedImageUrl(key)
  } catch (error) {
    throw new Error(`Image upload failed: could not store image in ${folder}`, {
      cause: error,
    })
  }
}

/** Read a stored image's bytes from the configured bucket, addressed by its public URL. */
export async function fetchStoredImage(url: string): Promise<Uint8Array> {
  const { pathname } = new URL(url)
  const prefix = `/${env.awsBucket}/`

  if (!pathname.startsWith(prefix)) {
    throw new Error('Image URL does not belong to the configured bucket')
  }

  const key = decodeURIComponent(pathname.slice(prefix.length))
  const result = await createS3Client().send(
    new GetObjectCommand({ Bucket: env.awsBucket!, Key: key }),
  )

  if (!result.Body) {
    throw new Error(`Stored image ${key} has no body`)
  }

  return result.Body.transformToByteArray()
}
