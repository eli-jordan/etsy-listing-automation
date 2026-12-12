import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const extensionId = "lbbdcgfadcbgmffoehcalpbpaeiagikl";
const redirectUrl = "https://" + extensionId + ".chromiumapp.org/t3";

export class OAuth {
  redirectUrl = redirectUrl;
  clientMetadata = {
    client_name: "Simulator annotations",
    redirect_uris: [redirectUrl],
    grant_types: ["authorization_code"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
  constructor(home, endpoint) {
    this.home = home;
    this.endpoint = endpoint;
    this.file = join(home, "t3-" + endpoint.port + ".json");
  }

  async load() {
    try {
      const stored = JSON.parse(await readFile(this.file, "utf8"));
      if (stored.origin === this.endpoint.origin) {
        this.client = stored.client;
        this.token = stored.token;
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  clientInformation() {
    return this.client;
  }
  saveClientInformation(client) {
    this.client = client;
  }
  tokens() {
    return this.token;
  }
  async saveTokens(token) {
    this.token = token;
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    const tmp = this.file + "." + randomUUID();
    await writeFile(
      tmp,
      JSON.stringify({ origin: this.endpoint.origin, client: this.client, token }),
      { mode: 0o600, flag: "wx" },
    );
    await rename(tmp, this.file);
  }

  state() {
    this.nonce = randomUUID();
    return this.nonce;
  }
  saveCodeVerifier(verifier) {
    this.verifier = verifier;
  }
  codeVerifier() {
    return this.verifier;
  }
  redirectToAuthorization(url) {
    if (url.origin !== this.endpoint.origin)
      throw new Error("Expected the local T3 authorization server.");
    this.authorize = url.href;
  }
  consume({ state, code }) {
    if (!this.nonce || state !== this.nonce || !code)
      throw new Error("Invalid T3 sign-in. Try again.");
    this.nonce = undefined;
    this.authorize = undefined;
    return code;
  }
  invalidateCredentials(scope) {
    if (scope === "all" || scope === "tokens") this.token = undefined;
    if (scope === "all" || scope === "client") this.client = undefined;
    if (scope === "all" || scope === "verifier") this.verifier = undefined;
  }
}
