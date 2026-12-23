// The tab's title says which page it is, to tell several open ones apart.
import { useEffect } from 'react';

const APP = 'Twentide';

export const pageTitle = (page: string | undefined): string => (page ? `${page} · ${APP}` : APP);

export function useTitle(page: string | undefined): void {
  useEffect(() => void (document.title = pageTitle(page)), [page]);
}
