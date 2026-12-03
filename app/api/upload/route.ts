import { NextRequest, NextResponse } from 'next/server'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { getMSSQLWritePool, sql } from '@/lib/mssql'
import { env } from '@/lib/env'
import { requireApiSession } from '@/lib/auth/server-auth'
import { validateUploadedFile } from '@/lib/security/file-validator'

export const dynamic = 'force-dynamic'

const MAX_UPLOAD_FILES = 15

const ALLOWED_PROCESS_TYPES = new Set([
  'MAINTENANCE',
  'MAINTENANCE_COMPLETED',
  'MAINTENANCE_COMPLETE',
  'VEHICLE_NOTES',
])

const s3Client = new S3Client({
  endpoint: env.SPACES_ENDPOINT,
  region: env.SPACES_REGION,
  credentials: {
    accessKeyId: env.SPACES_KEY,
    secretAccessKey: env.SPACES_SECRET,
  },
})

export async function POST(req: NextRequest) {
  try {
    // 1. Require authenticated employee session (no unauthenticated uploads!)
    const auth = await requireApiSession(req)
    if (!auth.ok) return auth.response

    const dbUserId = auth.session.ev7UserId

    const formData = await req.formData()
    const files = formData.getAll('files').filter((f): f is File => f instanceof File)
    const rawProcessType = ((formData.get('processType') as string) || 'MAINTENANCE').trim()
    const processType = ALLOWED_PROCESS_TYPES.has(rawProcessType) ? rawProcessType : 'MAINTENANCE'
    const maintenanceIdRaw = ((formData.get('maintenanceId') as string) || '').trim()

    if (files.length === 0) {
      return NextResponse.json({ error: 'ไม่พบไฟล์ที่ต้องการอัปโหลด' }, { status: 400 })
    }

    if (files.length > MAX_UPLOAD_FILES) {
      return NextResponse.json(
        { error: `อัปโหลดได้สูงสุดครั้งละไม่เกิน ${MAX_UPLOAD_FILES} ไฟล์` },
        { status: 400 }
      )
    }

    let parsedMaintId: number | null = null
    if (processType !== 'VEHICLE_NOTES') {
      parsedMaintId = parseInt(maintenanceIdRaw, 10)
      if (!maintenanceIdRaw || isNaN(parsedMaintId) || parsedMaintId <= 0) {
        return NextResponse.json(
          { error: 'รหัสใบแจ้งซ่อม (maintenanceId) ไม่ถูกต้อง' },
          { status: 400 }
        )
      }
    }

    // 2. Validate ALL file magic headers & sizes BEFORE touching S3 or DB
    const validatedFiles = []
    for (const file of files) {
      const check = await validateUploadedFile(file, ['image', 'pdf'])
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 400 })
      }
      validatedFiles.push(check.data)
    }

    const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '')

    if (env.MOCK_MODE) {
      return NextResponse.json({
        success: true,
        message: 'อัปโหลดไฟล์สำเร็จ (จำลองสถานะ MOCK_MODE)',
        files: validatedFiles.map((vf) => ({
          fileName: vf.safeGeneratedName,
          originalFileName: vf.sanitizedOriginalName,
          s3Key:
            processType === 'VEHICLE_NOTES'
              ? `VehicleNotes/${yearMonth}/${vf.safeGeneratedName}`
              : `Maintenance/${yearMonth}/${parsedMaintId}/${vf.safeGeneratedName}`,
          fileType: vf.canonicalMimeType,
          fileSize: vf.size,
        })),
      })
    }

    const pool = await getMSSQLWritePool()
    if (!pool) {
      return NextResponse.json(
        { error: 'ไม่สามารถเชื่อมต่อฐานข้อมูล SQL Server ได้' },
        { status: 500 }
      )
    }

    // 3. Verify target MaintenanceItemID actually exists in DB before storing objects
    if (parsedMaintId !== null) {
      const checkMaint = await pool
        .request()
        .input('maintId', sql.Int, parsedMaintId)
        .query(`SELECT TOP 1 MaintenanceItemID FROM dbo.EV_MaintenanceItem WHERE MaintenanceItemID = @maintId`)

      if (checkMaint.recordset.length === 0) {
        return NextResponse.json(
          { error: 'ไม่พบใบงานซ่อมที่ระบุในระบบ' },
          { status: 404 }
        )
      }
    }

    // 4. Upload validated binary content with randomized UUID filenames & safe headers
    const uploadedUrls = []
    for (const vf of validatedFiles) {
      const key =
        processType === 'VEHICLE_NOTES'
          ? `VehicleNotes/${yearMonth}/${vf.safeGeneratedName}`
          : `Maintenance/${yearMonth}/${parsedMaintId}/${vf.safeGeneratedName}`

      await s3Client.send(
        new PutObjectCommand({
          Bucket: env.SPACES_BUCKET,
          Key: key,
          Body: vf.buffer,
          ContentType: vf.canonicalMimeType,
          ContentDisposition: vf.canonicalMimeType === 'application/pdf' ? 'inline' : undefined,
          ACL: 'public-read',
        })
      )

      uploadedUrls.push({
        fileName: vf.safeGeneratedName,
        originalFileName: vf.sanitizedOriginalName,
        s3Key: key,
        fileType: vf.canonicalMimeType,
        fileSize: vf.size,
      })
    }

    if (processType === 'VEHICLE_NOTES') {
      return NextResponse.json({
        success: true,
        message: `อัปโหลดไฟล์สำเร็จจำนวน ${uploadedUrls.length} รายการ`,
        files: uploadedUrls,
      })
    }

    if (processType === 'MAINTENANCE_COMPLETED' || processType === 'MAINTENANCE_COMPLETE') {
      for (const fileInfo of uploadedUrls) {
        const insReq = pool.request()
        insReq.input('FN', sql.NVarChar, fileInfo.fileName)
        insReq.input('OFN', sql.NVarChar, fileInfo.originalFileName)
        insReq.input('SK', sql.NVarChar, fileInfo.s3Key)
        insReq.input('FS', sql.Int, fileInfo.fileSize)
        insReq.input('FT', sql.NVarChar, fileInfo.fileType)
        insReq.input('maintId', sql.Int, parsedMaintId)
        insReq.input('processType', sql.NVarChar, processType)
        insReq.input('userId', sql.Int, dbUserId)

        await insReq.query(`
          INSERT INTO dbo.FileAttachment (
              FileName,
              OriginalFileName,
              S3Key,
              FileSize,
              ContentType,
              ReferenceID,
              ReferenceType,
              UploadDate,
              CreatedBy,
              CreatedDate
          )
          VALUES (
              @FN,
              @OFN,
              @SK,
              @FS,
              @FT,
              @maintId,
              'MAINTENANCE_COMPLETE',
              GETDATE(),
              @userId,
              GETDATE()
          );
          DECLARE @NewFileID INT = SCOPE_IDENTITY();

          INSERT INTO dbo.EV_FileAttachmentMaintenanceItem (
              MaintenanceItemID,
              FileAttachmentID,
              ProcessType,
              IsActive,
              CreatedBy,
              CreatedDate
          )
          VALUES (
              @maintId,
              @NewFileID,
              @processType,
              1,
              @userId,
              GETDATE()
          );
        `)
      }
    } else {
      await pool
        .request()
        .input('MaintenanceItemID', sql.Int, parsedMaintId)
        .input('AttachmentsJson', sql.NVarChar(sql.MAX), JSON.stringify(uploadedUrls))
        .input('CreateUserID', sql.Int, dbUserId)
        .execute('dbo.sp_InsertMaintenanceAttachmentsJson')
    }

    return NextResponse.json({
      success: true,
      message: `อัปโหลดและลงทะเบียนภาพจำนวน ${uploadedUrls.length} รายการเรียบร้อยแล้ว`,
      files: uploadedUrls,
    })
  } catch (error: unknown) {
    console.error('[Upload API Error]', error)
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการอัปโหลดไฟล์' },
      { status: 500 }
    )
  }
}
