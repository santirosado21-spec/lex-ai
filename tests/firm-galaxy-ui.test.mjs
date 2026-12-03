import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {access, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildFirmGalaxy} from '../server/firm-galaxy.mjs';

// Despacho FICTICIO armado con el núcleo real: 6 asuntos, documentos, citas, contrapartes y plazos.
const W = 'w';
const matters = ['Arrendamiento ficticio', 'Cobranza ficticia', 'Amparo ficticio', 'Despido ficticio', 'Sociedad ficticia', 'Aduana ficticia']
 .map((title, i) => ({id:`m${i}`, workspaceId:W, title, counterparties:i % 2 ? ['Inmobiliaria Ficticia, S.A. de C.V.'] : i === 4 ? ['Socio Ficticio'] : []}));
const lawTitles = {'MX-FED-CCF':'CÓDIGO Civil Federal', 'MX-FED-LFT':'LEY Federal del Trabajo', 'MX-FED-LAMP':'LEY de Amparo', 'MX-FED-CPEUM':'CONSTITUCIÓN Política de los Estados Unidos Mexicanos'};
const answers = [['m0', 'MX-FED-CCF', '2398'], ['m0', 'MX-FED-CCF', '1797'], ['m1', 'MX-FED-CCF', '1797'], ['m2', 'MX-FED-LAMP', '107'], ['m2', 'MX-FED-CPEUM', '14'],
 ['m3', 'MX-FED-LFT', '47'], ['m3', 'MX-FED-CPEUM', '14'], ['m4', 'MX-FED-CCF', '1797'], ['m5', 'MX-FED-CPEUM', '14']]
 .map(([matterId, lawId, article], i) => ({id:`a${i}`, workspaceId:W, matterId, citations:[{lawId, article}]}));
const documents = matters.slice(0, 5).flatMap((m, i) => Array.from({length:i + 1}, (_, k) => ({id:`d${i}${k}`, matterId:m.id, name:`Documento ficticio ${i}-${k}.pdf`})));
const reminders = [{id:'t1', workspaceId:W, matterId:'m2', kind:'deadline', status:'approved', title:'Informe justificado ficticio', dueAt:'2026-12-15'}];
const full = buildFirmGalaxy({workspaceId:W, matters, documents, answers, reminders, lawTitles});
const local = buildFirmGalaxy({workspaceId:W, matters, documents, answers, reminders, lawTitles, focusMatterId:'m2'});

test('galaxia: filtros, hallazgos, detalle por punto y grafo local', async () => {
 const root = fileURLToPath(new URL('..', import.meta.url));
 const server = await createServer({root, configFile:false, plugins:[react()], logLevel:'error', server:{host:'127.0.0.1', port:0}});
 await server.listen();
 let launchOptions = {headless:true};
 try { await access(chromium.executablePath()); } catch { launchOptions = {...launchOptions, channel:'chrome'}; }
 const browser = await chromium.launch(launchOptions);
 try {
  const page = await browser.newPage({viewport:{width:1360, height:950}, reducedMotion:'reduce'}), errors = [], calls = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api', async route => {
   const {action, payload} = route.request().postDataJSON();
   assert.equal(action, 'galaxy.firm'); calls.push(payload);
   await route.fulfill({json:payload.matterId ? local : full});
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/firm-galaxy/index.html#token=synthetic`);
  await expect(page.getByRole('heading', {name:'Galaxia del despacho'})).toBeVisible();
  await expect(page.locator('g.galaxy-node')).toHaveCount(full.nodes.length);
  const shared = page.getByRole('region', {name:'Contrapartes que se repiten'});
  await expect(shared).toContainText('Inmobiliaria Ficticia, S.A. de C.V.');
  await expect(shared).toContainText('3 asuntos');
  await expect(page.getByRole('region', {name:'Artículos más citados'})).toContainText('CÓDIGO Civil Federal, art. 1797');
  await expect(page.getByRole('region', {name:'Asuntos sin documentos'})).toContainText('Aduana ficticia');
  await page.waitForTimeout(400);
  const dir = path.join(tmpdir(), 'rejon-firm-galaxy-ui'); await mkdir(dir, {recursive:true});
  await page.screenshot({path:path.join(dir, 'galaxia.png'), fullPage:true});
  // Recorrido por teclado: la búsqueda abre la lista de elementos y cualquier punto se puede elegir desde ahí.
  await page.getByLabel('Buscar en la galaxia').fill('Documento ficticio 3-2');
  await page.getByRole('region', {name:'Documentos'}).getByRole('button', {name:'Documento ficticio 3-2.pdf'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', {name:'Documento ficticio 3-2.pdf'})).toBeVisible();
  await page.getByLabel('Buscar en la galaxia').fill('');
  // Filtrar documentos los quita del dibujo.
  await page.getByRole('button', {name:/^Documentos/}).click();
  await expect(page.locator('g.galaxy-node[data-type="document"]')).toHaveCount(0);
  // Detalle de un asunto desde la lista de hallazgos y salto al grafo local.
  await page.getByRole('region', {name:'Asuntos sin documentos'}).getByRole('button', {name:'Aduana ficticia'}).click();
  await expect(page.getByRole('heading', {name:'Aduana ficticia'})).toBeVisible();
  await page.getByRole('button', {name:/^Asuntos/}).click(); // ocultar y volver a mostrar no rompe la selección
  await page.getByRole('button', {name:/^Asuntos/}).click();
  await page.locator('g.galaxy-node[data-node="matter:m2"]').click();
  await expect(page.getByRole('heading', {name:'Amparo ficticio'})).toBeVisible();
  await page.getByRole('button', {name:'Grafo local'}).click();
  await expect(page.getByText('Grafo local del asunto')).toBeVisible();
  await expect(page.locator('g.galaxy-node')).toHaveCount(local.nodes.length - local.nodes.filter(n => n.type === 'document').length);
  await page.screenshot({path:path.join(dir, 'grafo-local.png'), fullPage:true});
  // En el grafo local, un hallazgo que no está en el mapa no se puede abrir (no deja el detalle en blanco).
  const offMap = page.getByRole('region', {name:'Contrapartes que se repiten'});
  await expect(offMap.getByRole('button')).toHaveCount(0);
  await expect(offMap.getByTitle('No está en este mapa')).toContainText('Inmobiliaria Ficticia');
  await page.getByRole('button', {name:'Abrir asunto'}).click();
  assert.equal(await page.evaluate(() => window.opened), 'm2');
  await page.getByRole('button', {name:'Ver todo el despacho'}).click();
  await expect(page.locator('g.galaxy-node[data-type="matter"]')).toHaveCount(6);
  assert.deepEqual(calls, [{}, {matterId:'m2'}, {}]);
  assert.deepEqual(errors, []);
 } finally { await browser.close(); await server.close(); }
});
