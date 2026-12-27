import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import type { FoodPoint, MenuItem } from "../api";
import { useCart } from "../cart";

const CROWD = {
  LOW: { label: "Low", box: "border-green-500 bg-green-50 text-green-800", dot: "bg-green-500" },
  MEDIUM: { label: "Medium", box: "border-amber-500 bg-amber-50 text-amber-800", dot: "bg-amber-500" },
  HIGH: { label: "High", box: "border-red-500 bg-red-50 text-red-700", dot: "bg-red-500" },
};

export default function Menu() {
  const cart = useCart();
  const [foodPoints, setFoodPoints] = useState<FoodPoint[]>([]);
  const [fpId, setFpId] = useState<number | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [error, setError] = useState("");

  const fp = foodPoints.find((f) => f.id === fpId) ?? null;

  // food points with their live crowd level (refreshed every 5 seconds)
  useEffect(() => {
    const load = () =>
      api<FoodPoint[]>("/food-points")
        .then((list) => {
          setFoodPoints(list);
          setFpId((cur) => {
            if (cur !== null) return cur;
            const inCart = list.find((f) => f.id === cart.foodPointId);
            return inCart ? inCart.id : (list[0]?.id ?? null);
          });
        })
        .catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the menu of the chosen food point, with live stock (refreshed every 5 seconds)
  useEffect(() => {
    if (fpId === null) return;
    const load = () =>
      api<MenuItem[]>(`/food-points/${fpId}/menu`)
        .then((list) => {
          setItems(list);
          setError("");
        })
        .catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [fpId]);

  function add(i: MenuItem) {
    if (!fp) return;
    if (cart.count > 0 && cart.foodPointId !== fp.id && !window.confirm("Your cart has meals from another food point. Start a new cart here?"))
      return;
    cart.add({ menuItemId: i.id, name: i.name, price: Number(i.price), max: i.stockQty }, fp.id);
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        {foodPoints.map((f) => (
          <button
            key={f.id}
            onClick={() => setFpId(f.id)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${
              f.id === fpId ? "border-green-600 bg-green-600 text-white" : "border-gray-300 bg-white text-gray-700"
            }`}
          >
            {f.name}
          </button>
        ))}
      </div>

      {fp && (
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">{fp.name}</h1>
            <p className="text-sm text-gray-500">{fp.location} | today's menu</p>
          </div>
          <div className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold ${CROWD[fp.crowdLevel].box}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${CROWD[fp.crowdLevel].dot}`} />
            <span>
              Crowd: {CROWD[fp.crowdLevel].label}
              <span className="block text-[10px] font-normal">next 30 min</span>
            </span>
          </div>
        </div>
      )}

      {error && <p className="text-red-600">{error}</p>}
      {fp && items.length === 0 && !error && <p className="text-gray-500">No menu for today yet.</p>}

      <div className="space-y-3">
        {items.map((i) => (
          <div key={i.id} className="flex gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-green-100 text-xs text-gray-500">
              photo
            </div>
            <div className="flex flex-1 flex-col justify-between gap-1">
              <div>
                <div className="font-semibold">
                  {i.name}
                  {i.avgRating !== null && (
                    <span className="ml-2 text-sm font-normal text-amber-600">★ {i.avgRating} ({i.reviewCount})</span>
                  )}
                </div>
                <div className="text-sm text-gray-500">{i.calories} kcal | {Number(i.price)} TL</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {i.allergens.map((a) => (
                    <span key={a.id} className="rounded-full border border-amber-400 bg-amber-50 px-2 text-xs text-amber-800">
                      {a.name}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className={`text-sm font-semibold ${!i.available ? "text-red-600" : i.stockQty <= 5 ? "text-amber-600" : "text-green-600"}`}>
                  {!i.available ? "Sold out" : i.stockQty <= 5 ? `Only ${i.stockQty} left` : `In stock: ${i.stockQty} left`}
                </span>
                <button
                  disabled={!i.available}
                  onClick={() => add(i)}
                  className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white disabled:bg-gray-300"
                >
                  + Add
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {cart.count > 0 && (
        <Link
          to="/checkout"
          className="fixed bottom-20 left-1/2 w-[90%] max-w-xl -translate-x-1/2 rounded-xl bg-green-600 py-3 text-center font-semibold text-white shadow-lg sm:bottom-4"
        >
          Choose pickup time - {cart.count} item(s) - {cart.total} TL
        </Link>
      )}
    </div>
  );
}
