import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {access, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Datos FICTICIOS: el radar de todo el despacho con una reforma de texto y una edición nueva sin cambio.
const use = (id, matterTitle, title, status = 'approved') => ({matterId:`m-${id}`, matterTitle, proposalId:id, proposalStatus:status, title});
const alerts = [
 {lawId:'MX-FED-FICTICIA', passageSha256:'a'.repeat(64), articleId:'7', citedVersionId:'MX-FED-FICTICIA@2025-03-15+0123456789abcdef', citedVersionDate:'2025-03-15', status:'text_changed',
  current:{versionId:'MX-FED-FICTICIA@2026-06-01+fedcba9876543210', versionDate:'2026-06-01', title:'Ley Ficticia'}, fractions:['II'], uses:[use('p1', 'Asunto ficticio A', 'Contestar demanda ficticia'), use('p2', 'Asunto ficticio B', 'Plazo ficticio', 'pending')]},
 {lawId:'MX-FED-FICTICIA', passageSha256:'b'.repeat(64), articleId:'9', citedVersionId:'MX-FED-FICTICIA@2025-03-15+0123456789abcdef', citedVersionDate:'2025-03-15', status:'new_edition_same_text',
  current:{versionId:'MX-FED-FICTICIA@2026-06-01+fedcba9876543210', versionDate:'2026-06-01', title:'Ley Ficticia'}, fractions:[], uses:[use('p3', 'Asunto ficticio A', 'Seguimiento ficticio')]},
];
const radar = list => ({watchedProposals:3, citedPassages:list.length + 1, truncated:0, alerts:list, note:'Compara con la edición cargada en este equipo. No afirma vigencia: confirma con la fuente oficial.',
 counts:{text_changed:list.filter(a => a.status === 'text_changed').length, article_missing:0, library_older:0, integrity:0, new_edition_same_text:list.filter(a => a.status === 'new_edition_same_text').length, current:1}});

test('el radar muestra lo que cambió, dónde se usa, y se puede volver a revisar', async () => {
 const root = fileURLToPath(new URL('..', import.meta.url));
 const server = await createServer({root, configFile:false, plugins:[react()], logLevel:'error', server:{host:'127.0.0.1', port:0}});
 await server.listen();
 let launchOptions = {headless:true};
 try { await access(chromium.executablePath()); } catch { launchOptions = {...launchOptions, channel:'chrome'}; }
 const browser = await chromium.launch(launchOptions);
 try {
  const page = await browser.newPage({viewport:{width:1100, height:900}, reducedMotion:'reduce'}), errors = [], calls = [];
  page.on('pageerror', error => errors.push(error.message));
  let current = alerts;
  await page.route('**/api', async route => {
   const {action, payload} = route.request().postDataJSON();
   calls.push([action, payload]);
   await route.fulfill({json:radar(current)});
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/source-radar/index.html#token=synthetic`);
  await expect(page.getByRole('heading', {name:'Radar de reformas'})).toBeVisible();
  await expect(page.getByText('1 por revisar · 1 sin cambio de texto · 1 coinciden con la edición cargada')).toBeVisible();
  const cards = page.locator('article.source-radar-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('El artículo cambió');
  await expect(cards.nth(0)).toContainText('Ley Ficticia, art. 7, fr. II');
  await expect(cards.nth(0)).toContainText('2 propuestas');
  await expect(cards.nth(0).getByRole('list', {name:'Dónde se usa'})).toContainText('Asunto ficticio B');
  await expect(cards.nth(0)).toContainText('propuesta pendiente');
  await expect(cards.nth(1)).toContainText('Edición nueva, mismo texto');
  await expect(page.getByText('No afirma vigencia')).toBeVisible();
  const dir = path.join(tmpdir(), 'rejon-source-radar-ui'); await mkdir(dir, {recursive:true});
  await page.screenshot({path:path.join(dir, 'radar.png'), fullPage:true});
  current = [];
  await page.getByRole('button', {name:'Revisar de nuevo'}).click();
  await expect(page.getByText('La cita vigilada coincide con la edición cargada.')).toBeVisible();
  assert.deepEqual(calls, [['radar.sources', {}], ['radar.sources', {}]]);
  assert.deepEqual(errors, []);
 } finally { await browser.close(); await server.close(); }
});
