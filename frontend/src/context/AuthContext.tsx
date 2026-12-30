import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { apiFetch } from "../lib/api";
import type { SessionPayload } from "../types/api";

export interface AuthContextValue {
  session: SessionPayload | null;
  isLoading: boolean;
  loginWithPassword: (email: string, password: string) => Promise<void>;
  loginWithDemo: (userKey: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue>({
  session: null,
  isLoading: true,
  loginWithPassword: async () => {},
  loginWithDemo: async () => {},
  logout: async () => {},
  refreshSession: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const me = await apiFetch<SessionPayload>("/api/auth/me");
      setSession(me);
    } catch {
      setSession(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const loginWithPassword = async (email: string, password: string) => {
    const res = await apiFetch<SessionPayload>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setSession(res);
  };

  const loginWithDemo = async (userKey: string) => {
    const res = await apiFetch<SessionPayload>("/api/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({ user_key: userKey }),
    });
    setSession(res);
  };

  const logout = async () => {
    await apiFetch("/api/auth/logout", {
      method: "POST",
      body: JSON.stringify({}),
    });
    setSession(null);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        isLoading,
        loginWithPassword,
        loginWithDemo,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
