'use client'
import { useState, useEffect, Suspense } from 'react'
import { friendlyErrorMessage } from '@/lib/utils'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Building2, Lock, User, LogIn } from 'lucide-react'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (searchParams.get('deactivated') === '1') {
      toast.error('Your account has been deactivated. Contact your admin.')
    }
  }, [searchParams])

  async function handleLogin() {
    if (!username || !password) { toast.error('Please fill all fields'); return }
    setLoading(true)
    const sb = createClient()

    // Auto-detect: an email address logs in as owner/admin,
    // anything else is treated as a tenant's mobile number.
    const isEmail = username.includes('@')
    const email = isEmail ? username.trim() : `${username.replace(/\D/g, '')}@pgmanager.local`

    const { data, error } = await sb.auth.signInWithPassword({ email, password })
    if (error) { toast.error(friendlyErrorMessage(error)); setLoading(false); return }

    const { data: profile } = await sb
      .from('profiles').select('role').eq('id', data.user.id).single()

    if (profile?.role === 'super_admin') router.push('/admin')
    else if (profile?.role === 'tenant') router.push('/portal')
    else router.push('/dashboard')
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-orange-50 to-amber-50 p-4">
      <div className="w-full max-w-sm">

        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-[#F15A24] flex items-center justify-center shadow-lg mb-3">
            <Building2 className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-xl font-extrabold text-gray-900">Rentivo</h1>
          <p className="text-sm text-gray-500 mt-1">Smart property management</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
          <div className="space-y-4">
            {/* Username */}
            <div>
              <label className="text-xs font-semibold text-gray-600 tracking-wide block mb-1.5">
                Email or Mobile Number
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="owner@email.com or 9876543210"
                  onKeyDown={e => e.key === 'Enter' && handleLogin()}
                  className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-base sm:text-sm focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="text-xs font-semibold text-gray-600 tracking-wide block mb-1.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter password"
                  onKeyDown={e => e.key === 'Enter' && handleLogin()}
                  className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-base sm:text-sm focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>

            <button
              onClick={handleLogin}
              disabled={loading}
              className="w-full py-2.5 bg-[#F15A24] hover:bg-[#d94f1f] text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition disabled:opacity-50 mt-2"
            >
              <LogIn className="w-4 h-4" />
              {loading ? 'Signing in…' : 'Sign In'}
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-gray-400 mt-4">
          Don&apos;t have access? Contact your PG owner or admin.
        </p>
        <p className="text-center text-xs text-gray-400 mt-2">
          By signing in you agree to our{' '}
          <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
        </p>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  )
}
