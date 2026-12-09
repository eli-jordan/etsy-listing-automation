import { type Mock, vi } from "vitest";
import type { ShopConnections, ShopLookups, ShopSettings } from "../api/shop";
import { type FakeApi, fakeApi, refusal } from "./api";

type Answer<T> = Promise<T | Response>;

export interface FakeShop {
  /** `GET /api/admin/shop`. */
  getShop: Mock<() => Answer<ShopSettings>>;
  /** `GET /api/admin/shop/connections`. */
  getShopConnections: Mock<() => Answer<ShopConnections>>;
  /** `GET /api/admin/shop/lookups`. */
  getShopLookups: Mock<() => Answer<ShopLookups>>;
}

let made: { server: FakeApi; shop: FakeShop } | null = null;

/**
 * A stand-in for the shop's read routes on the test's fake server, each answered by a handle a
 * test changes or reads; a 404 unless a test says otherwise. One per test: every call in a test
 * answers with the same handles.
 */
export function fakeShop(): FakeShop {
  const server = fakeApi();
  if (made?.server === server) return made.shop;
  const gone = async () => refusal(404, "no shop answer given");
  const shop: FakeShop = {
    getShop: vi.fn(gone),
    getShopConnections: vi.fn(gone),
    getShopLookups: vi.fn(gone),
  };
  server
    .on("GET", "/api/admin/shop", () => shop.getShop())
    .on("GET", "/api/admin/shop/connections", () => shop.getShopConnections())
    .on("GET", "/api/admin/shop/lookups", () => shop.getShopLookups());
  made = { server, shop };
  return shop;
}
