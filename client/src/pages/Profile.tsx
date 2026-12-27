import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../auth";

export default function Profile() {
  const { user, logout } = useAuth();
  if (!user) return <Navigate to="/login" state={{ from: "/profile" }} replace />;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Profile</h1>
      <div className="rounded-xl bg-white p-4 shadow-sm">
        <div className="text-lg font-semibold">{user.name}</div>
        <div className="text-sm text-gray-500">{user.role === "CUSTOMER" ? "Customer" : user.role}</div>
      </div>
      <Link to="/orders" className="block rounded-xl bg-white p-4 shadow-sm">My orders</Link>
      <button onClick={logout} className="w-full rounded-xl border border-red-400 py-3 font-semibold text-red-600">
        Log out
      </button>
    </div>
  );
}
