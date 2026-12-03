import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {access, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

const source = status => ({lawId:'MX-FED-FICTICIA', articleId:'7', fraction:'II', versionId:'MX-FED-FICTICIA@2025-03-15+0123456789abcdef', versionDate:'2025-03-15', title:'Ley Ficticia', passageSha256:'a'.repeat(64), status});
const ready = {kind:'agent', id:'p-listo', action:'reminder.create', title:'Llamar al cliente ficticio', status:'pending', expiresAt:'2026-01-02T00:00:00.000Z', legalClaim:true, expired:false, sources:[source('verified')], canApprove:true, blockers:[], fingerprint:'f'.repeat(64)};
const blocked = {kind:'reminder', id:'r-bloqueado', title:'Contestar demanda ficticia', status:'pending', expiresAt:null, dueAt:'2026-01-20', legalClaim:true, expired:false, sources:[source('fraction_unverified')], canApprove:false, blockers:['La fracción citada no consta en el artículo de la biblioteca local.'], fingerprint:'e'.repeat(64)};

test('la bandeja muestra fuentes y bloqueos, deshabilita Aprobar sin fuente y envía la huella vista', async () => {
 const root = fileURLToPath(new URL('..', import.meta.url));
 const server = await createServer({root, configFile:false, plugins:[react()], logLevel:'error', server:{host:'127.0.0.1', port:0}});
 await server.listen();
 let launchOptions = {headless:true};
 try { await access(chromium.executablePath()); } catch { launchOptions = {...launchOptions, channel:'chrome'}; }
 const browser = await chromium.launch(launchOptions);
 try {
  const page = await browser.newPage({viewport:{width:1100, height:900}, reducedMotion:'reduce'}), errors = [], decisions = [];
  page.on('pageerror', error => errors.push(error.message));
  let items = [ready, blocked];
  await page.route('**/api', async route => {
   const {action, payload} = route.request().postDataJSON();
   if (action === 'approval.inbox') { assert.deepEqual(payload, {matterId:'asunto-ficticio'}); await route.fulfill({json:{items, truncated:0, counts:{total:items.length, shown:items.length, ready:items.filter(i => i.canApprove).length, blocked:items.filter(i => !i.canApprove).length}}}); return; }
   assert.equal(action, 'approval.decide');
   decisions.push(payload); items = items.filter(i => i.id !== payload.itemId);
   await route.fulfill({json:{decision:'approved', result:{status:'approved'}}});
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/approval-inbox/index.html#token=synthetic`);
  await expect(page.getByRole('heading', {name:'Por aprobar'})).toBeVisible();
  await expect(page.getByText('1 listos · 1 bloqueados')).toBeVisible();
  await expect(page.getByText('Verificada en la biblioteca local')).toBeVisible();
  await expect(page.getByText('Propuesta del agente · Crear recordatorio')).toBeVisible();
  await expect(page.getByRole('heading', {name:'Llamar al cliente ficticio'})).toBeVisible();
  await expect(page.getByText('Fracción no localizada')).toBeVisible();
  await expect(page.getByText('La fracción citada no consta')).toBeVisible();
  const cards = page.locator('article.pending-card');
  const search = page.getByRole('searchbox', {name:'Buscar pendientes por título o fuente'});
  const filter = page.getByRole('combobox', {name:'Filtrar pendientes por estado'});
  await expect(cards).toHaveCount(2);
  await search.fill('demanda');
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByRole('button', {name:/^Aprobar/})).toBeDisabled();
  await search.fill('LEY FICTICIA');
  await expect(cards).toHaveCount(2); // búsqueda por fuente, sin distinguir mayúsculas
  await filter.selectOption('ready');
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByRole('heading', {name:'Llamar al cliente ficticio'})).toBeVisible();
  await filter.selectOption('blocked');
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByRole('heading', {name:'Contestar demanda ficticia'})).toBeVisible();
  await search.fill('sin coincidencias');
  await expect(cards).toHaveCount(0);
  await expect(page.getByText('No hay resultados entre los pendientes cargados.')).toBeVisible();
  await search.fill('');
  await filter.selectOption('all');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1).getByRole('button', {name:/^Aprobar/})).toBeDisabled();
  await expect(cards.nth(0).getByRole('button', {name:/^Aprobar/})).toBeEnabled();
  const dir = path.join(tmpdir(), 'rejon-approval-inbox-ui'); await mkdir(dir, {recursive:true});
  await page.screenshot({path:path.join(dir, 'bandeja.png'), fullPage:true});
  await cards.nth(0).getByRole('button', {name:/^Aprobar/}).click();
  await expect(page.getByText('0 listos · 1 bloqueados')).toBeVisible();
  assert.deepEqual(decisions, [{matterId:'asunto-ficticio', kind:'agent', itemId:'p-listo', action:'approve', fingerprint:'f'.repeat(64)}]);
  items = [{...blocked, sources:[source('edition_date_mismatch')], blockers:['La fecha declarada no corresponde a la edición identificada de la fuente.']}];
  await page.reload();
  await expect(page.getByText('Fecha de edición inconsistente')).toBeVisible();
  await expect(page.getByRole('button', {name:'Aprobar: Contestar demanda ficticia'})).toBeDisabled();
  // Rechazar con error del servidor (huella vieja): se muestra el aviso y la lista se recarga.
  await page.unroute('**/api');
  await page.route('**/api', async route => {
   const {action} = route.request().postDataJSON();
   if (action === 'approval.decide') { await route.fulfill({status:400, json:{error:'El pendiente cambió desde que lo viste: vuelve a revisarlo.'}}); return; }
   await route.fulfill({json:{items, truncated:0, counts:{total:items.length, shown:items.length, ready:0, blocked:items.length}}});
  });
  await page.getByRole('button', {name:'Rechazar: Contestar demanda ficticia'}).click();
  await expect(page.getByRole('alert')).toContainText('cambió desde que lo viste');
  assert.deepEqual(errors, []);
 } finally { await browser.close(); await server.close(); }
});
