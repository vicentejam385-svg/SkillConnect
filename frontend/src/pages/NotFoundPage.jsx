// src/pages/NotFoundPage.jsx
// Shown for any page that doesn't exist, and also for /admin and /superadmin
// when the visitor isn't allowed there, so those pages look like they don't exist.
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Home, HardHat, SearchX } from 'lucide-react'

const ICON = { strokeWidth: 1.75 }

export default function NotFoundPage() {
  const navigate = useNavigate()
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 antialiased" style={{ fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif" }}>
      <header className="h-16 px-5 sm:px-8 flex items-center">
        <button onClick={() => navigate('/')} className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center shadow-sm">
            <HardHat size={18} strokeWidth={2} className="text-white" />
          </span>
          <span className="text-left leading-tight">
            <span className="block text-[15px] font-semibold text-slate-900">SkillConnect</span>
            <span className="block text-xs text-slate-500">Emerald Builders</span>
          </span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-16">
        <div className="w-full max-w-md text-center">
          <span className="mx-auto w-14 h-14 rounded-2xl bg-white ring-1 ring-slate-200 shadow-sm text-slate-400 flex items-center justify-center">
            <SearchX size={26} {...ICON} />
          </span>
          <p className="mt-6 text-sm font-semibold text-emerald-700 tracking-wide">404</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">Page not found</h1>
          <p className="mt-2 text-sm text-slate-500 leading-relaxed">
            Sorry, we couldn't find the page you're looking for. It may have been moved, or the link may be wrong.
          </p>
          <div className="mt-8 flex flex-col-reverse sm:flex-row items-center justify-center gap-2.5">
            <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors">
              <ArrowLeft size={16} {...ICON} />Go back
            </button>
            <button onClick={() => navigate('/')}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition-colors">
              <Home size={16} {...ICON} />Go to home page
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}