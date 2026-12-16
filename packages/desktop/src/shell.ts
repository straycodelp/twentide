// The program around its window: the tray icon and the notifications.
import { app, Menu, nativeImage, Notification, Tray, type BrowserWindow, type NativeImage } from 'electron';
import { en, type MessageKey } from '../../app/src/i18n/en.ts';
import { it } from '../../app/src/i18n/it.ts';
import { newNotices, type Attention, type Notice } from './notices.ts';

export type Locale = 'en' | 'it';

const TEXTS = { en, it } as const;
const ICON_SIZE = 32;
/** The app's accent, as blue, green, red. */
const ICON_BGR = [0x3d, 0x55, 0xc8] as const;

/** A filled disc, drawn here so that no image file is needed. */
function icon(): NativeImage {
  const pixels = Buffer.alloc(ICON_SIZE * ICON_SIZE * 4);
  const middle = (ICON_SIZE - 1) / 2;
  for (let y = 0; y < ICON_SIZE; y++) {
    for (let x = 0; x < ICON_SIZE; x++) {
      if (Math.hypot(x - middle, y - middle) <= middle) pixels.set([...ICON_BGR, 0xff], (y * ICON_SIZE + x) * 4);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: ICON_SIZE, height: ICON_SIZE });
}

export class Shell {
  readonly #window: () => BrowserWindow | null;
  readonly #open: (tab: Notice | null) => void;
  #locale: Locale;
  #tray: Tray | null = null;
  #seen: ReadonlySet<string> = new Set();
  /** Kept while shown: a collected notification loses its click. */
  readonly #shown = new Set<Notification>();
  #toldHidden = false;

  constructor(window: () => BrowserWindow | null, open: (tab: Notice | null) => void, locale: Locale) {
    this.#window = window;
    this.#open = open;
    this.#locale = locale;
  }

  start(): void {
    this.#tray = new Tray(icon());
    this.#tray.setToolTip('Twentide');
    this.#tray.on('click', () => this.#open(null));
    this.#menu();
  }

  setLocale(locale: Locale): void {
    this.#locale = locale;
    this.#menu();
  }

  /** Notifies what is new, unless the DM is looking at the window. */
  watch(now: Attention): void {
    const { notices, seen } = newNotices(this.#seen, now);
    this.#seen = seen;
    if (this.#window()?.isFocused()) return;
    for (const notice of notices) this.#notify(`program.notify.${notice}`, notice);
  }

  /** The first time the window closes onto the tray, so that nobody thinks the table stopped. */
  hidden(): void {
    if (this.#toldHidden) return;
    this.#toldHidden = true;
    this.#notify('program.notify.running', null);
  }

  #text(key: MessageKey): string {
    return TEXTS[this.#locale][key];
  }

  #menu(): void {
    this.#tray?.setContextMenu(
      Menu.buildFromTemplate([
        { label: this.#text('program.open'), click: () => this.#open(null) },
        { label: this.#text('program.quit'), click: () => app.quit() },
      ]),
    );
  }

  #notify(body: MessageKey, tab: Notice | null): void {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title: 'Twentide', body: this.#text(body), icon: icon() });
    this.#shown.add(notification);
    notification.on('click', () => this.#open(tab));
    notification.on('close', () => this.#shown.delete(notification));
    notification.show();
  }
}
