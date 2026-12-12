import { Response } from 'express';
import { fetchStoredDocument } from '../services/storage.service.js';
import { sendError } from './response.js';

/**
 * Fetches a candidate CV document via StorageService (including authenticated
 * Cloudinary fallback) and streams it inline to the Express response.
 */
export async function streamCvDocumentResponse(
  res: Response,
  cvUrl: string | null | undefined,
  candidateName: string | null | undefined,
  missingMessage: string
): Promise<void> {
  if (!cvUrl || !cvUrl.trim()) {
    sendError(res, missingMessage, 404);
    return;
  }

  const stored = await fetchStoredDocument(cvUrl);
  if (!stored) {
    console.error(`[streamCvDocumentResponse] Failed to retrieve CV document from storage: ${cvUrl}`);
    sendError(res, 'Unable to retrieve CV document from storage.', 502);
    return;
  }

  const cleanCandidateName = (candidateName || 'Candidate').replace(/[^a-zA-Z0-9_-]/g, '_');
  res.removeHeader('X-Frame-Options');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Type', stored.contentType || 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${cleanCandidateName}_Curriculum_Vitae.pdf"`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(stored.buffer);
}
