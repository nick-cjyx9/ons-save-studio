import { chromium } from 'playwright';

const base = 'http://127.0.0.1:8731/app/index.html';
const dir = process.argv[2] || 'E:/tmp/ons-sandbox';

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text());
});

await page.goto(base);
await page.setInputFiles('#filePicker', ['0.txt', '1.txt', '2.txt'].map((n) => `${dir}/${n}`));
await page.waitForTimeout(1500);
console.log('engineInfo:', await page.textContent('#engineInfo'));
console.log('status:', await page.textContent('#status'));
console.log('rows:', await page.evaluate(() => document.querySelectorAll('#results .row').length));

await page.fill('#search', '朝日');
await page.waitForTimeout(400);
console.log('search stats:', await page.textContent('#searchStats'));
await page.screenshot({ path: '/tmp/shot-search.png' });

// pick first result
await page.click('#results .row');
await page.waitForTimeout(300);
console.log('pickInfo:', await page.textContent('#pickInfo'));
console.log('detail kv:', (await page.textContent('#detail .kv'))?.replace(/\s+/g, ' ').slice(0, 200));
await page.screenshot({ path: '/tmp/shot-detail.png' });

// generate save
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#genBtn')]);
const path = await download.path();
const fs = await import('node:fs');
const buf = fs.readFileSync(path);
console.log('download:', download.suggestedFilename(), buf.length, buf.subarray(0, 5));
console.log('tail ints:', buf.readInt32LE(buf.length - 8), buf.readInt32LE(buf.length - 4));

// label tree click
await page.click('.fgroup.open .lrow');
await page.waitForTimeout(400);
console.log('label filter rows:', await page.textContent('#searchStats'));
await page.screenshot({ path: '/tmp/shot-tree.png' });

console.log('errors:', errors);
await browser.close();
