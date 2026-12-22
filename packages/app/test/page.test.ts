import { describe, expect, it } from 'vitest';
import { folderOf, tableUrl } from '../src/player/page.ts';

describe("the page's address", () => {
  it('gives the table beside the page, encrypted where the page is', () => {
    expect(tableUrl('http://192.168.1.2:8787/#j=x')).toBe('ws://192.168.1.2:8787/table');
    expect(tableUrl('https://play.example/c/0a1b/')).toBe('wss://play.example/c/0a1b/table');
    expect(tableUrl('https://play.example/c/0a1b/index.html?x=1#j=x')).toBe('wss://play.example/c/0a1b/table');
  });

  it('tells the campaigns of one server apart, and not the ways to write one', () => {
    expect(folderOf('https://play.example/c/0a1b/')).toBe('/c/0a1b/');
    expect(folderOf('https://play.example/c/0a1b/index.html#j=x')).toBe('/c/0a1b/');
    expect(folderOf('http://192.168.1.2:8787/')).toBe('/');
  });
});
