import { Navigate } from 'react-router-dom';
import PageLoader from '@/components/ui/PageLoader.jsx';
import { getPostLoginPath } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';

export default function RootRedirect() {
  const { status, user } = useAuth();
  if (status === 'loading') return <PageLoader fullScreen label="Loading…" />;
  return <Navigate to={status === 'authenticated' ? getPostLoginPath(user) : '/login'} replace />;
}
