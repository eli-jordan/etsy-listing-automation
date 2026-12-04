**Buyer simulator, wireframe.** Solid boxes are the fake Etsy page, built with Etsy's markup so the real extension runs on it. Dashed boxes are simulator-only controls the extension never reads.

```mermaid
flowchart LR
  E[Empty inbox] --> B[Buyer purchases]
  I[Inbox] --> B
  B -->|fake receipt, intake now| S[Conversation as seller]
  S -->|switch| U[Conversation as buyer]
  U -->|switch| S
  A[Test app Send button] --> O[Orders page hand-off] --> S
```

Press P and walk it: Inbox → Maya → Send → Send as Maya.
