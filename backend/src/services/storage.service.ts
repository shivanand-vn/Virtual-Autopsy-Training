import { uploadToR2, getObjectStream } from './r2.service.js';
import { uploadToCloudinary, deleteFromCloudinary, fetchFromCloudinary } from './cloudinary.service.js';
import { env } from '../config/env.js';

/**
 * Universal Storage Provider
 * Allows seamless switching between Cloudinary, Cloudflare R2, and Supabase S3
 * with zero changes to controllers or database schema.
 */
export async function uploadDocument(
  fileBuffer: Buffer,
  folder: string,
  fileName: string,
  contentType: string
): Promise<string> {
  const isPdf = contentType.includes('pdf');

  // 1. If Cloudinary credentials are provided, use Cloudinary
  if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    try {
      return await uploadToCloudinary(fileBuffer, folder, fileName, isPdf);
    } catch (err) {
      console.error('Cloudinary upload error:', err);
    }
  }

  // 2. If Cloudflare R2 credentials are provided, use Cloudflare R2
  if (
    env.CLOUDFLARE_ACCOUNT_ID &&
    env.CLOUDFLARE_R2_ACCESS_KEY_ID &&
    env.CLOUDFLARE_R2_SECRET_ACCESS_KEY
  ) {
    try {
      const key = `${folder}/${fileName}`;
      return await uploadToR2(fileBuffer, key, contentType);
    } catch (err) {
      console.error('Cloudflare R2 upload error:', err);
    }
  }

  // 3. Fallback mock URL for local development
  const sanitized = fileName.replace(/[^a-zA-Z0-9.-]/g, '_');
  return `/uploads/${folder}/${sanitized}`;
}

export async function deleteDocument(fileUrlOrKey: string): Promise<boolean> {
  if (!fileUrlOrKey) return false;

  // 1. If it's a Cloudinary asset or URL
  if (fileUrlOrKey.includes('cloudinary.com') || (env.CLOUDINARY_CLOUD_NAME && !fileUrlOrKey.startsWith('http'))) {
    return await deleteFromCloudinary(fileUrlOrKey);
  }

  return false;
}

/**
 * Retrieves a stored document buffer from Cloudinary (using authenticated download
 * fallback when CDN PDF restrictions return 401), Cloudflare R2, or an external HTTP URL.
 */
export async function fetchStoredDocument(
  fileUrl: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!fileUrl || !fileUrl.trim()) return null;
  const trimmed = fileUrl.trim();

  // 1. Cloudinary assets (handles direct CDN and signed private_download_url fallback)
  if (trimmed.includes('cloudinary.com')) {
    return await fetchFromCloudinary(trimmed);
  }

  // 2. Cloudflare R2 relative key path (/api/files/<key>)
  if (trimmed.startsWith('/api/files/')) {
    try {
      const key = decodeURIComponent(trimmed.replace(/^\/api\/files\//, ''));
      const obj = await getObjectStream(key);
      if (!obj.Body) return null;
      const chunks: Buffer[] = [];
      for await (const chunk of obj.Body as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);
      const isPdfMagic = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
      return {
        buffer,
        contentType: isPdfMagic || trimmed.toLowerCase().includes('.pdf')
          ? 'application/pdf'
          : (obj.ContentType || 'application/octet-stream'),
      };
    } catch (err) {
      console.error('[fetchStoredDocument] Failed to stream R2 object:', err);
      return null;
    }
  }

  // 3. Generic HTTP(S) URL
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(trimmed, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      const buffer = Buffer.from(await res.arrayBuffer());
      const isPdfMagic = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
      return {
        buffer,
        contentType: isPdfMagic || trimmed.toLowerCase().includes('.pdf')
          ? 'application/pdf'
          : (res.headers.get('content-type') || 'application/octet-stream'),
      };
    } catch {
      return null;
    }
  }

  return null;
}
