import { describe, expect, it } from 'vitest';
import { devOrigin, isDevUrl, isProgramUrl } from '../src/origin.ts';

const APP = 'file:///C:/Users/me/Twentide/app/dist';

describe('which pages may call the program', () => {
  it('accepts a page inside the app folder', () => {
    expect(isProgramUrl(`${APP}/index.html`, APP)).toBe(true);
    expect(isProgramUrl(`${APP}/assets/x.js`, APP)).toBe(true);
    expect(isProgramUrl(`${APP}/index.html#j=abc`, APP)).toBe(true);
  });

  it('treats the drive letter in either case as the same place', () => {
    expect(isProgramUrl('file:///c:/Users/me/Twentide/app/dist/index.html', APP)).toBe(true);
    expect(isProgramUrl(`${APP}/index.html`, 'file:///c:/Users/me/Twentide/app/dist')).toBe(true);
  });

  it('refuses another folder, even one whose name starts the same', () => {
    expect(isProgramUrl('file:///C:/Users/me/Twentide/app/dist-evil/index.html', APP)).toBe(false);
    expect(isProgramUrl('file:///C:/Users/me/Twentide/app/other/index.html', APP)).toBe(false);
    expect(isProgramUrl('file:///D:/Users/me/Twentide/app/dist/index.html', APP)).toBe(false);
  });

  it('refuses the rest of the path in another case: only the drive letter is folded', () => {
    expect(isProgramUrl('file:///C:/users/me/twentide/app/dist/index.html', APP)).toBe(false);
  });

  it('refuses a page from anywhere else, and an empty address', () => {
    for (const url of ['https://example.com/', 'http://192.168.1.5:8787/', 'about:blank', 'file:///etc/passwd', '']) {
      expect(isProgramUrl(url, APP), url).toBe(false);
    }
  });

  it('refuses a data address: the page that says the app is not built asks for nothing', () => {
    expect(isProgramUrl('data:text/html;charset=utf-8,%3Cp%3Ehi', APP)).toBe(false);
  });

  it('does not touch a path that has no drive letter', () => {
    expect(isProgramUrl('file:///home/me/app/dist/index.html', 'file:///home/me/app/dist')).toBe(true);
    expect(isProgramUrl('file:///home/ME/app/dist/index.html', 'file:///home/me/app/dist')).toBe(false);
  });
});

describe('the development server', () => {
  it('accepts only a plain-HTTP address on this machine, with a port', () => {
    expect(devOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(devOrigin('http://127.0.0.1:5173/some/path')).toBe('http://127.0.0.1:5173');
    for (const bad of [undefined, '', 'https://localhost:5173', 'http://localhost', 'http://example.com:5173', 'http://localhost.evil.com:5173', 'file:///C:/app', 'nonsense']) {
      expect(devOrigin(bad), String(bad)).toBeNull();
    }
  });

  it('knows its own pages and no others', () => {
    const origin = devOrigin('http://localhost:5173');
    expect(isDevUrl('http://localhost:5173/', origin)).toBe(true);
    expect(isDevUrl('http://localhost:5173', origin)).toBe(true);
    expect(isDevUrl('http://localhost:5173.evil.com/', origin)).toBe(false);
    expect(isDevUrl('http://localhost:5174/', origin)).toBe(false);
    expect(isDevUrl('http://localhost:5173/', null)).toBe(false);
  });
});
