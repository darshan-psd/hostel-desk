import { Navigate, Outlet, useLocation } from 'react-router-dom';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { useAuth } from '@/hooks/useAuth.js';

/**
 * Client-side gate for signed-in areas. This is a UX convenience only —
 * every API endpoint enforces the same rules on the server.
 *
 * @param {{ roles?: string[], allowPasswordChange?: boolean }} props
 */
export default function ProtectedRoute({ roles, allowPasswordChange = false }) {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <PageLoader fullScreen label="Checking your session…" />;
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location }} />;
  if (user.mustChangePassword && !allowPasswordChange) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/403" replace />;

  return <Outlet />;
}
