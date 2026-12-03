import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { env } from '@/lib/env'
import { lineClient } from '@/lib/line'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const body = await req.json()
    const { targetId, targetType, message } = body

    if (!targetId || !targetType || !message) {
      return NextResponse.json({ error: 'Missing targetId, targetType, or message' }, { status: 400 })
    }

    // Look up target name for logging
    let targetName = 'LINE Recipient'
    if (targetType === 'user') {
      const user = await prisma.lineRegistration.findUnique({
        where: { lineUserId: targetId }
      })
      if (user && user.displayName) {
        targetName = user.displayName
      }
    } else if (targetType === 'group') {
      const group = await prisma.lineGroup.findUnique({
        where: { groupId: targetId }
      })
      if (group && group.groupName) {
        targetName = group.groupName
      }
    }

    // Build the yellow/green themed LINE Flex message ("ประกาศจาก Butter 🧈💛")
    const flexMessage = {
      type: 'flex' as const,
      altText: '📢 ประกาศจาก Butter 🧈💛',
      contents: {
        type: 'bubble' as const,
        size: 'mega' as const,
        header: {
          type: 'box' as const,
          layout: 'vertical' as const,
          backgroundColor: '#FEF9C3', // Light Yellow (Amber-50/100)
          contents: [
            {
              type: 'text' as const,
              text: '📢 ประกาศจาก Butter 🧈💛',
              weight: 'bold' as const,
              size: 'lg' as const,
              color: '#854D0E' // Dark yellow/brown for readability
            }
          ],
          paddingAll: 'lg' as const,
        },
        body: {
          type: 'box' as const,
          layout: 'vertical' as const,
          contents: [
            {
              type: 'text' as const,
              text: message,
              wrap: true,
              size: 'md' as const,
              color: '#374151' // Dark grey for premium look
            }
          ],
          paddingAll: 'lg' as const,
        }
      }
    }

    // Send the message using LINE Messaging API
    if (env.MOCK_MODE) {
      console.log(`[Mock Butter Broadcast] Sending to ${targetType} (${targetName} - ID: ${targetId}):`, JSON.stringify(flexMessage, null, 2))
    } else {
      await lineClient.pushMessage(targetId, flexMessage)
    }

    // Log the broadcast event to database chat_logs
    await prisma.chatLog.create({
      data: {
        sourceType: targetType === 'group' ? 'group_broadcast' : 'user_broadcast',
        sourceId: targetId,
        userName: targetName,
        userMessage: `[ประกาศจาก Butter] ${message}`,
        botReply: `ประกาศจาก Butter (Flex Message)`
      }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[Admin Broadcast API Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
