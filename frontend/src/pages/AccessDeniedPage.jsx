// src/pages/AccessDeniedPage.jsx
// 403: shown only to signed-in staff who open the other staff area
// (Admin → /superadmin, Super Admin → /admin).
import { useNavigate } from 'react-router-dom'
import { ShieldX, LayoutDashboard, HardHat } from 'lucide-react'

const ICON = { strokeWidth: 1.75 }

export default function AccessDeniedPage() {
  const navigate = useNavigate()
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 antialiased" style={{ fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif" }}>
      <header className="h-16 px-5 sm:px-8 flex items-center">
        <span className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center shadow-sm">
            <HardHat size={18} strokeWidth={2} className="text-white" />
          </span>
          <span className="text-left leading-tight">
            <span className="block text-[15px] font-semibold text-slate-900">SkillConnect</span>
            <span className="block text-xs text-slate-500">Emerald Builders</span>
          </span>
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-16">
        <div className="w-full max-w-md text-center">
          <span className="mx-auto w-14 h-14 rounded-2xl bg-red-50 ring-1 ring-red-100 text-red-600 flex items-center justify-center">
            <ShieldX size={26} {...ICON} />
          </span>
          <p className="mt-6 text-sm font-semibold text-red-600 tracking-wide">403</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">Access denied</h1>
          <p className="mt-2 text-sm text-slate-500 leading-relaxed">
            Your account doesn't have permission to open this page. If you think this is a mistake, contact your Super Admin.
          </p>
          <div className="mt-8 flex justify-center">
            <button onClick={() => navigate('/dashboard', { replace: true })}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition-colors">
              <LayoutDashboard size={16} {...ICON} />Back to my dashboard
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}