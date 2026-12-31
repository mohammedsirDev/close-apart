import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const BOOTH_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
export const ALLOWED_FILE_REGEX = /^(data\.json|a[1-4]\.webp|sound[1-4]?\.wav)$/;

const LOCAL_ROOT = process.env.VERCEL
  ? path.resolve('/tmp', '.tmp-booths')
  : path.resolve(process.cwd(), '.tmp-booths');

const MIME_BY_FILE: Record<string, string> = {
  'data.json': 'application/json; charset=utf-8',
  'a1.webp': 'image/webp',
  'a2.webp': 'image/webp',
  'a3.webp': 'image/webp',
  'a4.webp': 'image/webp',
  'sound.wav': 'audio/wav',
  'sound1.wav': 'audio/wav',
  'sound2.wav': 'audio/wav',
  'sound3.wav': 'audio/wav',
  'sound4.wav': 'audio/wav',
};

let cachedS3Client: S3Client | null = null;

export function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ENDPOINT &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET
  );
}

export function getStorageMode(): 'r2' | 'local' {
  return isR2Configured() ? 'r2' : 'local';
}

function getS3Client(): S3Client {
  if (!cachedS3Client) {
    cachedS3Client = new S3Client({
      region: 'auto',
      endpoint: process.env.R2_ENDPOINT,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
      },
    });
  }
  return cachedS3Client;
}

export function generateBoothId(): string {
  // 9 random bytes => 12 base64url chars, slice to exact 11 unguessable URL-safe chars
  return crypto.randomBytes(9).toString('base64url').slice(0, 11);
}

export function isValidBoothId(id: string): boolean {
  return BOOTH_ID_REGEX.test(id);
}

export function isValidFileName(name: string): boolean {
  return ALLOWED_FILE_REGEX.test(name);
}

export function getContentTypeForFile(name: string): string {
  return MIME_BY_FILE[name] || 'application/octet-stream';
}

function resolveLocalFilePath(id: string, name: string): string {
  if (!isValidBoothId(id) || !isValidFileName(name)) {
    throw new Error('Invalid booth ID or file name');
  }
  const boothDir = path.resolve(LOCAL_ROOT, id);
  if (!boothDir.startsWith(LOCAL_ROOT + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  const filePath = path.resolve(boothDir, name);
  if (!filePath.startsWith(boothDir + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return filePath;
}

function resolveLocalBoothDir(id: string): string {
  if (!isValidBoothId(id)) {
    throw new Error('Invalid booth ID');
  }
  const boothDir = path.resolve(LOCAL_ROOT, id);
  if (!boothDir.startsWith(LOCAL_ROOT + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return boothDir;
}

function objectKey(id: string, name: string): string {
  return `booths/${id}/${name}`;
}

export function getBoothFileUrl(id: string, name: string): string {
  const publicBase = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (isR2Configured() && publicBase && /^https:\/\//i.test(publicBase)) {
    return `${publicBase}/booths/${id}/${name}`;
  }
  return `/api/booth/${id}/file/${name}`;
}

export async function putBoothFile(
  id: string,
  name: string,
  body: Buffer,
  contentType?: string
): Promise<void> {
  if (!isValidBoothId(id) || !isValidFileName(name)) {
    throw new Error('Invalid booth ID or file name');
  }
  const mime = contentType || getContentTypeForFile(name);

  if (isR2Configured()) {
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET!,
        Key: objectKey(id, name),
        Body: body,
        ContentType: mime,
        CacheControl:
          name === 'data.json'
            ? 'private, no-store'
            : 'public, max-age=604800, immutable',
      })
    );
    return;
  }

  const filePath = resolveLocalFilePath(id, name);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, body);
}

export async function getBoothFile(
  id: string,
  name: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isValidBoothId(id) || !isValidFileName(name)) {
    return null;
  }

  if (isR2Configured()) {
    try {
      const client = getS3Client();
      const response = await client.send(
        new GetObjectCommand({
          Bucket: process.env.R2_BUCKET!,
          Key: objectKey(id, name),
        })
      );
      if (!response.Body) return null;
      const bytes = await response.Body.transformToByteArray();
      return {
        buffer: Buffer.from(bytes),
        contentType: response.ContentType || getContentTypeForFile(name),
      };
    } catch (err: unknown) {
      const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
      const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (code === 'NoSuchKey' || status === 404) {
        return null;
      }
      throw err;
    }
  }

  try {
    const filePath = resolveLocalFilePath(id, name);
    const buffer = await fs.readFile(filePath);
    return {
      buffer,
      contentType: getContentTypeForFile(name),
    };
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function deleteBooth(id: string): Promise<boolean> {
  if (!isValidBoothId(id)) {
    return false;
  }

  if (isR2Configured()) {
    const client = getS3Client();
    const bucket = process.env.R2_BUCKET!;
    const prefix = `booths/${id}/`;

    const listed = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
      })
    );

    const objects = (listed.Contents || [])
      .filter((item): item is { Key: string } => Boolean(item.Key))
      .map((item) => ({ Key: item.Key }));

    if (objects.length === 0) {
      return false;
    }

    await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: objects, Quiet: true },
      })
    );
    return true;
  }

  const boothDir = resolveLocalBoothDir(id);
  try {
    await fs.access(boothDir);
  } catch {
    return false;
  }
  await fs.rm(boothDir, { recursive: true, force: true });
  return true;
}
