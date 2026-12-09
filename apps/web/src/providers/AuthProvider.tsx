import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { rawRequest, markWebActivity } from '../apiClient';
import {
  AccountSession,
  hasRetainedAccountWork,
  type AccountBoundRequest,
} from '../lib/accountScope';
import { parseAuthStatus, type AuthStatus } from '../lib/authStatus';
import { realtime } from '../realtime';

type AuthContext = {
  status: AuthStatus | null;
  error: string;
  epoch: number;
  verify: () => Promise<void>;
  login: (email: string, password: string, register?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  request: AccountBoundRequest;
};
const Context = createContext<AuthContext | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const session = useRef(new AccountSession()).current;
  const generation = useRef(0),
    selected = useRef<string | null>(null);
  const [status, setStatus] = useState<AuthStatus | null>(null),
    [error, setError] = useState(''),
    [epoch, setEpoch] = useState(0);
  const select = useCallback(
    (next: AuthStatus) => {
      const id = next.authenticated ? next.accountId! : null;
      if (selected.current !== id) {
        realtime.reset();
        selected.current = id;
      }
      setEpoch(session.select(id));
      setStatus(next);
      setError('');
    },
    [session],
  );
  const verify = useCallback(async () => {
    const check = ++generation.current;
    try {
      const next = parseAuthStatus(await rawRequest('/auth/status'));
      if (next.authenticated) await rawRequest('/auth/csrf');
      if (check !== generation.current) return;
      select(next);
    } catch (reason) {
      if (check === generation.current)
        setError(
          reason instanceof Error ? reason.message : 'Vérification de la session impossible.',
        );
    }
  }, [select]);
  const mismatch = useCallback(() => {
    generation.current++;
    select({ authenticated: false, signupEnabled: false });
    void verify();
  }, [select, verify]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: epoch replaces requests after same-account session renewal.
  const request = useMemo(
    () => session.scope(status?.accountId ?? null).bind(rawRequest, mismatch),
    [session, status?.accountId, epoch, mismatch],
  );
  const login = async (email: string, password: string, register = false) => {
    generation.current++;
    await rawRequest(`/auth/${register ? 'register' : 'login'}`, {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    });
    await verify();
  };
  const logout = async () => {
    await request('/auth/logout', { method: 'POST' });
    generation.current++;
    select({ authenticated: false, signupEnabled: status?.signupEnabled ?? false });
  };
  useEffect(() => {
    void verify();
    const visible = () => {
      if (document.visibilityState === 'visible') void verify();
    };
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((event) => {
      window.addEventListener(event, markWebActivity, { passive: true });
    });
    const warn = (event: BeforeUnloadEvent) => {
      if (hasRetainedAccountWork()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      generation.current++;
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
      events.forEach((event) => {
        window.removeEventListener(event, markWebActivity);
      });
      window.removeEventListener('beforeunload', warn);
    };
  }, [verify]);
  return (
    <Context.Provider value={{ status, error, epoch, verify, login, logout, request }}>
      {children}
    </Context.Provider>
  );
}
export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error('AuthProvider missing');
  return value;
}
