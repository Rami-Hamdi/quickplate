import { Link, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";
import { useCart } from "./cart";
import Menu from "./pages/Menu";
import Checkout from "./pages/Checkout";
import Login from "./pages/Login";
import Staff from "./pages/Staff";
import Manager from "./pages/Manager";
import Admin from "./pages/Admin";
import Profile from "./pages/Profile";
import { OrdersList, OrderDetail } from "./pages/Orders";

const tabs = [
  { to: "/", label: "Menu", icon: "🍴" },
  { to: "/checkout", label: "Cart", icon: "🛒" },
  { to: "/orders", label: "Orders", icon: "📋" },
  { to: "/profile", label: "Profile", icon: "👤" },
];

export default function App() {
  const { user, logout } = useAuth();
  const cart = useCart();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const wide = ["/staff", "/manager", "/admin"].some((p) => pathname.startsWith(p));
  const isStaff = user?.role === "STAFF";
  const isManager = user?.role === "MANAGER";
  const isAdmin = user?.role === "ADMIN";
  const isCustomerView = !isStaff && !isManager && !isAdmin;
  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));
  const home = isStaff ? "/staff" : isManager ? "/manager" : isAdmin ? "/admin" : "/";

  return (
    <div className={`mx-auto min-h-screen pb-24 ${wide ? "max-w-6xl" : "max-w-2xl"}`}>
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-green-600 px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          {isCustomerView && pathname !== "/" && (
            <button onClick={() => nav(-1)} className="text-2xl leading-none sm:hidden" aria-label="Back">
              ‹
            </button>
          )}
          <Link to={home} className="text-lg font-bold">
            QuickPlate
          </Link>
        </div>

        <nav className="flex items-center gap-4 text-sm">
          {isStaff ? (
            <Link to="/staff">Staff dashboard</Link>
          ) : isManager ? (
            <Link to="/manager">Analytics</Link>
          ) : isAdmin ? (
            <Link to="/admin">Administration</Link>
          ) : (
            <div className="hidden items-center gap-4 sm:flex">
              <Link to="/">Menu</Link>
              <Link to="/orders">My orders</Link>
              <Link to="/checkout">Cart ({cart.count})</Link>
            </div>
          )}
          {user ? (
            <button onClick={logout} className={`rounded bg-green-700 px-2 py-1 ${isCustomerView ? "hidden sm:block" : ""}`}>
              {user.name} - Log out
            </button>
          ) : (
            <Link to="/login" className="rounded bg-green-700 px-2 py-1">Log in</Link>
          )}
        </nav>
      </header>

      <main className="p-4">
        <Routes>
          <Route path="/" element={<Menu />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/login" element={<Login />} />
          <Route path="/orders" element={<OrdersList />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/staff" element={<Staff />} />
          <Route path="/manager" element={<Manager />} />
          <Route path="/admin" element={<Admin />} />
        </Routes>
      </main>

      {isCustomerView && (
        <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden">
          <div className="mx-auto flex max-w-2xl">
            {tabs.map((t) => (
              <Link
                key={t.to}
                to={t.to}
                className={`relative flex flex-1 flex-col items-center py-2 text-xs ${
                  isActive(t.to) ? "font-bold text-green-600" : "text-gray-500"
                }`}
              >
                <span className="text-xl">{t.icon}</span>
                {t.label}
                {t.to === "/checkout" && cart.count > 0 && (
                  <span className="absolute right-1/4 top-1 rounded-full bg-red-500 px-1.5 text-[10px] text-white">
                    {cart.count}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
