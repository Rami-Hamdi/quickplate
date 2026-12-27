import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { api, fmtTime } from "../api";
import type { OrderT } from "../api";
import { useAuth } from "../auth";

const STEPS = [
  { key: "RECEIVED", label: "Received" },
  { key: "PREPARING", label: "Preparing" },
  { key: "READY", label: "Ready" },
  { key: "PICKED_UP", label: "Picked up" },
];

export function OrdersList() {
  const { user } = useAuth();
  const [orders, setOrders] = useState<OrderT[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user) api<OrderT[]>("/orders/my").then(setOrders).catch((e) => setError(e.message));
  }, [user]);

  if (!user) return <Navigate to="/login" state={{ from: "/orders" }} replace />;

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">My orders</h1>
      {error && <p className="text-red-600">{error}</p>}
      {orders.length === 0 && !error && <p className="text-gray-500">No orders yet.</p>}
      {orders.map((o) => (
        <Link key={o.id} to={`/orders/${o.id}`} className="block rounded-xl bg-white p-3 shadow-sm">
          <div className="flex justify-between">
            <b>Order #{o.id}</b>
            <span className="text-sm text-green-700">{o.status}</span>
          </div>
          <div className="text-sm text-gray-500">
            Pickup {fmtTime(o.timeSlot.startTime)} | {Number(o.totalPrice)} TL |{" "}
            {o.items.map((i) => `${i.quantity}x ${i.menuItem.name}`).join(", ")}
          </div>
        </Link>
      ))}
    </div>
  );
}

export function OrderDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [order, setOrder] = useState<OrderT | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function load() {
    const list = await api<OrderT[]>("/orders/my");
    const o = list.find((x) => x.id === Number(id)) ?? null;
    setOrder(o);
    if (o && !["CANCELLED", "PLACED"].includes(o.status)) {
      try {
        setQr((await api<{ token: string }>(`/orders/${id}/qr`)).token);
      } catch {
        setQr(null);
      }
    } else {
      setQr(null);
    }
  }

  useEffect(() => {
    if (!user) return;
    load().catch((e) => setError(e.message));
    const t = setInterval(() => load().catch(() => {}), 4000); // refresh the status every 4 seconds
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user]);

  async function cancel() {
    try {
      await api(`/orders/${id}/cancel`, { method: "POST" });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!user) return <Navigate to="/login" state={{ from: `/orders/${id}` }} replace />;
  if (error && !order) return <p className="text-red-600">{error}</p>;
  if (!order) return <p className="text-gray-500">Loading...</p>;

  const current = STEPS.findIndex((s) => s.key === order.status);
  const dead = order.status === "CANCELLED" || order.status === "EXPIRED";
  const canCancel = ["PLACED", "PAID", "RECEIVED"].includes(order.status);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Order #{order.id}</h1>
      <p className="text-sm text-gray-500">
        Pickup {fmtTime(order.timeSlot.startTime)} - {fmtTime(order.timeSlot.endTime)} | {Number(order.totalPrice)} TL
      </p>

      {dead ? (
        <div className="rounded-lg bg-red-50 p-3 font-semibold text-red-700">This order is {order.status.toLowerCase()}.</div>
      ) : (
        <div className="flex items-start justify-between">
          {STEPS.map((s, i) => (
            <div key={s.key} className="flex-1 text-center">
              <div
                className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full font-bold text-white ${
                  i < current ? "bg-green-600" : i === current ? "bg-amber-500" : "bg-gray-300"
                }`}
              >
                {i < current ? "v" : i + 1}
              </div>
              <div className={`mt-1 text-xs ${i === current ? "font-bold" : "text-gray-500"}`}>{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {order.status === "READY" && (
        <div className="rounded-lg bg-green-100 p-3 text-center font-semibold text-green-800">
          Your meal is ready. Show the code at the counter.
        </div>
      )}

      {qr && !dead && (
        <div className={`mx-auto w-fit rounded-xl bg-white p-4 shadow-sm ${order.status === "PICKED_UP" ? "opacity-40" : ""}`}>
          <QRCodeSVG value={qr} size={200} />
          <p className="mt-2 text-center text-sm font-semibold">
            {order.status === "PICKED_UP" ? "Code already used" : "Show this code at the counter"}
          </p>
          <p className="mt-1 max-w-[200px] select-all break-all text-center font-mono text-[10px] text-gray-400">{qr}</p>
        </div>
      )}

      <div className="rounded-lg bg-white p-3 shadow-sm">
        {order.items.map((i, k) => (
          <div key={k}>{i.quantity}x {i.menuItem.name}</div>
        ))}
      </div>

      {order.status === "PICKED_UP" && <RatingBox items={order.items} />}

      {error && <p className="text-red-600">{error}</p>}
      {canCancel && (
        <button onClick={cancel} className="w-full rounded-lg border border-red-400 py-2 text-red-600">
          Cancel order
        </button>
      )}
    </div>
  );
}

function RatingBox({ items }: { items: OrderT["items"] }) {
  const [mine, setMine] = useState<Record<number, number>>({});
  const [msg, setMsg] = useState("");

  useEffect(() => {
    api<{ menuItemId: number; rating: number }[]>("/reviews/my")
      .then((list) => setMine(Object.fromEntries(list.map((r) => [r.menuItemId, r.rating]))))
      .catch(() => {});
  }, []);

  async function rate(menuItemId: number, rating: number) {
    try {
      await api("/reviews", { method: "POST", body: { menuItemId, rating } });
      setMine((m) => ({ ...m, [menuItemId]: rating }));
      setMsg("Thanks for your rating!");
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="rounded-lg bg-white p-3 shadow-sm">
      <h2 className="mb-2 font-semibold">How was your meal?</h2>
      {items.map((i) => (
        <div key={i.menuItemId} className="mb-2 flex items-center justify-between">
          <span>{i.menuItem.name}</span>
          <span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                onClick={() => rate(i.menuItemId, n)}
                className={`px-0.5 text-2xl ${n <= (mine[i.menuItemId] ?? 0) ? "text-amber-500" : "text-gray-300"}`}
              >
                ★
              </button>
            ))}
          </span>
        </div>
      ))}
      {msg && <p className="text-sm text-green-700">{msg}</p>}
    </div>
  );
}
