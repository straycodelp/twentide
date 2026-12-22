// The page's own address: a server with many campaigns gives each a folder, and everything of a campaign is in it.

/** The folder of the page at `href`: `/` on the local network, `/c/<slug>/` for a campaign of a server. */
export const folderOf = (href: string): string => new URL('.', href).pathname;

/** The table the page at `href` belongs to: encrypted where the page is, or the browser refuses it. */
export function tableUrl(href: string): string {
  const { protocol, host } = new URL(href);
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}${folderOf(href)}table`;
}
