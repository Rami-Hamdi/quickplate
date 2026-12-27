import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { api } from "./api";

type AuthUser = { name: string; role: string };
type AuthResponse = { token: string; role: string; name: string };
type AuthCtx = {
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, customerType: string) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthCtx>(null as unknown as AuthCtx);
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const raw = sessionStorage.getItem("user");
    return raw ? JSON.parse(raw) : null;
  });

  const save = (r: AuthResponse) => {
    const u = { name: r.name, role: r.role };
    sessionStorage.setItem("token", r.token);
    sessionStorage.setItem("user", JSON.stringify(u));
    setUser(u);
  };

  const login: AuthCtx["login"] = async (email, password) =>
    save(await api<AuthResponse>("/auth/login", { method: "POST", body: { email, password } }));

  const register: AuthCtx["register"] = async (name, email, password, customerType) =>
    save(await api<AuthResponse>("/auth/register", { method: "POST", body: { name, email, password, customerType } }));

  const logout = () => {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, login, register, logout }}>{children}</AuthContext.Provider>;
}
