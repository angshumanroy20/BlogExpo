import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv, isS3Configured } from "@/env";
import { HttpError } from "@/lib/http";
import type { AllowedMediaMimeType } from "./validation";

const PRESIGN_EXPIRES_SECONDS = 300;

interface ConfiguredS3 {
  client: S3Client;
  bucket: string;
  publicBaseUrl: string;
}

declare global {
  var __blogexpoS3Client: { key: string; instance: ConfiguredS3 } | undefined;
}

function getS3Config(): ConfiguredS3 {
  const env = getEnv();
  if (!isS3Configured(env)) {
    throw new HttpError(
      503,
      "Media storage is not configured. Set S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and S3_PUBLIC_BASE_URL.",
    );
  }
  const bucket = env.S3_BUCKET ?? "";
  const accessKeyId = env.S3_ACCESS_KEY_ID ?? "";
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY ?? "";
  const publicBaseUrl = (env.S3_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  const cacheKey = `${env.S3_ENDPOINT ?? ""}|${env.S3_REGION}|${bucket}|${env.S3_FORCE_PATH_STYLE ?? false}`;

  if (globalThis.__blogexpoS3Client?.key === cacheKey) {
    return globalThis.__blogexpoS3Client.instance;
  }

  const client = new S3Client({
    region: env.S3_REGION,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    forcePathStyle: env.S3_FORCE_PATH_STYLE ?? false,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  const instance: ConfiguredS3 = { client, bucket, publicBaseUrl };
  globalThis.__blogexpoS3Client = { key: cacheKey, instance };
  return instance;
}

export function buildPublicMediaUrl(storageKey: string): string {
  const env = getEnv();
  const base = (env.S3_PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  if (!base) {
    return `/${storageKey.replace(/^\/+/, "")}`;
  }
  return `${base}/${storageKey.replace(/^\/+/, "")}`;
}

export async function createPresignedUploadUrl(params: {
  storageKey: string;
  mimeType: AllowedMediaMimeType;
  sizeBytes: number;
}): Promise<{ uploadUrl: string; expiresInSeconds: number }> {
  const { client, bucket } = getS3Config();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: params.storageKey,
    ContentType: params.mimeType,
    ContentLength: params.sizeBytes,
    CacheControl: "private, no-store",
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: PRESIGN_EXPIRES_SECONDS,
  });

  return { uploadUrl, expiresInSeconds: PRESIGN_EXPIRES_SECONDS };
}

export async function headStorageObject(
  storageKey: string,
): Promise<{ contentLength: number; contentType: string | undefined } | null> {
  const { client, bucket } = getS3Config();
  try {
    const result = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: storageKey }),
    );
    return {
      contentLength: result.ContentLength ?? 0,
      contentType: result.ContentType,
    };
  } catch {
    return null;
  }
}

export async function getStorageObjectBytes(
  storageKey: string,
  maxBytes: number,
): Promise<Uint8Array> {
  const { client, bucket } = getS3Config();
  const result = await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: storageKey }),
  );
  if (!result.Body) {
    throw new HttpError(404, "Uploaded object body not found");
  }

  const stream = result.Body.transformToWebStream();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(
        413,
        "Uploaded object exceeded maximum allowed size",
      );
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export async function putProcessedObject(params: {
  storageKey: string;
  body: Buffer;
  contentType: string;
}): Promise<void> {
  const { client, bucket } = getS3Config();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: params.storageKey,
      Body: params.body,
      ContentType: params.contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
}

export async function deleteStorageObject(storageKey: string): Promise<void> {
  const { client, bucket } = getS3Config();
  await client
    .send(new DeleteObjectCommand({ Bucket: bucket, Key: storageKey }))
    .catch(() => {
      // Deletion is idempotent; ignore missing objects.
    });
}
