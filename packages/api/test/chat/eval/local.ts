export function localDatabase(connection: string): string {
  const url = new URL(connection);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    !/^\/chat_eval(?:_[a-z0-9]{1,48})?$/u.test(url.pathname) ||
    url.search ||
    url.hash
  )
    throw new Error("Use uma base local exclusiva chat_eval");
  return url.pathname.slice(1);
}
