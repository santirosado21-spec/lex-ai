import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {access, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Texto FICTICIO; sólo el título y la clave de la ley son reales.
const article = n => ({status:'found', law:{id:'MX-FED-CPF', title:'CÓDIGO Penal Federal', articles:453},
 article:{id:'PUB-' + String(n).padStart(64, '0'), articleId:String(n), title:'CÓDIGO Penal Federal', text:`Artículo ${n}.- Texto ficticio del artículo ${n} para la prueba de interfaz.`,
  url:'https://www.diputados.gob.mx/LeyesBiblio/pdf/CPF.pdf', pages:[3], editionDate:'2026-10-30', amendedAt:null, retrievedAt:'2026-10-30T00:00:00Z'},
 previous:n > 12 ? {sourceId:'PUB-' + 'a'.repeat(64), articleId:String(n - 1)} : null, next:{sourceId:'PUB-' + 'b'.repeat(64), articleId:String(n + 1)},
 note:'Texto de la edición cargada en este equipo. No afirma vigencia: confirma en la fuente oficial.'});

test('Ley a la mano: consulta corta, artículo con procedencia, navegación, aviso sin ley', async () => {
 const root = fileURLToPath(new URL('..', import.meta.url));
 const server = await createServer({root, configFile:false, plugins:[react()], logLevel:'error', server:{host:'127.0.0.1', port:0}});
 await server.listen();
 let launchOptions = {headless:true};
 try { await access(chromium.executablePath()); } catch { launchOptions = {...launchOptions, channel:'chrome'}; }
 const browser = await chromium.launch(launchOptions);
 try {
  const page = await browser.newPage({viewport:{width:1000, height:900}, reducedMotion:'reduce'}), errors = [], calls = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api', async route => {
   const {action, payload} = route.request().postDataJSON();
   assert.equal(action, 'library.article'); calls.push(payload);
   if (payload.query === 'art. 13') { await route.fulfill({json:{status:'need_law', lawId:null, articleId:'13'}}); return; }
   await route.fulfill({json:article(payload.query ? 13 : Number(payload.articleId))});
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/law-quick/index.html#token=synthetic`);
  await page.getByLabel('Artículo a consultar').fill('art. 13');
  await page.getByRole('button', {name:'Ir al artículo'}).click();
  await expect(page.getByText('Falta la ley')).toBeVisible();
  await page.getByLabel('Artículo a consultar').fill('13 penal');
  await page.getByRole('button', {name:'Ir al artículo'}).click();
  const card = page.getByRole('article', {name:'CÓDIGO Penal Federal, artículo 13'});
  await expect(card).toContainText('Texto ficticio del artículo 13');
  await expect(card).toContainText('Edición del 30 oct 2026');
  await expect(card).toContainText('No afirma vigencia');
  await expect(card.getByRole('link', {name:/Fuente oficial/})).toHaveAttribute('href', 'https://www.diputados.gob.mx/LeyesBiblio/pdf/CPF.pdf');
  const dir = path.join(tmpdir(), 'rejon-law-quick-ui'); await mkdir(dir, {recursive:true});
  await page.screenshot({path:path.join(dir, 'ley-a-la-mano.png'), fullPage:true});
  await card.getByRole('button', {name:'Art. 14'}).click();
  await expect(page.getByRole('article', {name:'CÓDIGO Penal Federal, artículo 14'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('article')).toHaveCount(0);
  assert.deepEqual(calls, [{query:'art. 13'}, {query:'13 penal'}, {lawId:'MX-FED-CPF', articleId:'14'}]);
  assert.deepEqual(errors, []);
 } finally { await browser.close(); await server.close(); }
});
