import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

export type CartLine = { menuItemId: number; name: string; price: number; quantity: number; max: number };

type CartCtx = {
  lines: CartLine[];
  foodPointId: number | null;
  count: number;
  total: number;
  add: (line: Omit<CartLine, "quantity">, foodPointId: number) => void;
  setQty: (menuItemId: number, quantity: number) => void;
  clear: () => void;
};

const CartContext = createContext<CartCtx>(null as unknown as CartCtx);
// eslint-disable-next-line react-refresh/only-export-components
export const useCart = () => useContext(CartContext);

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [foodPointId, setFoodPointId] = useState<number | null>(null);

  const add: CartCtx["add"] = (line, fpId) => {
    // a cart belongs to one food point: adding from another food point starts a new cart
    const sameFoodPoint = foodPointId === null || foodPointId === fpId;
    setFoodPointId(fpId);
    setLines((prev) => {
      const base = sameFoodPoint ? prev : [];
      const found = base.find((l) => l.menuItemId === line.menuItemId);
      if (found)
        return base.map((l) =>
          l.menuItemId === line.menuItemId ? { ...l, quantity: Math.min(l.quantity + 1, 10, l.max) } : l
        );
      return [...base, { ...line, quantity: 1 }];
    });
  };

  const setQty: CartCtx["setQty"] = (id, q) =>
    setLines((prev) =>
      q <= 0
        ? prev.filter((l) => l.menuItemId !== id)
        : prev.map((l) => (l.menuItemId === id ? { ...l, quantity: Math.min(q, 10, l.max) } : l))
    );

  const clear = () => {
    setLines([]);
    setFoodPointId(null);
  };

  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const total = lines.reduce((s, l) => s + l.quantity * l.price, 0);

  return (
    <CartContext.Provider value={{ lines, foodPointId, count, total, add, setQty, clear }}>
      {children}
    </CartContext.Provider>
  );
}
