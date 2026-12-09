import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import {
  authenticate,
  readInstanceUrl,
  readSession,
  clearSession,
  instanceFetch,
  getSessionScope,
  getApiBaseUrl,
  changeInstance,
  revokeSession,
  setSessionForeground,
  markUserActivity,
  onSessionInvalidated,
} from '../auth/session';
import { restoreSession } from '../auth/restoreSession';
import { useShopConfiguration } from '../data/useShopConfiguration';
import { onSessionExpired } from '../data/apiRepository';

type AuthState = {
  ready: boolean;
  authenticated: boolean;
  instance: string | null;
  signup: boolean;
  error: string;
  scope: string;
  shopName?: string;
  verify: () => Promise<void>;
  login: (email: string, password: string, register: boolean) => Promise<void>;
  configure: (url: string) => Promise<void>;
  logout: () => Promise<void>;
};
const Context = createContext<AuthState | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false),
    [authenticated, setAuthenticated] = useState(false),
    [instance, setInstance] = useState<string | null>(null),
    [signup, setSignup] = useState(false),
    [error, setError] = useState(''),
    [scope, setScope] = useState(getSessionScope());
  const generation = useRef(0),
    configuration = useShopConfiguration();
  const loadShop = useRef(configuration.load);
  loadShop.current = configuration.load;
  const clearShop = useRef(configuration.clear);
  clearShop.current = configuration.clear;
  const verify = useCallback(async () => {
    const revision = ++generation.current;
    try {
      const url = await readInstanceUrl();
      if (revision !== generation.current) return;
      setInstance(url);
      if (!url) {
        setAuthenticated(false);
        setReady(true);
        setError('');
        return;
      }
      const status = await instanceFetch('/auth/status').then(async (response) => {
        if (!response.ok)
          throw new Error('Le service de connexion est momentanément indisponible.');
        return response.json();
      });
      if (typeof status.signupEnabled !== 'boolean')
        throw new Error('Configuration de connexion invalide.');
      const valid = await restoreSession({
        readToken: readSession,
        verify: () => instanceFetch('/auth/profile', {}, true),
        clear: clearSession,
      });
      if (revision !== generation.current) return;
      setSignup(status.signupEnabled);
      setAuthenticated(valid);
      setScope(getSessionScope());
      setError('');
      setReady(true);
      if (valid) void loadShop.current();
    } catch (reason) {
      if (revision === generation.current) {
        setError(reason instanceof Error ? reason.message : 'Connexion indisponible.');
        setReady(true);
      }
    }
  }, []);
  useEffect(() => {
    void verify();
    setSessionForeground(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) => {
      setSessionForeground(state === 'active');
      if (state === 'active') void verify();
    });
    const stop = onSessionInvalidated(() => {
      setScope(getSessionScope());
      clearShop.current();
    });
    const expired = onSessionExpired(() => {
      setAuthenticated(false);
      void verify();
    });
    return () => {
      generation.current++;
      subscription.remove();
      stop();
      expired();
    };
  }, [verify]);
  const login = async (email: string, password: string, register: boolean) => {
    await authenticate(register ? 'register' : 'login', email, password);
    markUserActivity();
    await verify();
  };
  const configure = async (url: string) => {
    generation.current++;
    await changeInstance(url);
    setAuthenticated(false);
    setScope(getSessionScope());
    setInstance(getApiBaseUrl() ?? null);
    await verify();
  };
  const logout = async () => {
    if (!(await revokeSession()))
      throw new Error('La déconnexion n’a pas été confirmée. Vérifiez le réseau et réessayez.');
    await clearSession();
    setAuthenticated(false);
    setScope(getSessionScope());
    await verify();
  };
  return (
    <Context.Provider
      value={{
        ready,
        authenticated,
        instance,
        signup,
        error,
        scope,
        shopName: configuration.configuration?.name,
        verify,
        login,
        configure,
        logout,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error('AuthProvider missing');
  return value;
}
