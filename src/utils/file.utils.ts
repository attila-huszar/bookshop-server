import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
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

export const uploadFile = async (
  file: File,
  folder: Folder,
): Promise<string> => {
  const image = await prepareImage(file)

  try {
    const key = `${imageStoragePrefix(folder)}${crypto.randomUUID()}.webp`
    const client = new S3Client({
      region: env.awsRegion!,
      credentials: {
        accessKeyId: env.awsAccessKeyId!,
        secretAccessKey: env.awsSecretAccessKey!,
      },
    })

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
