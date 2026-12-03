import crypto from 'crypto'

export type AllowedFileKind = 'image' | 'pdf'

export interface ValidatedUploadFile {
  buffer: Buffer
  canonicalMimeType: string
  canonicalExt: string
  safeGeneratedName: string
  sanitizedOriginalName: string
  size: number
}

export const DEFAULT_MAX_FILE_BYTES = 15 * 1024 * 1024 // 15 MB

function detectMagicType(
  buf: Buffer
): { kind: AllowedFileKind; mime: string; ext: string } | null {
  if (buf.length < 12) return null

  // 1. JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { kind: 'image', mime: 'image/jpeg', ext: '.jpg' }
  }

  // 2. PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { kind: 'image', mime: 'image/png', ext: '.png' }
  }

  // 3. WEBP: 'RIFF' .... 'WEBP'
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { kind: 'image', mime: 'image/webp', ext: '.webp' }
  }

  // 4. HEIC / HEIF (iOS camera photos): .... 'ftyp' <brand>
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase()
    if (['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(brand)) {
      return { kind: 'image', mime: 'image/heic', ext: '.heic' }
    }
  }

  // 5. PDF: '%PDF-'
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { kind: 'pdf', mime: 'application/pdf', ext: '.pdf' }
  }

  return null
}

function sanitizeDisplayFileName(originalName: string): string {
  const cleaned = originalName
    .replace(/[\r\n\0]/g, '')
    .replace(/[\\/]/g, '_')
    .trim()
  return cleaned.slice(0, 180) || 'attachment'
}

export async function validateUploadedFile(
  file: File,
  allowedKinds: AllowedFileKind[],
  maxBytes: number = DEFAULT_MAX_FILE_BYTES
): Promise<
  | { ok: true; data: ValidatedUploadFile }
  | { ok: false; error: string }
> {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return { ok: false, error: 'รูปแบบไฟล์ไม่ถูกต้อง' }
  }

  if (file.size <= 0) {
    return { ok: false, error: `ไฟล์ "${file.name}" มีขนาดว่างเปล่า` }
  }

  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024))
    return {
      ok: false,
      error: `ไฟล์ "${file.name}" มีขนาดเกินกำหนดสูงสุด (${maxMb} MB)`,
    }
  }

  const arrayBuffer = await file.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)

  const detected = detectMagicType(buffer)
  if (!detected || !allowedKinds.includes(detected.kind)) {
    const allowedText =
      allowedKinds.includes('image') && allowedKinds.includes('pdf')
        ? 'รูปภาพ (JPG, PNG, WEBP, HEIC) หรือ PDF'
        : allowedKinds.includes('pdf')
          ? 'ไฟล์เอกสาร PDF เท่านั้น'
          : 'ไฟล์รูปภาพ (JPG, PNG, WEBP, HEIC) เท่านั้น'

    return {
      ok: false,
      error: `ไม่อนุญาตให้อัปโหลดไฟล์ "${file.name}" — รองรับเฉพาะ${allowedText}`,
    }
  }

  const safeGeneratedName = `${Date.now()}_${crypto.randomUUID()}${detected.ext}`

  return {
    ok: true,
    data: {
      buffer,
      canonicalMimeType: detected.mime,
      canonicalExt: detected.ext,
      safeGeneratedName,
      sanitizedOriginalName: sanitizeDisplayFileName(file.name),
      size: buffer.length,
    },
  }
}
