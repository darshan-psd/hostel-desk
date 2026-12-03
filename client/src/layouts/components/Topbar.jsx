import { ChevronDown, LogOut, Menu, UserRound } from 'lucide-react';
import Avatar from '@/components/ui/Avatar.jsx';
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from '@/components/ui/Dropdown.jsx';
import Logo from '@/components/ui/Logo.jsx';
import NotificationBell from '@/components/notifications/NotificationBell.jsx';
import { ROLE_META } from '@/constants/roles.js';

export default function Topbar({ role, user, onOpenMenu, onLogout }) {
  const meta = ROLE_META[role];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={onOpenMenu}
          className="-ml-1 rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="size-5" />
        </button>
        <div className="lg:hidden">
          <Logo compact />
        </div>
        <p className="hidden text-sm font-medium text-slate-500 lg:block">{meta.portal}</p>

        <div className="flex-1" />

        <NotificationBell role={role} />

        <Dropdown
          triggerLabel="Account menu"
          trigger={
            <span className="flex items-center gap-2.5 rounded-xl py-1 pl-1 pr-1.5 transition hover:bg-slate-100 sm:pr-2.5">
              <Avatar name={user.fullName} size="sm" />
              <span className="hidden text-left sm:block">
                <span className="block max-w-40 truncate text-sm font-semibold leading-tight text-slate-900">{user.fullName}</span>
                <span className="block text-xs leading-tight text-slate-500">{meta.label}</span>
              </span>
              <ChevronDown className="size-4 text-slate-400" aria-hidden="true" />
            </span>
          }
        >
          <DropdownLabel>
            <p className="truncate text-sm font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </DropdownLabel>
          <DropdownSeparator />
          <DropdownItem to={`${meta.home}/profile`} icon={UserRound}>
            My profile
          </DropdownItem>
          <DropdownItem onClick={onLogout} icon={LogOut} tone="danger">
            Sign out
          </DropdownItem>
        </Dropdown>
      </div>
    </header>
  );
}
