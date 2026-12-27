import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";

export type JwtUser = { id: number; role: "CUSTOMER" | "STAFF" | "MANAGER" | "ADMIN" };

export const sign = (u: JwtUser) =>
  jwt.sign(u, process.env.JWT_SECRET!, { expiresIn: "7d" });

export function requireAuth(...roles: JwtUser["role"][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "Missing token" });
    try {
      const u = jwt.verify(token, process.env.JWT_SECRET!) as unknown as JwtUser;
      if (roles.length && !roles.includes(u.role))
        return res.status(403).json({ error: "Forbidden" });
      (req as any).user = u;
      next();
    } catch {
      res.status(401).json({ error: "Invalid token" });
    }
  };
}
