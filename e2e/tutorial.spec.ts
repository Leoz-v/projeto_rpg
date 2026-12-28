import type { Locator } from '@playwright/test';
import { expect, hostCampaign, joinTable, openTool, type Person, test } from './support/app';
import { createMap } from './support/map';

/** O tutorial guiado (nota 0312): primeira visita, pular, ajuda e tópicos. */

const tutorial = (person: Person): Locator => person.page.locator('dialog.tutorial');

/** Percorre até o fim e devolve os passos cujo elemento não estava na tela. */
async function walk(person: Person): Promise<string[]> {
  const overlay = tutorial(person);
  const missing: string[] = [];
  await expect(overlay).toBeVisible();
  // `textContent`, e não `innerText`: o cartão nasce invisível, e o texto de um elemento invisível vem vazio.
  const total = Number((await overlay.locator('.tutorial-count').textContent())?.split(' de ')[1]);
  expect(total).toBeGreaterThan(0);
  for (let step = 1; step <= total; step++) {
    await expect(overlay.locator('.tutorial-count')).toHaveText(`${step} de ${total}`);
    // O destaque já chegou neste passo, e não no anterior.
    await expect(overlay.locator('.tutorial-card')).toHaveAttribute('aria-busy', 'false');
    const title = await overlay.getByRole('heading').innerText();
    // O primeiro passo de cada percurso completo é a apresentação, sem alvo.
    if (step > 1) await expect(overlay.locator('.tutorial-spotlight, .tutorial-missing').first(), title).toBeVisible();
    if (await overlay.locator('.tutorial-missing').isVisible()) missing.push(title);
    await expect(overlay.locator('.tutorial-card')).toBeInViewport({ ratio: 0.99 });
    await overlay.getByRole('button', { name: step === total ? 'Concluir' : 'Avançar' }).click();
  }
  await expect(overlay).toHaveCount(0);
  return missing;
}

async function openHelp(person: Person): Promise<Locator> {
  await person.page.getByRole('button', { name: 'Ajuda e tutorial' }).click();
  const help = person.page.getByRole('dialog', { name: 'Ajuda e tutorial' });
  await expect(help).toBeVisible();
  return help;
}

test('the lobby and the GM table introduce themselves once, and every step points to something on it', async ({ open }) => {
  test.setTimeout(150_000);
  const gm = await open('Mestre', { tutorial: true });
  expect(await walk(gm)).toEqual([]);
  await expect(gm.page.getByRole('button', { name: 'Mestre', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await hostCampaign(gm, 'Mina Perdida');
  expect(await gm.page.evaluate(() => window.scrollY), 'the tour must not scroll the window').toBe(0);
  // Sem mapa, os passos do mapa explicam quando ele aparece.
  const withoutMap = await walk(gm);
  expect(withoutMap).toContain('Régua');
  expect(withoutMap).not.toContain('Cenas da campanha');
  await createMap(gm, 'Caverna');
  await openTool(gm, 'Mapas');
  await (await openHelp(gm)).getByRole('button', { name: 'Ver o tutorial completo' }).click();
  expect(await walk(gm)).toEqual(['Conduzir os turnos']);
  // A mesa volta ao painel que estava aberto.
  await expect(gm.page.locator('#tool-maps')).toHaveAttribute('aria-pressed', 'true');
});

test('the player table has its own first tour', async ({ open, hostedTable: { gm, port } }) => {
  await createMap(gm, 'Caverna');
  const player = await open('Ana', { tutorial: true });
  await walk(player);
  await joinTable(player, port);
  expect(await walk(player)).toEqual(['Ordem dos turnos']);
});

test('skipping silences the tutorial everywhere, also after restarting', async ({ open }) => {
  const first = await open('Mestre', { tutorial: true });
  await tutorial(first).getByRole('button', { name: 'Pular tutorial' }).click();
  await expect(tutorial(first)).toHaveCount(0);
  await first.app.close();
  const again = await open('Mestre', { tutorial: true });
  await expect(again.page.getByRole('heading', { name: 'Hospedar mesa' })).toBeVisible();
  await hostCampaign(again, 'Mina Perdida');
  await expect(again.page.getByRole('button', { name: 'Ajuda e tutorial' })).toBeVisible();
  await expect(tutorial(again)).toHaveCount(0);
});

test('the full tutorial jumps to the next topic', async ({ hostedTable: { gm } }) => {
  await (await openHelp(gm)).getByRole('button', { name: 'Ver o tutorial completo' }).click();
  const overlay = tutorial(gm);
  await expect(overlay.locator('.tutorial-topic')).toHaveText('Visão geral da mesa');
  await overlay.getByRole('button', { name: 'Próximo tópico' }).click();
  await expect(overlay.locator('.tutorial-topic')).toHaveText('Fichas de personagem');
  await expect(overlay.getByRole('heading')).toHaveText('Personagens');
});

test('help opens a single topic, with the keyboard, over the panel it needs', async ({ hostedTable: { gm } }) => {
  await expect(tutorial(gm)).toHaveCount(0);
  await (await openHelp(gm)).getByRole('button', { name: /^Chat e dados/ }).click();
  const overlay = tutorial(gm);
  await expect(overlay.getByRole('heading')).toHaveText('Rolagem rápida');
  await expect(overlay.locator('.tutorial-count')).toHaveText('1 de 2');
  await gm.page.keyboard.press('ArrowRight');
  await expect(overlay.getByRole('heading')).toHaveText('Mensagens e fórmulas');
  await gm.page.keyboard.press('ArrowLeft');
  await expect(overlay.getByRole('heading')).toHaveText('Rolagem rápida');
  await overlay.getByRole('button', { name: 'Ver tópicos' }).click();
  const help = gm.page.getByRole('dialog', { name: 'Ajuda e tutorial' });
  await help.getByRole('button', { name: /^Compêndio/ }).click();
  await expect(overlay.getByRole('heading')).toHaveText('Biblioteca');
  await expect(gm.page.locator('#tool-catalog')).toHaveAttribute('aria-pressed', 'true');
  await gm.page.keyboard.press('Escape');
  await expect(overlay).toHaveCount(0);
  await expect(gm.page.locator('#tool-sheets')).toHaveAttribute('aria-pressed', 'true');
});

/** Abre cada guia avançado pela ajuda, percorre e devolve os passos sem alvo na tela. */
async function walkGuides(person: Person, shot?: string): Promise<string[]> {
  const missing: string[] = [];
  let count = 1;
  for (let index = 0; index < count; index++) {
    const help = await openHelp(person);
    await help.getByRole('button', { name: 'Guias avançados' }).click();
    const guides = help.locator('.help-topics button');
    count = await guides.count();
    if (index === count - 1 && shot && process.env['E2E_SCREENSHOTS'] === '1') await person.page.screenshot({ path: shot });
    await guides.nth(index).click();
    missing.push(...await walk(person));
  }
  expect(count).toBeGreaterThan(0);
  const help = await openHelp(person);
  await help.getByRole('button', { name: 'Guias avançados' }).click();
  await expect(help.locator('.help-done')).toHaveCount(count);
  await person.page.keyboard.press('Escape');
  return missing;
}

test('every advanced guide of the GM points to something on the table and leaves it as it was', async ({ hostedTable: { gm } }, info) => {
  test.setTimeout(180_000);
  await createMap(gm, 'Caverna');
  const section = gm.page.getByRole('region', { name: 'Tabelas aleatórias' });
  await openTool(gm, 'Encontros');
  await expect(section).toHaveClass(/collapsed/);
  // Só a faixa de turnos falta: não há combate.
  expect(await walkGuides(gm, info.outputPath('guides.png'))).toEqual(['A faixa de turnos', 'Eventos na iniciativa', 'Regras e automação']);
  await expect(gm.page.locator('#tool-encounters')).toHaveAttribute('aria-pressed', 'true');
  await expect(section).toHaveClass(/collapsed/);
});

test('a guide opens the collapsed section it needs, and lists details and shortcuts', async ({ hostedTable: { gm } }, info) => {
  await createMap(gm, 'Caverna');
  const help = await openHelp(gm);
  await help.getByRole('button', { name: 'Guias avançados' }).click();
  await help.getByRole('button', { name: /^Tabelas aleatórias/ }).click();
  const overlay = tutorial(gm);
  await expect(gm.page.getByRole('region', { name: 'Tabelas aleatórias', includeHidden: true })).toHaveClass(/open/);
  await expect(overlay.locator('.tutorial-tips li')).toHaveCount(2);
  await expect(overlay.locator('.tutorial-card')).toHaveAttribute('aria-busy', 'false');
  // O destaque chega à seção aberta e a cobre inteira (com a folga de 6 px, até a borda do painel).
  const region = gm.page.getByRole('region', { name: 'Tabelas aleatórias', includeHidden: true });
  await expect.poll(async () => {
    const [light, target] = [await overlay.locator('.tutorial-spotlight').boundingBox(), await region.boundingBox()];
    return light && target ? Math.abs(light.y - (target.y - 6)) : Infinity;
  }).toBeLessThan(2);
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('section.png') });
  await gm.page.keyboard.press('Escape');
  await (await openHelp(gm)).getByRole('button', { name: /^Mouse e teclado/ }).click();
  await expect(overlay.locator('.tutorial-keys kbd').first()).toHaveText('W A S D');
  await expect(overlay.locator('.tutorial-card')).toHaveAttribute('aria-busy', 'false');
  await expect.poll(async () => (await overlay.locator('.tutorial-spotlight').boundingBox())?.x ?? 0).toBeGreaterThan(200);
  if (process.env['E2E_SCREENSHOTS'] === '1') await gm.page.screenshot({ path: info.outputPath('keys.png') });
});

test('players and the lobby have advanced guides of their own', async ({ open, hostedTable: { gm, port } }) => {
  test.setTimeout(150_000);
  await createMap(gm, 'Caverna');
  const player = await open('Ana');
  expect(await walkGuides(player)).toEqual([]);
  await joinTable(player, port);
  await expect(player.page.locator('.map')).toBeVisible();
  expect(await walkGuides(player)).toEqual(['Economia do turno']);
});
