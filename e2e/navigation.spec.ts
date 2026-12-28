import type { Locator } from '@playwright/test';
import { chat, confirm, expect, lobbyForm, openTool, test } from './support/app';
import { canvas, createMap, openHud, placeMonster, tokenOf } from './support/map';

async function expectAnchored(trigger: Locator, side: 'above' | 'below') {
  await expect.poll(() => trigger.evaluate((button, placement) => {
    const panel = (button as HTMLButtonElement).popoverTargetElement;
    if (!panel?.matches(':popover-open') || getComputedStyle(panel).opacity !== '1') return false;
    const anchor = button.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const gap = placement === 'above' ? anchor.top - box.bottom : box.top - anchor.bottom;
    const left = Math.max(8, Math.min(anchor.right - box.width, innerWidth - box.width - 8));
    return Math.abs(gap - 8) < 1 && Math.abs(box.left - left) < 1 &&
      box.top >= 7 && box.left >= 7 && box.bottom <= innerHeight - 7 && box.right <= innerWidth - 7;
  }, side)).toBe(true);
}

test('changing lobby role keeps both drafts and exposes only the active form', async ({ open }) => {
  const person = await open('Lia');
  const { page } = person;
  await page.setViewportSize({ width: 900, height: 620 });
  const host = lobbyForm(person, 'Hospedar mesa');
  const join = lobbyForm(person, 'Entrar em mesa');
  await host.getByLabel('Nome da campanha').fill('Ruínas');
  await page.getByRole('button', { name: 'Jogador' }).click();
  await expect(host).toBeHidden();
  await join.getByLabel('Endereço do Host').fill('127.0.0.1');
  await page.getByRole('button', { name: 'Mestre' }).click();
  await expect(join).toBeHidden();
  await expect(host.getByLabel('Nome da campanha')).toHaveValue('Ruínas');
  await page.getByRole('button', { name: 'Jogador' }).click();
  await expect(join.getByLabel('Endereço do Host')).toHaveValue('127.0.0.1');
});

test('role tools, compact navigation and quick rolls preserve drafts and roll privacy', async ({ table: { gm, player } }) => {
  const navigation = player.page.getByRole('navigation', { name: 'Ferramentas da mesa' });
  await expect(navigation.getByRole('button')).toHaveText(['Fichas', 'Compêndio', 'Opções', /Sessão.*online/]);
  await gm.page.setViewportSize({ width: 900, height: 640 });
  await gm.page.getByLabel('Novo personagem').fill('Lia');
  await openTool(gm, 'Mapas');
  await gm.page.getByRole('button', { name: 'Novo mapa 2D' }).click();
  await gm.page.getByLabel('Nome do mapa').fill('Gruta');
  await openTool(gm, 'Fichas');
  await expect(gm.page.getByLabel('Novo personagem')).toHaveValue('Lia');
  await gm.page.getByRole('button', { name: 'Chat', exact: true }).click();
  const draft = chat(gm).getByLabel('Mensagem');
  await draft.fill('Antes de entrar...');
  await chat(gm).getByRole('button', { name: 'Pública' }).click();
  await chat(gm).getByRole('button', { name: 'Rolar d20 em segredo' }).click();
  await expect(chat(gm).locator('.roll.secret')).toContainText('1d20');
  await expect(chat(player)).toContainText('Fez uma rolagem secreta para o mestre.');
  await expect(chat(player).locator('.roll')).toHaveCount(0);
  await expect(draft).toHaveValue('Antes de entrar...');
  await openTool(gm, 'Mapas');
  await expect(chat(gm)).toBeHidden();
  await expect(gm.page.getByLabel('Nome do mapa')).toHaveValue('Gruta');
  await gm.page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(draft).toHaveValue('Antes de entrar...');
  await chat(gm).getByRole('button', { name: 'Secreta', exact: true }).click();
  await chat(gm).getByRole('button', { name: 'Rolar d6 em público' }).click();
  await expect(chat(player).locator('.roll')).toContainText('1d6');
  await chat(gm).getByRole('button', { name: 'Adicionar dado' }).click();
  await chat(gm).getByRole('button', { name: 'Rolar 2d8 em público' }).click();
  await expect(chat(player).locator('.roll').last()).toContainText('2d8');
});

test('desktop directory places a linked token and restores a minimized character', async ({ table: { gm, player } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await player.page.setViewportSize({ width: 1920, height: 1080 });
  await createMap(gm, 'Travessia');
  await openTool(gm, 'Fichas');
  const zoom = page.getByRole('group', { name: 'Zoom do mapa' });
  const scale = zoom.locator('output');
  const fitted = await scale.innerText();
  await zoom.getByRole('button', { name: 'Aproximar' }).click();
  await expect(scale).not.toHaveText(fitted);
  await zoom.getByRole('button', { name: 'Enquadrar mapa' }).click();
  await expect(scale).toHaveText(fitted);
  await page.getByText('Área livre', { exact: true }).click();
  await page.getByLabel('Forma da área').selectOption('cone');
  await expect(page.getByRole('button', { name: 'Posicionar', exact: true })).toBeDisabled();
  await page.getByText('Área livre', { exact: true }).click();
  const directory = page.getByRole('region', { name: 'Personagens' });
  await directory.getByLabel('Novo personagem').fill('Miranda');
  await directory.getByLabel('Jogador').selectOption({ label: player.name });
  await directory.getByRole('button', { name: 'Criar personagem' }).click();
  await page.getByRole('button', { name: 'Minimizar janela' }).click();
  const windows = page.getByRole('button', { name: 'Janelas abertas' });
  await windows.click();
  await expectAnchored(windows, 'below');
  await page.setViewportSize({ width: 1100, height: 700 });
  await expectAnchored(windows, 'below');
  // Relocate the trigger without a resize to exercise layout tracking and both edges.
  const corner = await page.addStyleTag({
    content: 'button[popovertarget="open-windows"] { position: fixed; left: 0; bottom: 0; }',
  });
  await expectAnchored(windows, 'above');
  await corner.evaluate(node => { if (node instanceof HTMLStyleElement) node.remove(); });
  await expectAnchored(windows, 'below');
  await page.setViewportSize({ width: 1600, height: 900 });
  await expectAnchored(windows, 'below');
  await page.locator('#open-windows').getByRole('button', { name: /Miranda/ }).click();
  await expect(page.locator('#open-windows')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Minimizar janela' })).toBeVisible();
  await page.getByRole('button', { name: 'Fechar janela' }).click();
  const search = directory.getByLabel('Buscar por personagem ou jogador');
  await search.fill('Bruma');
  const place = directory.getByRole('button', { name: 'Colocar token de Miranda' });
  await expect(place).toBeHidden();
  await search.fill(player.name);
  await place.click();
  await expect.poll(async () => (await tokenOf(gm, 'Miranda'))?.characterId).toBeTruthy();
  await expect(player.page.getByRole('region', { name: 'Personagens' })).toContainText('No mapa');
  const width = () => canvas(gm).evaluate((element) => element.clientWidth);
  const initial = await width();
  const divider = page.getByRole('separator', { name: 'Largura das ferramentas' });
  await divider.press('ArrowRight');
  await expect.poll(width).toBe(initial - 16);
  await divider.dblclick();
  await expect.poll(width).toBe(initial);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect.poll(width).toBeGreaterThan(initial);
  await openHud(gm, 'Miranda');
});

test('initiative remains usable with chat closed and GM edits stay private', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1600, height: 900 });
  await player.page.setViewportSize({ width: 1920, height: 1080 });
  await createMap(gm, 'Ruínas');
  await placeMonster(gm, 'Wolf', { name: 'Companheiro', owner: player.name });
  await openTool(gm, 'Encontros');
  await gm.page.getByRole('button', { name: 'Iniciar combate' }).click();
  for (const person of [gm, player]) {
    await person.page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(chat(person)).toBeHidden();
    await expect(person.page.getByRole('region', { name: 'Combate', exact: true })).toContainText('Companheiro');
  }
  await expect(player.page.getByRole('button', { name: 'Gerenciar combate' })).toHaveCount(0);
  await player.page.getByRole('button', { name: 'Encerrar meu turno' }).click();
  await expect(gm.page.getByText('rodada 2', { exact: true })).toBeVisible();
  const options = gm.page.getByRole('button', { name: 'Gerenciar combate' });
  await options.press('Enter');
  await expectAnchored(options, 'below');
  await gm.page.setViewportSize({ width: 1100, height: 700 });
  await expectAnchored(options, 'below');
  // Exato: enquanto o dado rola, o rótulo é "Iniciativa de Companheiro em andamento" e não há campo.
  const initiative = gm.page.getByLabel('Iniciativa de Companheiro', { exact: true });
  await initiative.fill('24');
  await initiative.press('Enter');
  await expect(gm.page.locator('.turn-order .initiative')).toHaveText('24');
  await initiative.press('Escape');
  await expect(initiative).toBeHidden();
  await expect(options).toBeFocused();
  await options.click();
  await expectAnchored(options, 'below');
  await gm.page.getByRole('button', { name: 'Encerrar combate' }).click();
  await confirm(gm, 'Encerrar combate');
  await expect(player.page.getByRole('region', { name: 'Combate', exact: true })).toHaveCount(0);
});

test('the desktop toolbar returns all drawer space and switches between picking and placing tokens', async ({ table: { gm, player } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await player.page.setViewportSize({ width: 1920, height: 1080 });
  await createMap(gm, 'Galeria');
  for (const person of [gm, player]) {
    const width = () => canvas(person).evaluate((element) => element.clientWidth);
    const navigation = person.page.getByRole('navigation', { name: 'Ferramentas da mesa' });
    const active = navigation.getByRole('button', { pressed: true });
    const tool = await active.getAttribute('aria-label');
    const initial = await width();
    const divider = person.page.getByRole('separator', { name: 'Largura das ferramentas' });
    await expect(divider).toHaveAttribute('aria-valuenow', '264');
    await person.page.getByRole('button', { name: 'Recolher painel' }).press('Escape');
    await expect.poll(width).toBe(initial + 264);
    const previous = navigation.getByRole('button', { name: tool ?? '', exact: true });
    await expect(previous).toBeFocused();
    await previous.press('Enter');
    await expect.poll(width).toBe(initial);
  }
  await placeMonster(gm, 'Wolf', { name: 'Névoa' });
  const picker = page.getByLabel('Selecionar token no mapa');
  await picker.selectOption({ label: 'Névoa' });
  await expect(page.getByLabel('Oculto dos jogadores')).toBeVisible();
  await expect(page.getByLabel('Nome do token')).toBeHidden();
  await page.getByRole('button', { name: 'Adicionar token', exact: true }).click();
  await expect(picker).toHaveValue('');
  await expect(page.getByLabel('Nome do token')).toBeVisible();
});

test('Opções opens matching settings windows for both roles without moving session controls', async ({ table: { gm, player } }) => {
  for (const person of [gm, player]) {
    const { page } = person;
    await page.setViewportSize({ width: 1600, height: 900 });
    const options = page.getByRole('complementary', { name: 'Opções', exact: true });
    const session = page.getByRole('complementary', { name: 'Sessão', exact: true });
    await openTool(person, 'Sessão');
    await expect(session.getByRole('region', { name: 'Jogadores' })).toBeVisible();
    for (const name of ['Dados 3D', 'Temas e regras da ficha', 'VTT', 'Carrossel de combate']) {
      await expect(session.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    await openTool(person, 'Opções');
    await options.getByRole('button', { name: 'Dados 3D', exact: true }).click();
    const dice = page.getByRole('dialog', { name: 'Dados 3D' });
    await expect(dice).toBeVisible();
    const diceSize = await dice.boundingBox();
    await dice.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(dice).toBeHidden();
    await options.getByRole('button', { name: 'Temas e regras da ficha' }).click();
    const sheets = page.getByRole('dialog', { name: /Configurações Globais Tidy 5e/ });
    await expect(sheets).toBeVisible();
    await sheets.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
    await options.getByRole('button', { name: 'VTT', exact: true }).click();
    const vtt = page.getByRole('dialog', { name: 'VTT', exact: true });
    await expect(vtt).toBeVisible();
    expect(await vtt.boundingBox()).toEqual(diceSize);
    await vtt.getByLabel('Ataques e magias').selectOption('numbers');
    await vtt.getByRole('button', { name: 'Mira de tokens', exact: true }).click();
    await vtt.getByLabel('Estilo do retículo').selectOption('crosshair2');
    await vtt.getByRole('button', { name: 'Indicadores de alvo', exact: true }).click();
    await vtt.getByLabel('Posição dos indicadores').selectOption('bottomright');
    await vtt.getByRole('button', { name: 'Sobre', exact: true }).click();
    await expect(vtt.getByRole('button', { name: 'Copiar diagnóstico' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(vtt).toBeHidden();
    await expect(options.getByRole('button', { name: 'VTT', exact: true })).toBeFocused();
    await options.getByRole('button', { name: 'Carrossel de combate', exact: true }).click();
    const carousel = page.getByRole('dialog', { name: 'Carrossel de combate' });
    await expect(carousel).toBeVisible();
    expect(await carousel.boundingBox()).toEqual(diceSize);
    await carousel.getByRole('combobox', { name: 'Posição', exact: true }).selectOption('bottom');
    await carousel.getByRole('button', { name: 'Retratos', exact: true }).click();
    await expect(carousel.getByRole('button', { name: 'Fundo do retrato…' })).toBeVisible();
    await carousel.getByRole('button', { name: 'PV e recursos' }).click();
    await expect(carousel.getByRole('textbox', { name: 'Recurso secundário', exact: true })).toBeVisible();
    await carousel.getByRole('button', { name: 'Informações e controles' }).click();
    await carousel.getByLabel('Nomes', { exact: true }).check();
    await carousel.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(carousel).toBeHidden();
    await page.setViewportSize({ width: 800, height: 640 });
    await options.getByRole('button', { name: 'Carrossel de combate' }).click();
    await carousel.getByLabel('Seção').selectOption('layout');
    await expect(carousel.getByRole('combobox', { name: 'Posição', exact: true })).toHaveValue('bottom');
    await carousel.getByRole('button', { name: 'Restaurar padrões' }).click();
    await carousel.getByRole('button', { name: 'Cancelar' }).click();
    await expect(carousel.getByRole('combobox', { name: 'Posição', exact: true })).toHaveValue('bottom');
    await carousel.getByRole('button', { name: 'Restaurar padrões' }).click();
    await carousel.getByRole('button', { name: 'Confirmar restauração' }).click();
    await expect(carousel.getByRole('combobox', { name: 'Posição', exact: true })).toHaveValue('top');
    await carousel.getByRole('button', { name: 'Fechar', exact: true }).click();
    await options.getByRole('button', { name: 'VTT', exact: true }).click();
    await vtt.getByLabel('Seção').selectOption('effects');
    await expect(vtt.getByLabel('Ataques e magias')).toHaveValue('numbers');
    await vtt.getByLabel('Seção').selectOption('aim');
    await expect(vtt.getByLabel('Estilo do retículo')).toHaveValue('crosshair2');
    await vtt.getByRole('button', { name: 'Restaurar padrões' }).click();
    await vtt.getByRole('button', { name: 'Confirmar restauração' }).click();
    await expect(vtt.getByLabel('Estilo do retículo')).toHaveValue('default');
    await vtt.getByLabel('Seção').selectOption('indicators');
    await expect(vtt.getByLabel('Posição dos indicadores')).toHaveValue('topleft');
    await vtt.getByRole('button', { name: 'Fechar', exact: true }).click();
  }
});

test('app settings windows update the live map and carousel, including contextual shortcuts', async ({ hostedTable: { gm } }) => {
  const { page } = gm;
  await page.setViewportSize({ width: 1600, height: 900 });
  await createMap(gm, 'Arena');
  await placeMonster(gm, 'Wolf', { name: 'Lobo' });
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  await openTool(gm, 'Encontros');
  await page.getByRole('button', { name: 'Iniciar combate' }).click();
  const dock = page.locator('.battle-dock');
  await expect(dock.locator('.portrait')).toHaveCount(2);
  await openTool(gm, 'Opções');
  const options = page.getByRole('complementary', { name: 'Opções', exact: true });
  const vtt = page.getByRole('dialog', { name: 'VTT', exact: true });
  const carousel = page.getByRole('dialog', { name: 'Carrossel de combate' });
  await options.getByRole('button', { name: 'VTT', exact: true }).click();
  await vtt.getByLabel('Ataques e magias').selectOption('numbers');
  await vtt.getByRole('button', { name: 'Mira de tokens' }).click();
  await vtt.getByLabel('Estilo do retículo').selectOption('crosshair2');
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: test.info().outputPath('vtt-settings.png') });
  await vtt.getByRole('button', { name: 'Fechar', exact: true }).click();
  await options.getByRole('button', { name: 'Carrossel de combate' }).click();
  await carousel.getByRole('combobox', { name: 'Posição', exact: true }).selectOption('bottom');
  await expect(dock).toHaveClass(/dock-bottom/);
  if (process.env['E2E_SCREENSHOTS'] === '1') await page.screenshot({ path: test.info().outputPath('carousel-settings.png') });
  await carousel.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.locator('.map-zoom').getByRole('button', { name: 'Efeitos no mapa' }).click();
  const effects = page.getByRole('group', { name: 'Opções dos efeitos' });
  await expect(effects.getByLabel('Ataques e magias')).toHaveValue('numbers');
  await effects.getByLabel('Ataques e magias').selectOption('off');
  await page.locator('.map-zoom').getByRole('button', { name: 'Efeitos no mapa' }).click();
  const targets = page.getByRole('toolbar', { name: 'Ferramentas do mapa' }).getByRole('button', { name: 'Alvos', exact: true });
  await targets.click();
  const mapTargeting = page.locator('.map-tool-panel').getByRole('group', { name: 'Controles de mira de tokens' });
  await expect(mapTargeting.getByLabel('Estilo do retículo')).toHaveValue('crosshair2');
  await mapTargeting.getByLabel('Estilo do retículo').selectOption('bullseye2');
  await targets.click();
  await options.getByRole('button', { name: 'VTT', exact: true }).click();
  await expect(vtt.getByLabel('Estilo do retículo')).toHaveValue('bullseye2');
  await vtt.getByRole('button', { name: 'Efeitos e som' }).click();
  await expect(vtt.getByLabel('Ataques e magias')).toHaveValue('off');
  await vtt.getByRole('button', { name: 'Fechar', exact: true }).click();
  await dock.getByRole('button', { name: 'Gerenciar combate' }).click();
  const appearance = dock.locator('details.dock-settings').filter({
    has: page.locator('summary').filter({ hasText: /^Aparência do carrossel$/ }),
  });
  await appearance.locator('summary').click();
  await expect(appearance.getByLabel('Posição')).toHaveValue('bottom');
  await appearance.getByLabel('Posição').selectOption('top');
  await expect(dock).toHaveClass(/dock-top/);
  await page.keyboard.press('Escape');
  await dock.getByRole('button', { name: 'Gerenciar combate' }).click();
  await dock.getByRole('button', { name: 'Configurações do carrossel', exact: true }).click();
  await expect(carousel.getByRole('combobox', { name: 'Posição', exact: true })).toHaveValue('top');
});
