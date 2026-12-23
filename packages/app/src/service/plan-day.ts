const DAY_MS = 24 * 60 * 60_000;

/** The last day of a plan that holds until `until`; empty when it has no end. The day is the service's, wherever the page is read. */
export const planDay = (until: number | null, locale: string): string => (until === null ? '' : new Date(until - DAY_MS).toLocaleDateString(locale, { timeZone: 'UTC' }));
