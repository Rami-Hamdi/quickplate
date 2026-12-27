import { useState } from "react";
import type { FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

const HOME: Record<string, string> = { STAFF: "/staff", MANAGER: "/manager", ADMIN: "/admin" };

export default function Login() {
  const { login, register } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from ?? "/";

  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [customerType, setCustomerType] = useState("STUDENT");
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      if (isRegister) await register(name, email, password, customerType);
      else await login(email, password);
      const role: string = JSON.parse(sessionStorage.getItem("user") ?? "{}").role;
      nav(HOME[role] ?? from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const input = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2";

  return (
    <form onSubmit={submit} className="mx-auto mt-6 max-w-sm space-y-3 rounded-xl bg-white p-5 shadow-sm">
      <h1 className="text-xl font-bold">{isRegister ? "Create account" : "Log in"}</h1>
      {isRegister && (
        <>
          <input className={input} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
          <select className={input} value={customerType} onChange={(e) => setCustomerType(e.target.value)}>
            <option value="STUDENT">Student</option>
            <option value="FACULTY">Faculty</option>
            <option value="ADMIN_STAFF">Administrative staff</option>
          </select>
        </>
      )}
      <input className={input} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className={input} type="password" placeholder="Password (min 6 characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button className="w-full rounded-lg bg-green-600 py-2 font-semibold text-white">
        {isRegister ? "Register" : "Log in"}
      </button>
      <button type="button" onClick={() => setIsRegister(!isRegister)} className="w-full text-sm text-green-700">
        {isRegister ? "I already have an account" : "Create a new account"}
      </button>
    </form>
  );
}
