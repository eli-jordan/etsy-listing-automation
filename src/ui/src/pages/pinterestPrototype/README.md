# Pinterest pin review: throwaway prototype

A clickable prototype of the weekly Pinterest pin review, inside the real app shell. It answers
one question: how the approved directions fit the app. **Do not merge it.** Fold whatever is decided
into real code, then drop this folder, its routes, the sidebar and More entries, and the
dashboard card. Each of those is marked `PROTOTYPE`.

- **Desktop, direction A (week list):** `/pinterest`.
- **Phone, direction B (swipe deck):** `/pinterest/push` (a fake lock screen), or the dashboard
  card, then `/pinterest/review`, `/pinterest/done` and `/pinterest` (the week).
- **Both layouts:** `/pinterest/settings`, `/pinterest/settings/boards`, `/pinterest/results` and
  `/pinterest/fill/<slot>`.

The pin data, Pinterest and every action are fake. They live in memory in `store.ts` and reset
on reload. The floating **Prototype** control resets the week, jumps to Thursday (two posted, one
failed), and shows the current state. The pin data and images are copied from the design frames
(`design/scenes/pinterest-*`), because `src` may not import from `design/`.

Run it from a build through the simulator, on a trimmed copy of the sim workspace:

```
cd src/ui && npm run build
env -u ETSY_LISTINGS_ROOT PYTHONPATH=<worktree>/src <main venv python> -c "from etsy_listings.cli.app import main; main()" \
  simulator --root <a stub folder with shop.yaml> --workspace <copy of the sim workspace> --port 8104 --static
```

`src/phone/useSwipeDeck.ts` is the deck's swipe gesture, added for the prototype, since none of
the shared gestures decides by direction.
