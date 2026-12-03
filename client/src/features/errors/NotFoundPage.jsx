import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import { getPostLoginPath } from '@/constants/roles.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import StatusPage from './StatusPage.jsx';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  const { status, user } = useAuth();
  const navigate = useNavigate();
  const signedIn = status === 'authenticated';

  return (
    <StatusPage
      code="Error 404"
      icon={Compass}
      title="Page not found"
      message="The page you're looking for doesn't exist or may have moved."
      actions={
        <>
          <Button variant="secondary" leftIcon={ArrowLeft} onClick={() => navigate(-1)}>
            Go back
          </Button>
          <Button to={signedIn ? getPostLoginPath(user) : '/login'}>{signedIn ? 'Go to dashboard' : 'Sign in'}</Button>
        </>
      }
    />
  );
}
