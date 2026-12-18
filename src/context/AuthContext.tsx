import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "../lib/api";
import type { AuthUser, Service } from "../types";
import { useToast } from "../components/ToastProvider";

interface AuthContextValue {
  user: AuthUser | null;
  services: Service[];
  loading: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<AuthUser | null>;
  refreshServices: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function clearLoginReminderFlag(userId?: number | null) {
  if (!userId) return;
  try {
    window.sessionStorage.removeItem(`atelier_login_reminder_shown_${userId}`);
  } catch {
    // sessionStorage indisponible : rien à nettoyer.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const userRef = useRef<AuthUser | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const refreshServices = useCallback(async () => {
    try {
      const data = await api.listServices();
      setServices(data);
    } catch {
      setServices([]);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const current = await api.getSession();
      setUser(current);
      if (current) {
        await refreshServices();
      } else {
        setServices([]);
      }
      return current;
    } catch {
      setUser(null);
      setServices([]);
      return null;
    }
  }, [refreshServices]);

  useEffect(() => {
    let mounted = true;
    api
      .getSession()
      .then(async (current) => {
        if (!mounted) return;
        setUser(current);
        if (current) {
          const data = await api.listServices().catch(() => []);
          if (mounted) setServices(data);
        }
      })
      .catch(() => {
        if (mounted) setUser(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      // Effet de bord hors de l'updater : l'updater doit rester pur.
      if (userRef.current) {
        toast.info("Votre session a expiré. Veuillez vous reconnecter.", "Session terminée");
      }
      clearLoginReminderFlag(userRef.current?.id);
      setUser(null);
      setServices([]);
    };
    window.addEventListener("atelierpro:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("atelierpro:unauthorized", handleUnauthorized);
  }, [toast]);

  const login = useCallback(
    async (username: string, password: string) => {
      const authenticated = await api.login(username, password);
      setUser(authenticated);
      await refreshServices();
      return authenticated;
    },
    [refreshServices],
  );

  const logout = useCallback(async () => {
    const current = userRef.current;
    try {
      await api.logout();
    } finally {
      clearLoginReminderFlag(current?.id);
      setUser(null);
      setServices([]);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      services,
      loading,
      login,
      logout,
      refreshSession,
      refreshServices,
    }),
    [user, services, loading, login, logout, refreshSession, refreshServices],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth doit être utilisé à l'intérieur de AuthProvider.");
  }
  return context;
}
