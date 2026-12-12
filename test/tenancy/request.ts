/** The "browser" of the suite: the cookie jar every mocked `cookies()` call reads. */
const jar = new Map<string, string>();

export function requestCookies() {
  return {
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar.has(name),
    set: (name: string | { name: string; value: string }, value?: string) => {
      if (typeof name === "object") jar.set(name.name, name.value);
      else jar.set(name, value ?? "");
    },
    delete: (name: string) => jar.delete(name),
  };
}

export const setCookie = (name: string, value: string) => jar.set(name, value);
export const clearCookies = () => jar.clear();
