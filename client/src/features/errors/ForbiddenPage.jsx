import { ShieldAlert } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import { getPostLoginPath, ROLE_META } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import StatusPage from './StatusPage.jsx';

export default function ForbiddenPage() {
  useDocumentTitle('Access denied');
  const { status, user } = useAuth();
  const signedIn = status === 'authenticated';

  return (
    <StatusPage
      code="Error 403"
      icon={ShieldAlert}
      title="You don't have access to this page"
      message={
        signedIn
          ? `You're signed in to the ${ROLE_META[user.role]?.portal ?? 'portal'}, which doesn't include this page.`
          : 'Please sign in with an account that has access.'
      }
      actions={<Button to={signedIn ? getPostLoginPath(user) : '/login'}>{signedIn ? 'Go to my dashboard' : 'Sign in'}</Button>}
    />
  );
}
