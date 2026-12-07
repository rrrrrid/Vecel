export interface ApiBaseSources {
  envBase?: string;
  storedBase?: string;
  queryApi?: string;
}

const STORAGE_KEY = "ff_api_base_url";

export function normalizeApiBase(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${cleanPath === "/" ? "" : cleanPath}`;
  } catch {
    return "";
  }
}

export function resolveApiBase(sources?: ApiBaseSources): string {
  const fromQuery = normalizeApiBase(sources?.queryApi);
  if (fromQuery) return fromQuery;

  const fromStorage = normalizeApiBase(sources?.storedBase);
  if (fromStorage) return fromStorage;

  const fromEnv = normalizeApiBase(sources?.envBase);
  if (fromEnv) return fromEnv;

  return "";
}

export function getRuntimeApiBase(): string {
  const envBase =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : undefined;

  if (typeof window === "undefined") {
    return normalizeApiBase(envBase);
  }

  let queryApi: string | null = null;
  try {
    const params = new URLSearchParams(window.location.search);
    queryApi = params.get("api");
    const normalizedQuery = normalizeApiBase(queryApi);
    if (normalizedQuery) {
      window.localStorage.setItem(STORAGE_KEY, normalizedQuery);
    } else if (queryApi === "reset" || queryApi === "local") {
      window.localStorage.removeItem(STORAGE_KEY);
      queryApi = null;
    }
  } catch {
    queryApi = null;
  }

  let storedBase: string | null = null;
  try {
    storedBase = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    storedBase = null;
  }

  return resolveApiBase({
    queryApi: queryApi ?? undefined,
    storedBase: storedBase ?? undefined,
    envBase,
  });
}

export function buildApiUrl(apiPath: string, overrideBase?: string): string {
  const normalizedPath = apiPath.startsWith("/") ? apiPath : `/${apiPath}`;
  const base =
    overrideBase !== undefined
      ? normalizeApiBase(overrideBase)
      : getRuntimeApiBase();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
