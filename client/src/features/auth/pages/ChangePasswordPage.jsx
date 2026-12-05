import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { LockKeyhole, LogOut } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import { getPostLoginPath } from '@/constants/roles.js';
import ChangePasswordForm from '@/features/account/components/ChangePasswordForm.jsx';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';

/** Shown on first sign-in for accounts created with a temporary password. */
export default function ChangePasswordPage() {
  useDocumentTitle('Set a new password');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  if (!user.mustChangePassword) return <Navigate to={getPostLoginPath(user)} replace />;

  const handleSignOut = async () => {
    setSigningOut(true);
    await logout().catch(() => {});
    navigate('/login', { replace: true });
  };

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600">
        <LockKeyhole className="size-6" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">Set a new password</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-slate-500">
        Hi {user.fullName}, your account was set up with a temporary password. Choose your own password to continue.
      </p>

      <div className="mt-8">
        <ChangePasswordForm currentPasswordLabel="Temporary password" submitLabel="Save and continue" />
      </div>

      <Button variant="ghost" leftIcon={LogOut} onClick={handleSignOut} loading={signingOut} className="mt-6 -ml-3">
        Sign out instead
      </Button>
    </div>
  );
}
