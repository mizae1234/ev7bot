import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireApiSession } from '@/lib/auth/server-auth'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    // Per AGENTS.md TASK_NOTES_PERMISSIONS: restricted strictly to ADMIN or SUPER_ADMIN
    const auth = await requireApiSession(req, ['ADMIN', 'SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const searchParams = req.nextUrl.searchParams

    const targetIdStr = searchParams.get('id')
    if (targetIdStr) {
      const targetId = parseInt(targetIdStr, 10)
      if (!isNaN(targetId)) {
        const task = await prisma.taskNote.findUnique({ where: { id: targetId } })
        return NextResponse.json({ tasks: task ? [task] : [], total: task ? 1 : 0 })
      }
    }

    const page = parseInt(searchParams.get('page') || '1', 10)
    const limit = parseInt(searchParams.get('limit') || '20', 10)
    const search = searchParams.get('search') || ''
    const status = searchParams.get('status') || 'all'

    const skip = (page - 1) * limit
    const where: Record<string, unknown> = {}

    if (status !== 'all') {
      where.status = status
    }

    if (search) {
      where.OR = [
        { assigneeName: { contains: search, mode: 'insensitive' } },
        { taskDetail: { contains: search, mode: 'insensitive' } },
        { vehicleRef: { contains: search, mode: 'insensitive' } },
      ]
    }

    const [tasks, total, pendingCount, completedCount] = await Promise.all([
      prisma.taskNote.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      prisma.taskNote.count({ where }),
      prisma.taskNote.count({ where: { status: 'PENDING' } }),
      prisma.taskNote.count({ where: { status: 'COMPLETED' } }),
    ])

    return NextResponse.json({
      tasks,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      summary: {
        pending: pendingCount,
        completed: completedCount,
        total: pendingCount + completedCount,
      },
    })
  } catch (error) {
    console.error('[Tasks API GET Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['ADMIN', 'SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const body = await req.json()
    const {
      vehicleRef,
      assigneeName,
      taskDetail,
      dueDate,
      alertTarget,
      groupId,
      assigneeLineUserId,
    } = body

    if (!taskDetail) {
      return NextResponse.json({ error: 'Missing taskDetail' }, { status: 400 })
    }

    let resolvedLineUserId = assigneeLineUserId || null
    if (!resolvedLineUserId && assigneeName && assigneeName !== 'ยังไม่ทราบผู้รับผิดชอบ') {
      try {
        const matchedUser = await prisma.lineRegistration.findFirst({
          where: {
            isActive: true,
            displayName: {
              contains: assigneeName,
              mode: 'insensitive',
            },
          },
        })
        if (matchedUser) {
          resolvedLineUserId = matchedUser.lineUserId
        }
      } catch (err) {
        console.error('[Tasks API POST] Failed to resolve assignee LINE ID:', err)
      }
    }

    const task = await prisma.taskNote.create({
      data: {
        vehicleRef: vehicleRef || null,
        assigneeName: assigneeName || 'ยังไม่ทราบผู้รับผิดชอบ',
        taskDetail,
        dueDate: dueDate ? new Date(dueDate) : null,
        createUserId: auth.session.lineUserId,
        createUserName: auth.session.displayName || null,
        status: 'PENDING',
        alertTarget: alertTarget || 'NONE',
        groupId: groupId || null,
        assigneeLineUserId: resolvedLineUserId,
      },
    })

    return NextResponse.json({ success: true, task })
  } catch (error) {
    console.error('[Tasks API POST Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['ADMIN', 'SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const body = await req.json()
    const {
      id,
      action,
      vehicleRef,
      assigneeName,
      taskDetail,
      dueDate,
      alertTarget,
      groupId,
      assigneeLineUserId,
    } = body

    const taskId = parseInt(String(id), 10)
    if (isNaN(taskId)) {
      return NextResponse.json({ error: 'Invalid Task ID' }, { status: 400 })
    }

    const task = await prisma.taskNote.findUnique({
      where: { id: taskId },
    })

    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 })
    }

    if (action === 'resolve') {
      const updated = await prisma.taskNote.update({
        where: { id: taskId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      })
      return NextResponse.json({ success: true, task: updated })
    }

    if (action === 'edit') {
      let resolvedLineUserId = assigneeLineUserId || null
      if (!resolvedLineUserId && assigneeName && assigneeName !== 'ยังไม่ทราบผู้รับผิดชอบ') {
        try {
          const matchedUser = await prisma.lineRegistration.findFirst({
            where: {
              isActive: true,
              displayName: {
                contains: assigneeName,
                mode: 'insensitive',
              },
            },
          })
          if (matchedUser) {
            resolvedLineUserId = matchedUser.lineUserId
          }
        } catch (err) {
          console.error('[Tasks API PATCH] Failed to resolve assignee LINE ID:', err)
        }
      }

      const updated = await prisma.taskNote.update({
        where: { id: taskId },
        data: {
          vehicleRef: vehicleRef || null,
          assigneeName: assigneeName || 'ยังไม่ทราบผู้รับผิดชอบ',
          taskDetail: taskDetail || task.taskDetail,
          dueDate: dueDate ? new Date(dueDate) : null,
          alertTarget: alertTarget || 'NONE',
          groupId: groupId || null,
          assigneeLineUserId: resolvedLineUserId,
        },
      })
      return NextResponse.json({ success: true, task: updated })
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  } catch (error) {
    console.error('[Tasks API PATCH Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireApiSession(req, ['ADMIN', 'SUPER_ADMIN'])
    if (!auth.ok) return auth.response

    const idStr = req.nextUrl.searchParams.get('id')
    if (!idStr) {
      return NextResponse.json({ error: 'Missing id parameter' }, { status: 400 })
    }

    const taskId = parseInt(idStr, 10)
    if (isNaN(taskId)) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 })
    }

    await prisma.taskNote.delete({
      where: { id: taskId },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[Tasks API DELETE Error]', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
