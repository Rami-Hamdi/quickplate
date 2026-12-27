import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { api, fmtTime } from "../api";
import type { FoodPoint } from "../api";
import { useAuth } from "../auth";

type Stats = {
  kpis: {
    ordersToday: number;
    revenueToday: number;
    portionsToday: number;
    uncollectedToday: number;
    wastePct: number;
    avgRating: number | null;
    peak: { startTime: string; booked: number } | null;
  };
  demand: { startTime: string; booked: number; capacity: number }[];
  wasteByDay: { label: string; wastePct: number }[];
  meals: {
    name: string;
    portionsToday: number;
    uncollectedToday: number;
    suggestedPrep: number;
    avgRating: number | null;
    reviewCount: number;
  }[];
};

function Card({ label, value, sub, color = "text-gray-900" }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <div className="text-sm text-gray-500">{label}</div>
      <div className={`text-2xl font-bold ${color}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </div>
  );
}

export default function Manager() {
  const { user } = useAuth();
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [foodPoints, setFoodPoints] = useState<FoodPoint[]>([]);
  const [fpFilter, setFpFilter] = useState("");
  const isManager = user?.role === "MANAGER";

  useEffect(() => {
    if (!isManager) return;
    api<FoodPoint[]>("/food-points").then(setFoodPoints).catch(() => {});
  }, [isManager]);

  useEffect(() => {
    if (!isManager) return;
    const load = () =>
      api<Stats>(`/manager/stats${fpFilter ? `?foodPointId=${fpFilter}` : ""}`)
        .then((d) => {
          setS(d);
          setError("");
        })
        .catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [isManager, fpFilter]);

  if (!user) return <Navigate to="/login" state={{ from: "/manager" }} replace />;
  if (!isManager) return <p className="text-red-600">This page is for managers only.</p>;
  if (error && !s) return <p className="text-red-600">{error}</p>;
  if (!s) return <p className="text-gray-500">Loading...</p>;

  const maxBooked = Math.max(1, ...s.demand.map((d) => d.booked));

  // waste line chart
  const W = 560, H = 170, P = 28;
  const maxW = Math.max(5, ...s.wasteByDay.map((d) => d.wastePct));
  const pts = s.wasteByDay.map((d, i) => ({
    x: P + i * ((W - 2 * P) / Math.max(1, s.wasteByDay.length - 1)),
    y: H - P - (d.wastePct / maxW) * (H - 2 * P),
    ...d,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Manager analytics</h1>
        <select
          value={fpFilter}
          onChange={(e) => setFpFilter(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold"
        >
          <option value="">All food points</option>
          {foodPoints.map((f) => (
            <option key={f.id} value={f.id}>{f.name}</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Orders today" value={String(s.kpis.ordersToday)} sub={`${s.kpis.portionsToday} portions | ${s.kpis.revenueToday} TL`} />
        <Card
          label="Estimated food waste"
          value={`${s.kpis.wastePct}%`}
          sub={`${s.kpis.uncollectedToday} portions not collected`}
          color={s.kpis.wastePct > 8 ? "text-red-600" : "text-green-700"}
        />
        <Card
          label="Peak pickup slot"
          value={s.kpis.peak ? fmtTime(s.kpis.peak.startTime) : "-"}
          sub={s.kpis.peak ? `${s.kpis.peak.booked} orders booked` : ""}
          color="text-amber-600"
        />
        <Card label="Average meal rating" value={s.kpis.avgRating !== null ? `★ ${s.kpis.avgRating}` : "-"} sub="from customer reviews" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-3 font-semibold">Orders per pickup slot (demand)</h2>
          <div className="flex h-44 items-end gap-1">
            {s.demand.map((d) => (
              <div key={d.startTime} className="flex h-full flex-1 flex-col items-center justify-end">
                <span className="text-[10px]">{d.booked}</span>
                <div
                  className={`w-full rounded-t ${d.booked === maxBooked && d.booked > 0 ? "bg-amber-500" : "bg-green-600"}`}
                  style={{ height: `${(d.booked / maxBooked) * 78}%` }}
                />
                <span className="mt-1 text-[9px] text-gray-500">{fmtTime(d.startTime)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="mb-3 font-semibold">Food waste per day (%)</h2>
          <svg viewBox={`0 0 ${W} ${H + 14}`} className="w-full">
            <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="#E5E7EB" />
            <polyline fill="none" stroke="#2E9E5B" strokeWidth="3" points={pts.map((p) => `${p.x},${p.y}`).join(" ")} />
            {pts.map((p) => (
              <g key={p.label}>
                <circle cx={p.x} cy={p.y} r="5" fill="#2E9E5B" stroke="white" strokeWidth="2" />
                <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="12" fontWeight="bold">{p.wastePct}</text>
                <text x={p.x} y={H + 8} textAnchor="middle" fontSize="12" fill="#6B7280">{p.label}</text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 font-semibold">Meals: sales, ratings and suggested production</h2>
        <table className="w-full text-left text-sm">
          <thead className="text-gray-500">
            <tr>
              <th className="py-1">Meal</th>
              <th>Rating</th>
              <th>Sold today</th>
              <th>Not collected</th>
              <th>Suggested prep for tomorrow</th>
            </tr>
          </thead>
          <tbody>
            {s.meals.map((m) => (
              <tr key={m.name} className="border-t border-gray-100">
                <td className="py-2 font-semibold">{m.name}</td>
                <td>{m.avgRating !== null ? `★ ${m.avgRating} (${m.reviewCount})` : "-"}</td>
                <td>{m.portionsToday}</td>
                <td className={m.uncollectedToday > 0 ? "text-red-600" : ""}>{m.uncollectedToday}</td>
                <td>{m.suggestedPrep} portions</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-gray-500">
          Suggested prep = average daily portions over the last 7 days plus a 5% buffer.
        </p>
      </div>
    </div>
  );
}
