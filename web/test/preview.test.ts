// @vitest-environment node
// What a search engine and a shared link show: a description and a 1200 by 630 picture,
// both given with full addresses, since other sites fetch them.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const SITE = 'https://siddhanth-sethi.github.io/Frostline/';
const html = readFileSync('index.html', 'utf8');
const meta = (key: string) =>
  new RegExp(`<meta (?:name|property)="${key}"\\s+content="([^"]*)"`).exec(html.replace(/\n\s+/g, ' '))?.[1];

test('describes the page and offers a preview card', () => {
  expect(meta('description')).toMatch(/how much to hold/);
  expect(meta('og:type')).toBe('website');
  expect(meta('og:url')).toBe(SITE);
  expect(meta('og:title')).toBe('Frostline: freeze the stolen money, not the whole account');
  expect(meta('og:description')).toBe(meta('description'));
  expect(meta('og:image')).toBe(`${SITE}og.png`);
  expect(meta('twitter:card')).toBe('summary_large_image');
  expect(meta('twitter:title')).toBe(meta('og:title'));
  expect(meta('twitter:description')).toBe(meta('description'));
  expect(meta('twitter:image')).toBe(`${SITE}og.png`);
  expect(meta('og:image:alt')).toBeTruthy();
});

test('the picture is a PNG of 1200 by 630, as the tags say', () => {
  const png = readFileSync('public/og.png');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect([meta('og:image:width'), meta('og:image:height')]).toEqual(['1200', '630']);
});
