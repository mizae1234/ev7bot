import { NextRequest, NextResponse } from 'next/server'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getMSSQLPool, sql } from '@/lib/mssql'
import { saveInspectionPhoto } from '@/lib/inspection/inspection-service'
import { saveErrorLog } from '@/lib/logger'
import { env } from '@/lib/env'
import { requireApiSession } from '@/lib/auth/server-auth'
import { validateUploadedFile } from '@/lib/security/file-validator'

export const dynamic = 'force-dynamic'

const MAX_INSPECTION_PHOTOS = 20

const s3Client = new S3Client({
  endpoint: env.SPACES_ENDPOINT,
  region: env.SPACES_REGION,
  credentials: {
    accessKeyId: env.SPACES_KEY,
    secretAccessKey: env.SPACES_SECRET,
  },
})

function sanitizeSegment(raw: string | null | undefined, fallback = ''): string {
  if (!raw) return fallback
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || fallback
}

export async function POST(req: NextRequest) {
  let inspectionIdStr = 'unknown'
  let categoryStr = 'unknown'
  let itemCodeStr: string | null = null
  let photoPositionStr: string | null = null
  let createUserIdNum: number | null = null

  try {
    const auth = await requireApiSession(req)
    if (!auth.ok) return auth.response

    createUserIdNum = auth.session.ev7UserId

    const formData = await req.formData()
    const files = formData.getAll('files').filter((f): f is File => f instanceof File)
    const inspectionIdRaw = ((formData.get('inspectionId') as string) || '').trim()
    const category = sanitizeSegment(formData.get('category') as string, 'GENERAL')
    const itemCode = sanitizeSegment(formData.get('itemCode') as string) || null
    const photoPosition =
      sanitizeSegment(
        (formData.get('photoPosition') as string) || (formData.get('position') as string)
      ) || null

    inspectionIdStr = inspectionIdRaw || 'unknown'
    categoryStr = category
    itemCodeStr = itemCode
    photoPositionStr = photoPosition

    if (files.length === 0) {
      return NextResponse.json({ error: 'ไม่พบไฟล์ภาพ' }, { status: 400 })
    }

    if (files.length > MAX_INSPECTION_PHOTOS) {
      return NextResponse.json(
        { error: `อัปโหลดรูปภาพได้ไม่เกินครั้งละ ${MAX_INSPECTION_PHOTOS} ไฟล์` },
        { status: 400 }
      )
    }

    const parsedInspectionId = parseInt(inspectionIdRaw, 10)
    if (!inspectionIdRaw || isNaN(parsedInspectionId) || parsedInspectionId <= 0) {
      return NextResponse.json({ error: 'รหัสใบตรวจสภาพ (inspectionId) ไม่ถูกต้อง' }, { status: 400 })
    }

    // Validate binary magic headers (strictly images only)
    const validatedFiles = []
    for (const file of files) {
      const check = await validateUploadedFile(file, ['image'])
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 400 })
      }
      validatedFiles.push(check.data)
    }

    if (!env.MOCK_MODE) {
      const pool = await getMSSQLPool()
      if (pool) {
        const existsRes = await pool
          .request()
          .input('inspId', sql.BigInt, parsedInspectionId)
          .query(`SELECT TOP 1 InspectionID FROM dbo.EV_Inspection WHERE InspectionID = @inspId`)

        if (existsRes.recordset.length === 0) {
          return NextResponse.json({ error: 'ไม่พบใบตรวจสภาพที่ระบุในระบบ' }, { status: 404 })
        }
      }
    }

    const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '')
    const uploadedPhotos = []

    for (const vf of validatedFiles) {
      const key = `Inspection/${yearMonth}/${parsedInspectionId}/${categoryStr}_${itemCodeStr || 'general'}_${photoPositionStr || 'pos'}_${vf.safeGeneratedName}`

      if (!env.MOCK_MODE) {
        await s3Client.send(
          new PutObjectCommand({
            Bucket: env.SPACES_BUCKET,
            Key: key,
            Body: vf.buffer,
            ContentType: vf.canonicalMimeType,
            ACL: 'public-read',
          })
        )
      }

      const photoId = await saveInspectionPhoto({
        inspectionId: parsedInspectionId,
        category: categoryStr,
        itemCode: itemCodeStr,
        photoPosition: photoPositionStr,
        s3Key: key,
        fileName: vf.safeGeneratedName,
        fileSize: vf.size,
        contentType: vf.canonicalMimeType,
        createUserId: createUserIdNum,
      })

      uploadedPhotos.push({
        inspectionPhotoId: photoId,
        s3Key: key,
        fileName: vf.safeGeneratedName,
        fileSize: vf.size,
        contentType: vf.canonicalMimeType,
        category: categoryStr,
        itemCode: itemCodeStr,
        photoPosition: photoPositionStr,
      })
    }

    return NextResponse.json({
      success: true,
      message: `อัปโหลดภาพสำเร็จ ${uploadedPhotos.length} รายการ`,
      photos: uploadedPhotos,
    })
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    const stack = error instanceof Error ? error.stack : null
    console.error('[Inspection Upload Error]', message)

    await saveErrorLog({
      functionName: 'API_INSPECTION_UPLOAD_POST',
      errorMessage: message,
      stackTrace: stack,
      pageUrl: '/api/inspection/upload',
      payload: {
        inspectionId: inspectionIdStr,
        category: categoryStr,
        itemCode: itemCodeStr,
        photoPosition: photoPositionStr,
      },
      userId: createUserIdNum,
    })

    return NextResponse.json({ error: 'เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ' }, { status: 500 })
  }
}
