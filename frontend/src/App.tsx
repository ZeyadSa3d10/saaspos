import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '@/auth/AuthContext';
import { LangProvider } from '@/i18n';
import { ThemeProvider } from '@/styles/theme';
import { ToastProvider } from '@/ui';
import { AppRoutes } from './app/routes';

export function App() {
  return (
    <ThemeProvider>
      <LangProvider>
        <ToastProvider>
          <BrowserRouter>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </BrowserRouter>
        </ToastProvider>
      </LangProvider>
    </ThemeProvider>
  );
}
