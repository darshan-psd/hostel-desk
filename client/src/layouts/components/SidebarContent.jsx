import { Link, NavLink } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import Avatar from '@/components/ui/Avatar.jsx';
import Logo from '@/components/ui/Logo.jsx';
import { NAVIGATION } from '@/config/navigation.js';
import { ROLE_META } from '@/constants/roles.js';
import { cn } from '@/utils/cn.js';

export default function SidebarContent({ role, user, onNavigate, onLogout }) {
  const sections = NAVIGATION[role] ?? [];
  const meta = ROLE_META[role];

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 shrink-0 items-center border-b border-slate-100 px-5">
        <Link to={meta.home} onClick={onNavigate} className="rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25">
          <Logo />
        </Link>
      </div>

      <div className="px-5 pt-5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-brand-700">
          <span className="size-1.5 rounded-full bg-brand-500" aria-hidden="true" />
          {meta.portal}
        </span>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
        {sections.map((section, index) => (
          <div key={section.title ?? index} className={cn(index > 0 && 'mt-6')}>
            {section.title && (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{section.title}</p>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium outline-none transition',
                        'focus-visible:ring-4 focus-visible:ring-brand-500/25',
                        isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon
                          className={cn('size-[18px] shrink-0', isActive ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-500')}
                          aria-hidden="true"
                        />
                        {item.label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-100 p-3">
        <div className="flex items-center gap-3 rounded-xl p-2">
          <Avatar name={user.fullName} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg p-2 text-slate-400 outline-none transition hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-4 focus-visible:ring-brand-500/25"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
}
