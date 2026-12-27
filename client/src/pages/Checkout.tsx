import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, fmtTime } from "../api";
import type { Slot } from "../api";
import { useAuth } from "../auth";
import { useCart } from "../cart";

export default function Checkout() {
  const cart = useCart();
  const { user } = useAuth();
  const nav = useNavigate();

  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotId, setSlotId] = useState<number | null>(null);
  const [method, setMethod] = useState<"WALLET" | "CARD">("WALLET");
  const [card, setCard] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const fpId = cart.foodPointId;

  const loadSlots = () => {
    if (fpId) api<Slot[]>(`/food-points/${fpId}/slots`).then(setSlots).catch((e) => setError(e.message));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadSlots, [fpId]);

  if (!user) return <Navigate to="/login" state={{ from: "/checkout" }} replace />;
  if (cart.lines.length === 0)
    return (
      <p className="text-gray-600">
        Your cart is empty. <Link className="text-green-700 underline" to="/">Browse the menu</Link>
      </p>
    );

  async function pay() {
    setError("");
    const cardNumber = card.replace(/\s/g, "");
    if (!slotId) return setError("Please choose a pickup time");
    if (method === "CARD" && !/^\d{12,19}$/.test(cardNumber)) return setError("Enter a card number (12-19 digits)");

    setBusy(true);
    try {
      const order = await api<{ id: number }>("/orders", {
        method: "POST",
        body: {
          foodPointId: cart.foodPointId,
          timeSlotId: slotId,
          items: cart.lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity })),
        },
      });
      await api(`/orders/${order.id}/pay`, {
        method: "POST",
        body: method === "CARD" ? { method, cardNumber } : { method },
      });
      cart.clear();
      nav(`/orders/${order.id}`);
    } catch (e) {
      setError((e as Error).message);
      loadSlots();
    } finally {
      setBusy(false);
    }
  }

  const color = (s: Slot) =>
    s.load === "FULL"
      ? "border-red-500 bg-red-50 text-red-700"
      : s.load === "BUSY"
      ? "border-amber-500 bg-amber-50 text-amber-800"
      : "border-green-500 bg-green-50 text-green-800";

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold">Checkout</h1>

      <section className="space-y-2">
        <h2 className="font-semibold">Your order</h2>
        {cart.lines.map((l) => (
          <div key={l.menuItemId} className="flex items-center justify-between rounded-lg bg-white p-3 shadow-sm">
            <span>{l.name}</span>
            <span className="flex items-center gap-2">
              <button onClick={() => cart.setQty(l.menuItemId, l.quantity - 1)} className="h-9 w-9 rounded bg-gray-100">-</button>
              <b>{l.quantity}</b>
              <button onClick={() => cart.setQty(l.menuItemId, l.quantity + 1)} className="h-9 w-9 rounded bg-gray-100">+</button>
              <span className="w-16 text-right">{l.quantity * l.price} TL</span>
            </span>
          </div>
        ))}
      </section>

      <section>
        <h2 className="mb-1 font-semibold">Pickup time</h2>
        <p className="mb-2 text-sm text-gray-500">Pick a quieter slot to get your meal faster.</p>
        <div className="grid grid-cols-3 gap-2">
          {slots.map((s) => (
            <button
              key={s.id}
              disabled={s.load === "FULL"}
              onClick={() => setSlotId(s.id)}
              className={`rounded-lg border-2 p-2 text-center ${color(s)} ${slotId === s.id ? "ring-4 ring-green-300" : ""} disabled:opacity-60`}
            >
              <div className="font-bold">{fmtTime(s.startTime)}</div>
              <div className="text-xs">{s.load === "FULL" ? "Full" : `${s.bookedCount}/${s.capacity} booked`}</div>
            </button>
          ))}
        </div>
        {slots.length === 0 && <p className="text-sm text-gray-500">No pickup slots available today.</p>}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Payment (demo)</h2>
        <label className="flex items-center gap-2 rounded-lg bg-white p-3 shadow-sm">
          <input type="radio" checked={method === "WALLET"} onChange={() => setMethod("WALLET")} /> Campus wallet
        </label>
        <label className="flex items-center gap-2 rounded-lg bg-white p-3 shadow-sm">
          <input type="radio" checked={method === "CARD"} onChange={() => setMethod("CARD")} /> Credit / debit card
        </label>
        {method === "CARD" && (
          <div>
            <input
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2"
              placeholder="Card number (a number ending in 0002 is declined)"
              value={card}
              onChange={(e) => setCard(e.target.value)}
            />
          </div>
        )}
        <p className="text-xs text-gray-500">Demo payment: no real money is charged.</p>
      </section>

      {error && <p className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}

      <button
        onClick={pay}
        disabled={busy}
        className="w-full rounded-xl bg-green-600 py-3 text-lg font-semibold text-white disabled:bg-gray-400"
      >
        {busy ? "Processing..." : `Pay ${cart.total} TL`}
      </button>
    </div>
  );
}
