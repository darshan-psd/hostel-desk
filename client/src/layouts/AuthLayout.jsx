import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { ClipboardList, ShieldCheck, Activity } from 'lucide-react';
import PageLoader from '@/components/ui/PageLoader.jsx';

const HIGHLIGHTS = [
  {
    icon: ClipboardList,
    title: 'Report an issue in under a minute',
    text: 'Pick a category, describe the problem and add a photo. Your room is filled in for you.',
  },
  {
    icon: Activity,
    title: 'Follow every step',
    text: 'See when your complaint is reviewed, assigned, worked on and resolved.',
  },
  {
    icon: ShieldCheck,
    title: 'Checked before it is closed',
    text: 'Wardens verify completed work, and you can reopen anything that is not fixed.',
  },
];

/** @param {{ wide?: boolean }} props  wide: room for two-column forms (registration). */
export default function AuthLayout({ wide = false }) {
  return (
    <div className="grid min-h-dvh bg-white lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-brand-950 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        {/* Decorative background */}
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -left-24 -top-24 size-96 rounded-full bg-brand-600/40 blur-3xl" />
          <div className="absolute -bottom-32 right-0 size-112 rounded-full bg-indigo-500/20 blur-3xl" />
          <svg className="absolute inset-0 size-full opacity-[0.07]" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="auth-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M32 0H0V32" fill="none" stroke="white" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#auth-grid)" />
          </svg>
        </div>

        <div className="relative flex items-center gap-4">
          <img src="/dsu-logo.png" alt="" width={64} height={64} className="size-16 rounded-full bg-white p-1 shadow-lg" />
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-tight">Dhanalakshmi Srinivasan University</p>
            <p className="mt-0.5 text-sm font-medium text-brand-200">DSU Help Desk · Hostel Help &amp; Maintenance</p>
          </div>
        </div>

        <div className="relative max-w-md">
          <h2 className="text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
            Hostel problems, <span className="text-brand-300">sorted faster.</span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-brand-100/90">
            One place for students, wardens and the maintenance team to report, assign and resolve hostel issues.
          </p>
          <ul className="mt-10 space-y-6">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-inset ring-white/15">
                  <Icon className="size-5 text-brand-200" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-brand-100/80">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-brand-200/70">© {new Date().getFullYear()} Dhanalakshmi Srinivasan University · DSU Help Desk</p>
      </aside>

      <main className="flex flex-col px-4 py-8 sm:px-8 lg:px-12">
        <div className="flex items-center gap-3 lg:hidden">
          <img src="/dsu-logo.png" alt="" width={48} height={48} className="size-12 rounded-full" />
          <div className="leading-tight">
            <p className="font-bold text-slate-900">Dhanalakshmi Srinivasan University</p>
            <p className="text-xs font-medium text-slate-500">DSU Help Desk · Hostel Help &amp; Maintenance</p>
          </div>
        </div>
        <div className={`mx-auto my-auto w-full py-10 ${wide ? 'max-w-xl' : 'max-w-104'}`}>
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
