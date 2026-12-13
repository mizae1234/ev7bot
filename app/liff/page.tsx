'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

function sanitizeInternalPath(raw: string | null): string {
  if (!raw) return '/dashboard'
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/dashboard'
  }
  return trimmed
}

function LiffContent() {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isFriend, setIsFriend] = useState<boolean>(true)

  useEffect(() => {
    let active = true

    const initLiff = async () => {
      try {
        const hostname = typeof window !== 'undefined' ? window.location.hostname : ''
        const isStrictLocalhost =
          process.env.NODE_ENV === 'development' &&
          (hostname === 'localhost' ||
            hostname === '127.0.0.1' ||
            hostname === '[::1]' ||
            hostname === '::1')

        if (isStrictLocalhost) {
          const devRes = await fetch('/api/auth/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ devLocalLogin: true }),
          })
          if (devRes.ok) {
            const devData = await devRes.json()
            localStorage.setItem(
              'liff_profile',
              JSON.stringify({
                userId: devData.user.lineUserId,
                displayName: devData.user.displayName,
                pictureUrl: '',
                ev7UserId: devData.user.ev7UserId,
                role: devData.user.role,
              })
            )
            const redirectTarget = sanitizeInternalPath(searchParams.get('path'))
            router.replace(redirectTarget)
            return
          }
        }

        const configRes = await fetch('/api/config', { cache: 'no-store' })
        if (!configRes.ok) {
          throw new Error('Failed to fetch LIFF configuration from server')
        }
        const { liffId } = await configRes.json()

        if (!liffId) {
          throw new Error('NEXT_PUBLIC_LINE_LIFF_ID is not configured on the server')
        }

        const liffModule = await import('@line/liff')
        const liff = liffModule.default

        await liff.init({ liffId })
        if (!active) return

        if (!liff.isLoggedIn()) {
          liff.login({ redirectUri: window.location.href })
          return
        }

        const friendship = await liff.getFriendship()
        if (!friendship.friendFlag) {
          setIsFriend(false)
          setLoading(false)
          return
        }

        const accessToken = liff.getAccessToken()
        if (!accessToken) {
          liff.login({ redirectUri: window.location.href })
          return
        }

        const profile = await liff.getProfile()

        // Exchange real LINE Access Token for a server-verified HttpOnly session cookie
        const sessionRes = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken }),
        })

        const sessionData = await sessionRes.json().catch(() => ({}))
        if (!sessionRes.ok) {
          throw new Error(sessionData.error || 'ไม่สามารถยืนยันตัวตนเข้าสู่ระบบได้')
        }

        try {
          localStorage.setItem(
            'liff_profile',
            JSON.stringify({
              userId: profile.userId,
              displayName: profile.displayName,
              pictureUrl: profile.pictureUrl,
              statusMessage: profile.statusMessage,
              ev7UserId: sessionData.user?.ev7UserId,
              role: sessionData.user?.role,
            })
          )
        } catch (storageErr) {
          console.error('[LIFF] Failed to cache profile in localStorage:', storageErr)
        }

        const redirectTarget = sanitizeInternalPath(searchParams.get('path'))

        if (sessionData.needsRegistration || !sessionData.authenticated) {
          router.replace(`/liff/register?path=${encodeURIComponent(redirectTarget)}`)
        } else {
          router.replace(redirectTarget)
        }
      } catch (err) {
        console.error('[LIFF Error]', err)
        if (active) {
          setError(err instanceof Error ? err.message : String(err))
          setLoading(false)
        }
      }
    }

    initLiff()

    return () => {
      active = false
    }
  }, [router, searchParams])

  const handleClose = async () => {
    try {
      const liffModule = await import('@line/liff')
      const liff = liffModule.default
      if (liff.isInClient()) {
        liff.closeWindow()
      } else {
        window.close()
      }
    } catch {
      window.close()
    }
  }

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col items-center justify-center p-6 text-center">
      {loading && !error && (
        <div className="space-y-4">
          <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-zinc-600 dark:text-zinc-400 font-medium animate-pulse">
            กำลังเชื่อมต่อกับระบบ LINE และยืนยันสิทธิ์...
          </p>
        </div>
      )}

      {!loading && !isFriend && (
        <div className="max-w-md bg-white dark:bg-zinc-900 p-8 rounded-2xl shadow-lg border border-zinc-200 dark:border-zinc-800 space-y-6">
          <div className="w-16 h-16 bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400 rounded-full flex items-center justify-center mx-auto text-3xl">
            👋
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
              กรุณาเพิ่มเพื่อนก่อนใช้งาน
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
              คุณจำเป็นต้องเพิ่มเพื่อน (Add Friend) กับบัญชี LINE Official Account ของเราก่อน จึงจะสามารถเข้าดูข้อมูลบนแดชบอร์ดและรับการแจ้งเตือนได้
            </p>
          </div>
          <div className="pt-2">
            <button
              onClick={handleClose}
              className="w-full py-2.5 px-4 bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-900 font-medium rounded-xl transition cursor-pointer"
            >
              ปิดหน้าต่างเพื่อไปเพิ่มเพื่อน
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="max-w-md bg-white dark:bg-zinc-900 p-8 rounded-2xl shadow-lg border border-rose-200 dark:border-rose-900/50 space-y-4">
          <div className="w-12 h-12 bg-rose-100 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400 rounded-full flex items-center justify-center mx-auto text-xl font-bold">
            !
          </div>
          <h2 className="text-lg font-bold text-rose-600 dark:text-rose-400">
            เกิดข้อผิดพลาดในการยืนยันสิทธิ์
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 break-words font-mono bg-zinc-100 dark:bg-zinc-950 p-3 rounded-lg">
            {error}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="w-full mt-2 py-2 px-4 bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-sm font-medium rounded-xl transition cursor-pointer"
          >
            ลองใหม่อีกครั้ง
          </button>
        </div>
      )}
    </div>
  )
}

export default function LiffPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto" />
        </div>
      }
    >
      <LiffContent />
    </Suspense>
  )
}
