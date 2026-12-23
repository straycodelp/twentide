/** How long the browser may take to start reading the file before its address goes. */
const KEPT_MS = 60_000;

/** Saves `value` as a JSON file called `name`, through the browser's own download. */
export const downloadJson = (name: string, value: unknown): void => download(name, new Blob([JSON.stringify(value)], { type: 'application/json' }));

/** Saves `content` as a file called `name`. */
export function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEPT_MS);
}
