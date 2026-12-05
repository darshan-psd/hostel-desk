import { Navigate, Outlet, useLocation } from 'react-router-dom';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { getPostLoginPath } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';

/** For sign-in pages: signed-in users are sent on to their portal (or where they were heading). */
export default function GuestRoute() {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <PageLoader fullScreen label="Loading…" />;
  if (status === 'authenticated') return <Navigate to={getPostLoginPath(user, location.state?.from)} replace />;
  return <Outlet />;
}
