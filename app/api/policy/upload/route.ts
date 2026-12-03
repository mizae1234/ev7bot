import { NextRequest, NextResponse } from 'next/server'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import { env } from '@/lib/env'
import { parsePolicyFileName } from '@/lib/policy/policy-parser'
import { savePolicyPdfRecord } from '@/lib/policy/policy-service'
import { requireApiSession } from '@/lib/auth/server-auth'
import { validateUploadedFile } from '@/lib/security/file-validator'

export const dynamic = 'force-dynamic'

const MAX_BATCH_POLICY_FILES = 60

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
    const auth = await requireApiSession(req)
    if (!auth.ok) return auth.response

    const ev7UserId = auth.session.ev7UserId

    const formData = await req.formData()
    const files = formData.getAll('files').filter((f): f is File => f instanceof File)
    const globalCompany = (formData.get('insuranceCompany') as string) || 'ไอแคร์ประกันภัย'
    const metadataStr = (formData.get('metadata') as string) || ''

    if (files.length === 0) {
      return NextResponse.json({ error: 'ไม่พบไฟล์ PDF สำหรับอัปโหลด' }, { status: 400 })
    }

    if (files.length > MAX_BATCH_POLICY_FILES) {
      return NextResponse.json(
        { error: `อัปโหลดแบบกลุ่มได้ไม่เกินครั้งละ ${MAX_BATCH_POLICY_FILES} ไฟล์` },
        { status: 400 }
      )
    }

    let overridesMap: Record<string, Record<string, string>> = {}
    if (metadataStr) {
      try {
        overridesMap = JSON.parse(metadataStr)
      } catch {
        // ignore invalid json
      }
    }

    const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '')
    const results = []
    const errors: string[] = []

    for (const file of files) {
      try {
        // Enforce true %PDF- magic bytes & size limit
        const validated = await validateUploadedFile(file, ['pdf'], 20 * 1024 * 1024)
        if (!validated.ok) {
          errors.push(validated.error)
          continue
        }

        const parsed = parsePolicyFileName(file.name, file.size)
        const override = overridesMap[file.name] || {}

        const vinNo = override.vinNo || parsed.vinNo
        const docType = (override.docType || parsed.docType) as 'INSURANCE' | 'ACT' | 'UNKNOWN'
        const policyNo = override.policyNo || parsed.policyNo
        const policyType = override.policyType || parsed.policyType
        const policyTypeName = override.policyTypeName || parsed.policyTypeName
        const startDate = override.startDate || parsed.startDateStr
        const endDate = override.endDate || parsed.expiryDateStr
        const company = override.insuranceCompany || globalCompany

        if (!vinNo || !endDate || !policyNo || docType === 'UNKNOWN') {
          errors.push(
            `ไฟล์ "${file.name}": ข้อมูลไม่ครบถ้วนหรือไม่สามารถอ่านเลขตัวถัง/วันหมดอายุได้`
          )
          continue
        }

        const folder = docType === 'INSURANCE' ? 'Insurance' : 'Act'
        const s3Key = `Policies/${folder}/${yearMonth}/${validated.data.safeGeneratedName}`

        if (!env.MOCK_MODE) {
          await s3Client.send(
            new PutObjectCommand({
              Bucket: env.SPACES_BUCKET,
              Key: s3Key,
              Body: validated.data.buffer,
              ContentType: 'application/pdf',
              ACL: 'public-read',
            })
          )
        }

        await savePolicyPdfRecord({
          vinNo,
          docType,
          policyType,
          policyTypeName,
          policyNo,
          startDate,
          endDate,
          company,
          originalFileName: validated.data.sanitizedOriginalName,
          filePath: s3Key,
          fileSize: validated.data.size,
          userId: ev7UserId,
        })

        results.push({
          fileName: validated.data.sanitizedOriginalName,
          vinNo,
          docType,
          policyType,
          policyNo,
          endDate,
          s3Key,
        })
      } catch (fileErr: unknown) {
        console.error(`[Upload error for ${file.name}]`, fileErr)
        errors.push(`ไฟล์ "${file.name}": เกิดข้อผิดพลาดในการบันทึก`)
      }
    }

    return NextResponse.json({
      success: true,
      totalFiles: files.length,
      uploadedCount: results.length,
      failedCount: errors.length,
      results,
      errors,
    })
  } catch (err: unknown) {
    console.error('[POST /api/policy/upload Error]', err)
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการอัปโหลดไฟล์กรมธรรม์' },
      { status: 500 }
    )
  }
}
