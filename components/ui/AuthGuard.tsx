'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

interface AuthGuardProps {
  children: React.ReactNode
}

export function AuthGuard({ children }: AuthGuardProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [authenticated, setAuthenticated] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    const checkAuth = async () => {
      try {
        if (typeof window === 'undefined') return

        // 1. Verify active HttpOnly server session cookie first (fast & authoritative)
        const sessionCheck = await fetch('/api/auth/session', {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
        })

        if (sessionCheck.ok) {
          const data = await sessionCheck.json()
          if (data?.authenticated && data?.user) {
            // Ensure localStorage display profile stays synced for UI components
            const existingRaw = localStorage.getItem('liff_profile')
            let existingPic = ''
            if (existingRaw) {
              try {
                existingPic = JSON.parse(existingRaw)?.pictureUrl || ''
              } catch {
                // ignore
              }
            }
            localStorage.setItem(
              'liff_profile',
              JSON.stringify({
                userId: data.user.lineUserId,
                displayName: data.user.displayName,
                pictureUrl: existingPic,
                ev7UserId: data.user.ev7UserId,
                role: data.user.role,
              })
            )
            if (active) {
              setAuthenticated(true)
              setLoading(false)
            }
            return
          }
        }

        // 2. Strictly in local development (`NODE_ENV === 'development'` on localhost),
        //    request a server-minted local dev session cookie.
        const hostname = window.location.hostname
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
            if (active) {
              setAuthenticated(true)
              setLoading(false)
            }
            return
          }
        }

        // 3. No valid server cookie yet — attempt silent exchange via active LINE LIFF SDK token
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('การเชื่อมต่อกับ LINE หมดเวลา (Timeout)')), 6000)
        )

        const liffExchangePromise = (async () => {
          const configRes = await fetch('/api/config', { cache: 'no-store' })
          if (!configRes.ok) {
            throw new Error('ไม่สามารถดึงการตั้งค่า LINE LIFF ได้')
          }
          const { liffId } = await configRes.json()
          if (!liffId) {
            throw new Error('ไม่พบการตั้งค่า LIFF ID')
          }

          const liffModule = await import('@line/liff')
          const liff = liffModule.default

          if (!liff.id) {
            await liff.init({ liffId })
          }
          if (!active) return

          const currentPath = window.location.pathname + window.location.search

          if (!liff.isLoggedIn()) {
            localStorage.removeItem('liff_profile')
            router.replace(`/liff?path=${encodeURIComponent(currentPath)}`)
            return
          }

          const accessToken = liff.getAccessToken()
          if (!accessToken) {
            localStorage.removeItem('liff_profile')
            router.replace(`/liff?path=${encodeURIComponent(currentPath)}`)
            return
          }

          const exchangeRes = await fetch('/api/auth/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accessToken }),
          })

          const exchangeData = await exchangeRes.json().catch(() => ({}))

          if (!exchangeRes.ok) {
            localStorage.removeItem('liff_profile')
            throw new Error(exchangeData.error || 'บัญชีของคุณไม่มีสิทธิ์เข้าใช้งานระบบ')
          }

          if (exchangeData.needsRegistration || !exchangeData.authenticated) {
            router.replace(`/liff/register?path=${encodeURIComponent(currentPath)}`)
            return
          }

          const profile = await liff.getProfile().catch(() => null)
          localStorage.setItem(
            'liff_profile',
            JSON.stringify({
              userId: exchangeData.user.lineUserId,
              displayName: exchangeData.user.displayName,
              pictureUrl: profile?.pictureUrl || '',
              ev7UserId: exchangeData.user.ev7UserId,
              role: exchangeData.user.role,
            })
          )

          if (active) {
            setAuthenticated(true)
            setLoading(false)
          }
        })()

        await Promise.race([liffExchangePromise, timeoutPromise])
      } catch (err: unknown) {
        console.error('[AuthGuard Error]', err)
        if (active) {
          setAuthError(
            err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการตรวจสอบสิทธิ์เข้าสู่ระบบ'
          )
          setLoading(false)
        }
      }
    }

    checkAuth()

    return () => {
      active = false
    }
  }, [router])

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-zinc-50 via-white to-emerald-50/30 flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-sm">
          <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-zinc-600 font-medium animate-pulse">
            กำลังตรวจสอบสิทธิ์เข้าใช้งาน...
          </p>
        </div>
      </div>
    )
  }

  if (!authenticated) {
    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/'
    return (
      <div className="min-h-screen bg-gradient-to-br from-zinc-50 via-white to-emerald-50/30 flex items-center justify-center p-4">
        <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-xl border border-slate-200 text-center max-w-md w-full space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center text-2xl mx-auto">
            🔒
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-800">จำเป็นต้องยืนยันสิทธิ์เข้าใช้งาน</h3>
            <p className="text-xs text-slate-500">
              {authError || 'กรุณาเข้าสู่ระบบผ่าน LINE เพื่อยืนยันสิทธิ์การเข้าใช้งานหน้านี้'}
            </p>
          </div>
          <div className="pt-2 flex flex-col gap-2">
            <button
              onClick={() => router.replace(`/liff?path=${encodeURIComponent(currentPath)}`)}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>🔑 เข้าสู่ระบบผ่าน LINE</span>
            </button>
            <button
              onClick={() => window.location.reload()}
              className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-medium transition cursor-pointer"
            >
              🔄 ลองใหม่อีกครั้ง
            </button>
          </div>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
