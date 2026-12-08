import { vi } from "vitest";
import type { PushDevice } from "../api/push";

/** What jsdom lacks for push: the Home Screen app's display mode, a service worker, the
 * push manager, `Notification` and the badge. `uninstall` puts jsdom back. */
export interface FakePush {
  permission: NotificationPermission;
  /** What the next permission prompt answers. */
  answer: NotificationPermission;
  subscription: { endpoint: string; unsubscribe: ReturnType<typeof vi.fn> } | null;
  requestPermission: ReturnType<typeof vi.fn>;
  subscribe: ReturnType<typeof vi.fn>;
  setAppBadge: ReturnType<typeof vi.fn>;
  clearAppBadge: ReturnType<typeof vi.fn>;
  /** Delivers a message from the service worker to the page. */
  message: (data: unknown) => void;
  uninstall: () => void;
}

export const ENDPOINT = "https://web.push.apple.com/abc";

type Where = "home-screen" | "iphone-safari" | "desktop";

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1",
  desktop:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
};

function define(target: object, key: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
  return () => {
    if (had) Object.defineProperty(target, key, had);
    else Reflect.deleteProperty(target, key);
  };
}

function subscriptionAt(endpoint: string) {
  return {
    endpoint,
    unsubscribe: vi.fn(async () => true),
    toJSON: () => ({ endpoint, keys: { p256dh: "p256", auth: "auth" } }),
  };
}

export function installPush({
  where = "home-screen",
  permission = "default",
  subscribed = false,
  withPush = true,
}: {
  where?: Where;
  permission?: NotificationPermission;
  subscribed?: boolean;
  /** false: a Home Screen app on a browser with no push (before iOS 16.4). */
  withPush?: boolean;
} = {}): FakePush {
  const listeners = new Set<(event: MessageEvent) => void>();
  const fake: FakePush = {
    permission,
    answer: "granted",
    subscription: subscribed ? subscriptionAt(ENDPOINT) : null,
    requestPermission: vi.fn(async () => {
      fake.permission = fake.answer;
      return fake.answer;
    }),
    subscribe: vi.fn(async () => {
      fake.subscription = subscriptionAt(ENDPOINT);
      return fake.subscription;
    }),
    setAppBadge: vi.fn(async () => undefined),
    clearAppBadge: vi.fn(async () => undefined),
    message: (data) => listeners.forEach((listener) => listener({ data } as MessageEvent)),
    uninstall: () => undefined,
  };
  const pushManager = {
    getSubscription: async () => fake.subscription,
    subscribe: fake.subscribe,
  };
  const registration = { pushManager };
  const serviceWorker = {
    getRegistration: async () => registration,
    register: async () => registration,
    ready: Promise.resolve(registration),
    addEventListener: (_type: string, listener: (event: MessageEvent) => void) =>
      listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: MessageEvent) => void) =>
      listeners.delete(listener),
  };
  const standalone = where === "home-screen";
  const undo = [
    define(navigator, "userAgent", where === "desktop" ? UA.desktop : UA.iphone),
    define(navigator, "standalone", standalone),
    define(navigator, "setAppBadge", fake.setAppBadge),
    define(navigator, "clearAppBadge", fake.clearAppBadge),
    define(
      window,
      "matchMedia",
      (query: string) =>
        ({
          matches: standalone && query.includes("standalone"),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    ),
  ];
  // iOS gives push to the Home Screen app alone; a desktop browser has it too.
  if (where !== "iphone-safari" && withPush) {
    undo.push(
      define(navigator, "serviceWorker", serviceWorker),
      define(window, "PushManager", function PushManager() {}),
      define(window, "Notification", {
        get permission() {
          return fake.permission;
        },
        requestPermission: fake.requestPermission,
      }),
    );
  }
  fake.uninstall = () => undo.reverse().forEach((restore) => restore());
  return fake;
}

export function device(over: Partial<PushDevice> = {}): PushDevice {
  return {
    id: "d1",
    name: "iPhone",
    created_at: "2026-12-08T09:00:00Z",
    last_reached_at: null,
    ...over,
  };
}
