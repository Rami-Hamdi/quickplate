import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { api } from "../api";
import type { FoodPoint } from "../api";
import { useAuth } from "../auth";

type AdminMeal = {
  id: number;
  name: string;
  price: string;
  calories: number;
  stockQty: number;
  foodPoint: { name: string };
  allergens: { id: number; name: string }[];
};
type AdminUser = { id: number; name: string; email: string; role: string; foodPoint: { name: string } | null };

const ALLERGENS = ["Gluten", "Milk", "Sesame", "Nuts", "Egg"];
const input = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2";

export default function Admin() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"menu" | "accounts">("menu");
  const [foodPoints, setFoodPoints] = useState<FoodPoint[]>([]);
  const [meals, setMeals] = useState<AdminMeal[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const [meal, setMeal] = useState({ foodPointId: "", name: "", price: "", calories: "", stock: "", allergens: [] as string[] });
  const [acc, setAcc] = useState({ name: "", email: "", password: "", role: "STAFF", foodPointId: "" });

  const isAdmin = user?.role === "ADMIN";

  const load = useCallback(async () => {
    try {
      setFoodPoints(await api<FoodPoint[]>("/food-points"));
      setMeals(await api<AdminMeal[]>("/admin/menu"));
      setUsers(await api<AdminUser[]>("/admin/users"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  if (!user) return <Navigate to="/login" state={{ from: "/admin" }} replace />;
  if (!isAdmin) return <p className="text-red-600">This page is for administrators only.</p>;

  const firstFp = String(foodPoints[0]?.id ?? "");

  async function run(action: () => Promise<unknown>, done: string) {
    setError("");
    setMsg("");
    try {
      await action();
      setMsg(done);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function addMeal(e: FormEvent) {
    e.preventDefault();
    run(
      () =>
        api("/admin/menu", {
          method: "POST",
          body: {
            foodPointId: Number(meal.foodPointId || firstFp),
            name: meal.name,
            price: Number(meal.price),
            calories: Number(meal.calories),
            stockQty: Number(meal.stock),
            allergens: meal.allergens,
          },
        }).then(() => setMeal({ ...meal, name: "", price: "", calories: "", stock: "", allergens: [] })),
      `"${meal.name}" was added to today's menu`
    );
  }

  function addAccount(e: FormEvent) {
    e.preventDefault();
    run(
      () =>
        api("/admin/users", {
          method: "POST",
          body: {
            name: acc.name,
            email: acc.email,
            password: acc.password,
            role: acc.role,
            ...(acc.role === "STAFF" ? { foodPointId: Number(acc.foodPointId || firstFp) } : {}),
          },
        }).then(() => setAcc({ ...acc, name: "", email: "", password: "" })),
      "Account created"
    );
  }

  function editPrice(m: AdminMeal) {
    const p = window.prompt("New price (TL)", String(Number(m.price)));
    if (p && Number(p) > 0)
      run(() => api(`/admin/menu/${m.id}`, { method: "PATCH", body: { price: Number(p) } }), "Price updated");
  }

  const setStock = (m: AdminMeal, delta: number) =>
    run(() => api(`/admin/menu/${m.id}`, { method: "PATCH", body: { stockQty: Math.max(0, m.stockQty + delta) } }), "Stock updated");

  const removeMeal = (m: AdminMeal) =>
    window.confirm(`Remove "${m.name}" from today's menu?`) &&
    run(() => api(`/admin/menu/${m.id}`, { method: "DELETE" }), "Meal removed");

  const removeUser = (u: AdminUser) =>
    window.confirm(`Delete the account of ${u.name}?`) &&
    run(() => api(`/admin/users/${u.id}`, { method: "DELETE" }), "Account deleted");

  const tabBtn = (t: "menu" | "accounts", label: string) => (
    <button
      onClick={() => setTab(t)}
      className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tab === t ? "bg-green-600 text-white" : "bg-white text-gray-700"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Administration</h1>
      <div className="flex gap-2">
        {tabBtn("menu", "Daily menus")}
        {tabBtn("accounts", "Accounts")}
      </div>
      {msg && <p className="rounded-lg bg-green-50 p-3 text-green-800">{msg}</p>}
      {error && <p className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}

      {tab === "menu" && (
        <>
          <form onSubmit={addMeal} className="grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-2">
            <h2 className="font-semibold sm:col-span-2">Add a meal to today's menu</h2>
            <select className={input} value={meal.foodPointId || firstFp} onChange={(e) => setMeal({ ...meal, foodPointId: e.target.value })}>
              {foodPoints.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
            <input className={input} placeholder="Meal name" value={meal.name} onChange={(e) => setMeal({ ...meal, name: e.target.value })} />
            <input className={input} type="number" step="0.5" placeholder="Price (TL)" value={meal.price} onChange={(e) => setMeal({ ...meal, price: e.target.value })} />
            <input className={input} type="number" placeholder="Calories (kcal)" value={meal.calories} onChange={(e) => setMeal({ ...meal, calories: e.target.value })} />
            <input className={input} type="number" placeholder="Portions in stock" value={meal.stock} onChange={(e) => setMeal({ ...meal, stock: e.target.value })} />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">Allergens:</span>
              {ALLERGENS.map((a) => (
                <label key={a} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={meal.allergens.includes(a)}
                    onChange={(e) =>
                      setMeal({ ...meal, allergens: e.target.checked ? [...meal.allergens, a] : meal.allergens.filter((x) => x !== a) })
                    }
                  />
                  {a}
                </label>
              ))}
            </div>
            <button className="rounded-lg bg-green-600 py-2 font-semibold text-white sm:col-span-2">Add meal</button>
          </form>

          <div className="overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-semibold">Today's menus</h2>
            <table className="w-full text-left text-sm">
              <thead className="text-gray-500">
                <tr>
                  <th className="py-1">Food point</th>
                  <th>Meal</th>
                  <th>Price</th>
                  <th>kcal</th>
                  <th>Allergens</th>
                  <th>Stock</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {meals.map((m) => (
                  <tr key={m.id} className="border-t border-gray-100">
                    <td className="py-2">{m.foodPoint.name}</td>
                    <td className="font-semibold">{m.name}</td>
                    <td>{Number(m.price)} TL</td>
                    <td>{m.calories}</td>
                    <td>{m.allergens.map((a) => a.name).join(", ") || "-"}</td>
                    <td>
                      <span className="mr-1 inline-block w-8">{m.stockQty}</span>
                      {[-5, -1, 1, 5].map((d) => (
                        <button key={d} onClick={() => setStock(m, d)} className="mr-0.5 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold">
                          {d > 0 ? `+${d}` : d}
                        </button>
                      ))}
                    </td>
                    <td className="whitespace-nowrap">
                      <button onClick={() => editPrice(m)} className="mr-2 text-green-700">Edit price</button>
                      <button onClick={() => removeMeal(m)} className="text-red-600">Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "accounts" && (
        <>
          <form onSubmit={addAccount} className="grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-2">
            <h2 className="font-semibold sm:col-span-2">Create an account</h2>
            <input className={input} placeholder="Full name" value={acc.name} onChange={(e) => setAcc({ ...acc, name: e.target.value })} />
            <input className={input} type="email" placeholder="Email" value={acc.email} onChange={(e) => setAcc({ ...acc, email: e.target.value })} />
            <input className={input} type="password" placeholder="Password (min 6 characters)" value={acc.password} onChange={(e) => setAcc({ ...acc, password: e.target.value })} />
            <select className={input} value={acc.role} onChange={(e) => setAcc({ ...acc, role: e.target.value })}>
              <option value="STAFF">Cafeteria staff</option>
              <option value="MANAGER">Food service manager</option>
              <option value="CUSTOMER">Customer</option>
            </select>
            {acc.role === "STAFF" && (
              <select className={input} value={acc.foodPointId || firstFp} onChange={(e) => setAcc({ ...acc, foodPointId: e.target.value })}>
                {foodPoints.map((f) => (
                  <option key={f.id} value={f.id}>Works at {f.name}</option>
                ))}
              </select>
            )}
            <button className="rounded-lg bg-green-600 py-2 font-semibold text-white sm:col-span-2">Create account</button>
          </form>

          <div className="overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
            <h2 className="mb-2 font-semibold">Accounts</h2>
            <table className="w-full text-left text-sm">
              <thead className="text-gray-500">
                <tr>
                  <th className="py-1">Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Food point</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-t border-gray-100">
                    <td className="py-2 font-semibold">{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.role}</td>
                    <td>{u.foodPoint?.name ?? "-"}</td>
                    <td>
                      {u.role !== "ADMIN" && (
                        <button onClick={() => removeUser(u)} className="text-red-600">Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
