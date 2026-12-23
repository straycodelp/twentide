// One build is served to everybody: the address of the page says which app it is.

export type Route =
  | { readonly app: 'program' }
  | { readonly app: 'player' }
  | { readonly app: 'signIn' }
  | { readonly app: 'campaigns' }
  | { readonly app: 'account' }
  | { readonly app: 'dm', readonly slug: string };

export const SIGN_IN_PAGE = '/sign-in';
export const CAMPAIGNS_PAGE = '/campaigns';
/** The sessions and the plan of the account. */
export const ACCOUNT_PAGE = '/account';
const CAMPAIGN = /^\/c\/([0-9a-f]{32})\/$/;

export const dmPage = (slug: string): string => `/c/${slug}/?dm`;

/** The page of a campaign's players, which is also the folder what a device keeps of it goes by. */
export const playerPage = (slug: string): string => `/c/${slug}/`;

/** The campaign whose page `href` is, if it is one. */
export const campaignOf = (href: string): string | undefined => CAMPAIGN.exec(new URL(href).pathname)?.[1];

/** `program`: the page is the PC program's window, which has the bridge. */
export function routeOf(href: string, program: boolean): Route {
  if (program) return { app: 'program' };
  const { pathname, searchParams } = new URL(href);
  if (pathname === SIGN_IN_PAGE) return { app: 'signIn' };
  if (pathname === CAMPAIGNS_PAGE) return { app: 'campaigns' };
  if (pathname === ACCOUNT_PAGE) return { app: 'account' };
  const slug = campaignOf(href);
  return slug !== undefined && searchParams.has('dm') ? { app: 'dm', slug } : { app: 'player' };
}
