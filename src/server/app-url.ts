import "server-only";

/** This app's public address, without a trailing slash. Never taken from the request's Host header. */
export function appUrl(path: `/${string}`): string {
  const base = process.env.APP_URL;
  if (!base) throw new Error("APP_URL is not set");
  return new URL(path, base).toString();
}
