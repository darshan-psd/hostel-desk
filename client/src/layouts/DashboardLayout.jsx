import { Suspense, useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { useAuth } from '@/hooks/useAuth.js';
import { useToast } from '@/hooks/useToast.js';
import SidebarContent from './components/SidebarContent.jsx';
import Topbar from './components/Topbar.jsx';

/** Shell shared by the Student, Admin and Staff portals. */
export default function DashboardLayout({ role }) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNavOpen]);

  const requestLogout = () => {
    setMobileNavOpen(false);
    setConfirmLogout(true);
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      toast.success('You have been signed out.');
    } catch {
      toast.info('You have been signed out on this device.');
    } finally {
      setSigningOut(false);
      setConfirmLogout(false);
      navigate('/login', { replace: true });
    }
  };

  if (!user) return null;

  return (
    <div className="min-h-dvh bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-slate-200 lg:block">
        <SidebarContent role={role} user={user} onLogout={requestLogout} />
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 animate-fade-in bg-slate-900/50" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
          <div className="relative h-full w-72 max-w-[85vw] animate-slide-in-left shadow-pop">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="absolute right-3 top-3.5 z-10 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close navigation menu"
            >
              <X className="size-5" />
            </button>
            <SidebarContent role={role} user={user} onNavigate={() => setMobileNavOpen(false)} onLogout={requestLogout} />
          </div>
        </div>
      )}

      <div className="lg:pl-64">
        <Topbar role={role} user={user} onOpenMenu={() => setMobileNavOpen(true)} onLogout={requestLogout} />
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={handleLogout}
        loading={signingOut}
        tone="primary"
        title="Sign out?"
        message="You will need to sign in again to access your account."
        confirmLabel="Sign out"
      />
    </div>
  );
}
