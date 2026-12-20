/** How long the browser may take to start reading the file before its address goes. */
const KEPT_MS = 60_000;

/** Saves `value` as a JSON file called `name`, through the browser's own download. */
export function downloadJson(name: string, value: unknown): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEPT_MS);
}
