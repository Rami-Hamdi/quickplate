// the address of the server: the same computer that serves the website (works on a phone in the same Wi-Fi too)
export const BASE = `http://${window.location.hostname}:4000/api`;

export async function api<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const token = sessionStorage.getItem("token");
  const res = await fetch(BASE + path, {
    method: options.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error ?? (data.fieldErrors ? "Please check the form fields" : "Request failed"));
  }
  return data;
}

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export type FoodPoint = {
  id: number;
  name: string;
  location: string;
  crowdLevel: "LOW" | "MEDIUM" | "HIGH";
  crowdPct: number;
};
export type Allergen = { id: number; name: string };
export type MenuItem = {
  id: number;
  name: string;
  price: string;
  calories: number;
  stockQty: number;
  available: boolean;
  avgRating: number | null;
  reviewCount: number;
  allergens: Allergen[];
};
export type Slot = {
  id: number;
  startTime: string;
  endTime: string;
  capacity: number;
  bookedCount: number;
  remaining: number;
  load: "QUIET" | "BUSY" | "FULL";
};
export type OrderT = {
  id: number;
  status: string;
  totalPrice: string;
  createdAt: string;
  items: { quantity: number; menuItemId: number; menuItem: { name: string } }[];
  timeSlot: { startTime: string; endTime: string };
};
