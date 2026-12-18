// The real window, resized with no emulated viewport: what a person does with its edge.
import { campaignWithCharacter, expect, resizeWindow, test } from './app.ts';

test.use({ emulated: false });

test('resize: the layout follows the window, and every tab of the sheet is on it', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  for (const [width, height] of [[1600, 900], [700, 700], [360, 600], [1100, 650]] as const) {
    await resizeWindow(program, width, height);
    await expect.poll(() => page.evaluate(() => window.innerWidth), { message: `window at ${width}` }).toBe(width);
    await expect
      .poll(() => page.evaluate(() => [...document.querySelectorAll('[role="tablist"], .menu .menu-item')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length), { message: `past the edge at ${width}` })
      .toBe(0);
    await program.shot(`resize-${width}`);
  }
});
