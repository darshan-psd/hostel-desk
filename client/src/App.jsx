import { RouterProvider } from 'react-router-dom';
import ErrorBoundary from '@/components/ErrorBoundary.jsx';
import AuthProvider from '@/context/AuthProvider.jsx';
import ToastProvider from '@/context/ToastProvider.jsx';
import { router } from '@/routes/router.jsx';

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
