import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

/** A tapped notification while the app is open: the service worker focuses it and posts
 * `{ open: path }`, and the shell goes there (technical design, *Service worker*). */
export function useOpenFromPush(): void {
  const navigate = useNavigate();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const worker = navigator.serviceWorker;
    const onMessage = (event: MessageEvent) => {
      const open: unknown = (event.data as { open?: unknown } | null)?.open;
      if (typeof open === "string" && open.startsWith("/")) navigate(open);
    };
    worker.addEventListener("message", onMessage);
    return () => worker.removeEventListener("message", onMessage);
  }, [navigate]);
}
