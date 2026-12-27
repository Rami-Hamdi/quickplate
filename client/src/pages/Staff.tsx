import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { api, fmtTime, BASE } from "../api";
import { useAuth } from "../auth";

type StaffOrder = {
  id: number;
  status: string;
  totalPrice: string;
  items: { quantity: number; menuItem: { name: string } }[];
  timeSlot: { startTime: string };
};
type StockItem = { id: number; name: string; stockQty: number };
type ScanResult = { ok: boolean; reason: string; orderId?: number; items?: string[] };

const COLUMNS: { status: string; title: string; head: string; action: string; next: string }[] = [
  { status: "RECEIVED", title: "Received", head: "bg-blue-100 text-blue-700", action: "Start preparing", next: "PREPARING" },
  { status: "PREPARING", title: "Preparing", head: "bg-amber-100 text-amber-800", action: "Mark ready", next: "READY" },
  { status: "READY", title: "Ready", head: "bg-green-100 text-green-800", action: "Not collected (waste)", next: "EXPIRED" },
];

export default function Staff() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<StaffOrder[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [scan, setScan] = useState<ScanResult | null>(null);

  const isStaff = user?.role === "STAFF";

  const loadOrders = useCallback(async () => {
    try {
      setOrders(await api<StaffOrder[]>("/staff/orders"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const loadStock = useCallback(async () => {
    try {
      setStock(await api<StockItem[]>("/staff/menu"));
    } catch {
      /* ignore, the orders request already shows errors */
    }
  }, []);

  useEffect(() => {
    if (!isStaff) return;
    loadOrders();
    loadStock();
    const t = setInterval(() => {
      loadOrders();
      loadStock();
    }, 3000); // live refresh every 3 seconds
    return () => clearInterval(t);
  }, [isStaff, loadOrders, loadStock]);

  if (!user) return <Navigate to="/login" state={{ from: "/staff" }} replace />;
  if (!isStaff) return <p className="text-red-600">This page is for cafeteria staff only.</p>;

  async function move(id: number, status: string) {
    try {
      await api(`/staff/orders/${id}/status`, { method: "PATCH", body: { status } });
      loadOrders();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function changeStock(id: number, delta: number) {
    try {
      await api(`/staff/menu/${id}/stock`, { method: "PATCH", body: { delta } });
      loadStock();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function validate(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    try {
      const res = await fetch(`${BASE}/staff/pickup/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionStorage.getItem("token")}` },
        body: JSON.stringify({ token: token.trim() }),
      });
      const data = await res.json();
      setScan(res.ok ? data : { ok: false, reason: data.reason ?? data.error ?? "Scan failed" });
      if (res.ok) {
        setToken("");
        loadOrders();
      }
    } catch {
      setScan({ ok: false, reason: "Could not reach the server" });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Staff dashboard</h1>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-800">
          {orders.length} active order(s)
        </span>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-4">
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => o.status === col.status);
          return (
            <div key={col.status} className="space-y-3">
              <div className={`flex items-center justify-between rounded-xl px-3 py-2 font-bold ${col.head}`}>
                {col.title}
                <span className="rounded-full bg-white px-2 text-sm">{list.length}</span>
              </div>
              {list.map((o) => (
                <div key={o.id} className="rounded-xl bg-white p-3 shadow-sm">
                  <div className="flex items-center justify-between">
                    <b>#{o.id}</b>
                    <span className="rounded-full bg-gray-100 px-2 text-xs">Slot {fmtTime(o.timeSlot.startTime)}</span>
                  </div>
                  <div className="my-2 text-sm">
                    {o.items.map((i, k) => (
                      <div key={k}>{i.quantity}x {i.menuItem.name}</div>
                    ))}
                  </div>
                  <button
                    onClick={() => move(o.id, col.next)}
                    className={`w-full rounded-lg py-1.5 font-semibold text-white ${col.next === "EXPIRED" ? "bg-red-500" : "bg-green-600"}`}
                  >
                    {col.action}
                  </button>
                  {col.status === "READY" && (
                    <div className="mt-1 text-xs text-gray-500">When the customer arrives, scan the QR code on the right.</div>
                  )}
                </div>
              ))}
              {list.length === 0 && <p className="text-sm text-gray-400">No orders</p>}
            </div>
          );
        })}

        <div className="space-y-4">
          <form onSubmit={validate} className="space-y-2 rounded-xl bg-white p-3 shadow-sm">
            <h2 className="font-bold">Pickup QR check</h2>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder="Scan or paste the code"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <button className="w-full rounded-lg bg-amber-500 py-1.5 font-semibold text-white">Validate</button>
            {scan && (
              <div className={`rounded-lg p-2 text-sm font-semibold ${scan.ok ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                {scan.reason}
                {scan.ok && scan.items && <div className="font-normal">{scan.items.join(", ")}</div>}
              </div>
            )}
          </form>

          <div className="rounded-xl bg-white p-3 shadow-sm">
            <h2 className="mb-2 font-bold">Stock</h2>
            {stock.map((s) => (
              <div key={s.id} className="mb-3">
                <div className="flex justify-between text-sm font-semibold">
                  <span>{s.name}</span>
                  <span className={s.stockQty <= 5 ? "text-red-600" : "text-gray-600"}>
                    {s.stockQty === 0 ? "Sold out" : `${s.stockQty} left`}
                  </span>
                </div>
                <div className="mt-1 flex gap-1">
                  {[-5, -1, 1, 5].map((d) => (
                    <button
                      key={d}
                      onClick={() => changeStock(s.id, d)}
                      className="flex-1 rounded bg-gray-100 py-0.5 text-xs font-semibold"
                    >
                      {d > 0 ? `+${d}` : d}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {stock.length === 0 && <p className="text-sm text-gray-400">No menu for today</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
