/* Under jsdom, `AbortSignal` is jsdom's, which Node's `Request` refuses, so a query's signal (TanStack
   Query passes one to every load) would fail the request before it is sent. Requests here drop
   it: no test cancels a load through the network. Imported first, before the typed client
   captures `Request`. */

const NodeRequest = globalThis.Request;

globalThis.Request = class extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init && { ...init, signal: null });
  }
};
