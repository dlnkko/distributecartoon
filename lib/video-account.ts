import { AsyncLocalStorage } from "node:async_hooks";

export type VideoProvider = "kie" | "revana";

export type VideoAccount = {
  provider: VideoProvider;
  apiKey: string;
};

const store = new AsyncLocalStorage<VideoAccount>();

export function withVideoAccount<T>(account: VideoAccount, run: () => Promise<T>) {
  return store.run(account, run);
}

export function currentVideoAccount() {
  return store.getStore();
}

export function videoProvider(): VideoProvider {
  return store.getStore()?.provider === "revana" ? "revana" : "kie";
}

export function isRevanaContentUrl(value?: string) {
  return Boolean(value && /api\.revana\.si\/v1\/generations\//i.test(value));
}

export function revanaDownloadHeaders(remoteUrl: string) {
  if (!isRevanaContentUrl(remoteUrl)) return undefined;
  const account = store.getStore();
  if (account?.provider !== "revana" || !account.apiKey) return undefined;
  return { Authorization: `Bearer ${account.apiKey}` };
}
