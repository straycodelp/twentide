// The table serves a new build: a page left open loads it by itself and is back where it was.
import { campaignWithCharacter, expect, openPlayer, test, openSection } from './app.ts';

const NEW_BUILD = 'feedfeedfeedfeed';

test('update: a player’s page reloads as the new build and picks up where it was', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const url = (await dm.locator('img.qr').getAttribute('data-url')) ?? '';

  const player = await openPlayer(program, url);
  await player.addInitScript(() => {
    const sockets: WebSocket[] = [];
    Object.assign(window, { sockets });
    window.WebSocket = class extends WebSocket {
      constructor(address: string | URL) {
        super(address);
        sockets.push(this);
      }
    };
  });
  await player.reload();
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.shell')).toBeVisible();
  await openSection(player, /Impostazioni|Settings/);

  const build = player.locator('meta[name="build"]');
  await expect(build).toHaveAttribute('content', /^[0-9a-f]{16}$/);
  await player.route('**/', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/(<meta name="build" content=")[^"]+/, `$1${NEW_BUILD}`);
    await route.fulfill({ response, body });
  });
  await player.evaluate(() => (window as unknown as { sockets: WebSocket[] }).sockets.at(-1)?.close());

  await expect(build).toHaveAttribute('content', NEW_BUILD, { timeout: 25_000 });
  // Settings is behind "More" on a phone, so the page itself says where it is.
  await expect(player.getByRole('heading', { name: /^(Aspetto|Appearance)$/ })).toBeVisible();
  await expect(player.locator('.banner')).toHaveCount(0);
});
