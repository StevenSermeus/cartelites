import { AppearanceProvider } from './providers/AppearanceProvider';
import { AuthProvider } from './providers/AuthProvider';
import { BrowserRouter } from 'react-router';
import { AppRoutes } from '@/navigation/AppRoutes';
export default function App() {
  return (
    <AppearanceProvider><AuthProvider><BrowserRouter>
      <AppRoutes />
    </BrowserRouter></AuthProvider></AppearanceProvider>
  );
}
