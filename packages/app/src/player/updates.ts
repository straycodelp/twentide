// A page keeps up with the table that serves it: when the table runs another build, the page loads that build.

/** What the session asks about the page it runs in. */
export interface PageUpdates {
  /** Whether the table serves another build than this page. */
  readonly available: () => Promise<boolean>
  /** Whether reloading now would interrupt someone who is typing. */
  readonly typing: () => boolean
  readonly reload: () => void
}

const CHECK_TIMEOUT_MS = 5000;
/** Quiet time after the last key before a reload: longer while the field is still open. */
export const QUIET_MS = 10_000;
export const QUIET_IN_FIELD_MS = 60_000;
/** The build this tab reloaded for: if the page is still another one, it goes on as it is. */
const RELOADED_KEY = 'twentide-reloaded';

const META = /<meta name="build" content="([^"]+)"/;

/** The build named in a page's HTML; null when it names none. */
export const buildOf = (html: string): string | null => META.exec(html)?.[1] ?? null;

async function servedBuild(): Promise<string | null> {
  try {
    const response = await fetch(location.pathname, { cache: 'no-store', signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return response.ok ? buildOf(await response.text()) : null;
  } catch {
    // The table is away: connecting to it says so.
    return null;
  }
}

export function pageUpdates(): PageUpdates {
  const own = document.querySelector('meta[name="build"]')?.getAttribute('content') ?? null;
  let served: string | null = null;
  let typedAt = Number.NEGATIVE_INFINITY;
  document.addEventListener('input', () => {
    typedAt = Date.now();
  });
  return {
    available: async () => {
      served = own === null ? null : await servedBuild();
      return served !== null && served !== own && sessionStorage.getItem(RELOADED_KEY) !== served;
    },
    typing: () => {
      const inField = document.activeElement?.matches('input, textarea, select') ?? false;
      return Date.now() - typedAt < (inField ? QUIET_IN_FIELD_MS : QUIET_MS);
    },
    reload: () => {
      if (served !== null) sessionStorage.setItem(RELOADED_KEY, served);
      location.reload();
    },
  };
}
