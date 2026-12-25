import type { VttApi } from '../src/shared/ipc';
import { expect, test } from './support/app';
import { createMap, openHud, placeMonster, stateOf, tokenOf } from './support/map';

test('NPC spellbook shows catalog details, casts at the block level and syncs uses', async ({ table: { gm, player } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token) throw new Error('Missing NPC');
  await expect.poll(() => tokenOf(player, 'Mago')).toBeDefined();
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  const row = book.locator('.tidy-table-row-container').filter({ has: gm.page.locator('.cell-name', { hasText: /^Fireball$/ }) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('2/2');
  await expect(row.locator('[data-tidy-column-key="roll"]')).toContainText('CD 14');
  await expect(book.locator('.spellbook-footer')).toContainText('14');
  await row.getByRole('button', { name: 'Fixar Fireball', exact: true }).click();
  const pin = book.locator('.sheet-pin').filter({ has: gm.page.getByRole('button', { name: 'Fireball', exact: true }) });
  await expect(pin).toContainText('2/2');
  await gm.page.screenshot({ path: testInfo.outputPath('npc-spellbook.png') });
  await row.getByRole('button', { name: /^Fireball/ }).click();
  await expect(row.locator('[data-tidy-sheet-part="item-summary"]')).toContainText('Fire damage');
  await row.getByRole('button', { name: 'Menu da magia: Fireball', exact: true }).click();
  await gm.page.getByText('Ver detalhes', { exact: true }).click();
  const details = gm.page.getByRole('dialog', { name: 'Fireball', exact: true });
  await expect(details).toBeVisible();
  await expect(details.locator('.tidy-spell-header .subtitle')).toHaveText('3º círculo · Evocação (conjurada no 4º círculo)');
  await expect(details.locator('.school .tidy-item-school-icon')).toBeVisible();
  await expect(details.locator('.spell-classes')).toContainText('Wizard');
  await expect(details.locator('.tidy-spell-publication')).toHaveText('SRD 5.2.1');
  await expect(details.getByRole('button',{name:'Clonar para homebrew',exact:true})).toBeVisible();
  await expect(details.getByRole('button',{name:'Organizar referência',exact:true})).toBeVisible();
  await expect(details.getByLabel('Usos da magia')).toContainText('2/2');
  await expect(details.locator('.spell-method-text')).toHaveText('Usos limitados');
  await expect(details.getByRole('region',{name:'Ataque / Dano',exact:true})).toContainText('9d6 Fogo');
  await details.screenshot({path:testInfo.outputPath('npc-spell-reference.png')});
  await details.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await expect(details.getByRole('region',{name:'Detalhes da magia',exact:true})).toContainText('4º círculo');
  await details.screenshot({path:testInfo.outputPath('npc-spell-details-dark.png')});
  await details.getByRole('tab',{name:/^Atividades/}).click();
  await details.screenshot({path:testInfo.outputPath('npc-spell-activities-dark.png')});
  await details.getByRole('button', { name: 'Fechar ficha' }).click();
  await row.getByRole('button', { name: /Opções de conjuração: Fireball/ }).click();
  const casting = gm.page.getByRole('dialog', { name: 'Fireball', exact: true });
  await expect(casting).toContainText('2/2');
  await casting.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(row).toContainText('2/2');
  await row.getByRole('button', { name: /Opções de conjuração: Fireball/ }).click();
  await casting.getByRole('checkbox', { name: /Aguardar reações/ }).check();
  await casting.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.uses.spent['spell_fireball']).toBe(1);
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.uses.spent['spell_fireball']).toBe(1);
  await expect(row).toContainText('1/2');
  await expect(pin).toContainText('1/2');
  const cast = (await stateOf(gm)).chat.findLast(entry => entry.kind === 'spell_cast');
  expect(cast).toMatchObject({ kind: 'spell_cast', tokenId: token.id, effect: { saveDc: 14 } });
  await pin.getByRole('button', { name: 'Conjurar fixada: Fireball' }).click();
  await casting.getByRole('checkbox', { name: /Aguardar reações/ }).check();
  await casting.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect(row).toContainText('0/2');
  await expect(pin).toContainText('0/2');
  await book.getByRole('button', { name: 'Pode conjurar', exact: true }).click();
  await expect(row).toHaveCount(0);
  await book.getByRole('button', { name: 'Pode conjurar', exact: true }).click();
  await row.getByRole('button', { name: 'Recuperar uso: Fireball' }).click();
  await expect(row).toContainText('1/2');
  await row.getByRole('button', { name: 'Recuperar uso: Fireball' }).click();
  await expect(row).toContainText('2/2');
});
test('NPC spellbook rejects incapacitated owners and manages concentration', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await player.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token) throw new Error('Missing NPC');
  await expect.poll(() => tokenOf(player, 'Mago')).toBeDefined();
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  await book.getByRole('button', { name: /Opções de conjuração: Invisibility/ }).click();
  const invisibleCast = gm.page.getByRole('dialog', { name: 'Invisibility', exact: true });
  await invisibleCast.getByRole('checkbox', { name: /Aguardar reações/ }).check();
  await invisibleCast.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect(book.locator('.npc-active-concentration')).toContainText('Invisibility');
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.concentration?.spellId).toBe('invisibility');
  await book.getByRole('button', { name: 'Teste de concentração', exact: true }).click();
  const concentration = gm.page.getByRole('dialog', { name: 'Teste de concentração' });
  await concentration.getByRole('button', { name: 'Rolar salvaguarda' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(entry => entry.kind === 'concentration_save')?.kind).toBe('concentration_save');
  if ((await stateOf(gm)).tokens[token.id]?.concentration) await book.getByRole('button', { name: /Encerrar concentra/ }).click();
  await expect(book.locator('.npc-active-concentration')).toHaveCount(0);
  const added = await gm.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'condition.add', data: { target: { tokenId }, condition: 'stunned' },
  }), token.id);
  expect(added).toMatchObject({ ok: true, value: { status: 'applied' } });
  await (await openHud(player, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const playerSheet = player.page.getByRole('dialog', { name: 'Mago', exact: true });
  await playerSheet.locator('button[data-tab="spellbook"]').click();
  const playerBook = playerSheet.locator('.tidy-tab[data-tab="spellbook"]');
  await expect(playerBook.getByText(/conjurar: Incapacitado/)).toBeVisible();
  await expect(playerBook.getByRole('button', { name: /Opções de conjuração: Fireball/ })).toHaveCount(0);
  const before = (await stateOf(gm)).tokens[token.id]?.uses.spent;
  const result = await player.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'monster.cast', data: { tokenId, spellId: 'fireball' },
  }), token.id);
  expect(result).toMatchObject({ ok: true, value: { status: 'rejected' } });
  expect((await stateOf(gm)).tokens[token.id]?.uses.spent).toEqual(before);
});

test('NPC spellbook edits uses and adds catalog spells to a variant', async ({ table: { gm, player } }, testInfo) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token) throw new Error('Missing NPC');
  await expect.poll(() => tokenOf(player, 'Mago')).toBeDefined();
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.getByTitle(/Alternar para Modo Edi/).click();
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  await book.getByRole('button', { name: 'Editar Fireball', exact: true }).click();
  await book.getByRole('spinbutton', { name: 'Quantidade de usos: Fireball' }).fill('3');
  await sheet.locator('button[data-tab="statblock"]').click();
  await sheet.locator('button[data-tab="spellbook"]').click();
  await expect(book.getByRole('spinbutton', { name: 'Quantidade de usos: Fireball' })).toHaveCount(0);
  await book.getByRole('button', { name: 'Editar Fireball', exact: true }).click();
  await expect(book.getByRole('spinbutton', { name: 'Quantidade de usos: Fireball' })).toHaveValue('3');
  await book.getByRole('button', { name: 'Duplicar Fireball', exact: true }).click();
  await book.getByRole('button', { name: 'Adicionar magia: Spellcasting', exact: true }).click();
  const catalog = gm.page.getByRole('dialog', { name: /Comp.ndio de magias/ });
  await catalog.getByRole('searchbox').fill('Cure Wounds');
  await catalog.getByRole('button', { name: 'Cure Wounds', exact: true }).click();
  await catalog.getByRole('button', { name: 'Adicionar ao bloco' }).click();
  await expect(book.getByRole('button', { name: 'Editar Cure Wounds' })).toBeVisible();
  await gm.page.screenshot({ path: testInfo.outputPath('npc-spellbook-editor.png') });
  await sheet.getByRole('button', { name: 'Salvar variante', exact: true }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Salvar variante' }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.monsterId).not.toBe(token.monsterId);
  const monsterId = (await stateOf(gm)).tokens[token.id]?.monsterId;
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.monsterId).toBe(monsterId);
  const variant = await gm.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.monsterBlock(id), monsterId ?? '');
  expect(variant).toMatchObject({ ok: true, value: { creature: { actions: expect.arrayContaining([
    expect.objectContaining({ kind: 'spellcasting', spells: expect.arrayContaining([
      expect.objectContaining({ spellId: 'fireball', uses: { per: 'day', count: 3 } }),
      expect.objectContaining({ spellId: 'cure_wounds', uses: 'at_will' }),
    ]) }),
    expect.objectContaining({ kind: 'text', casts: expect.objectContaining({ spells: expect.arrayContaining([expect.objectContaining({ spellId: 'fireball' })]) }) }),
  ]) } } });
});
test('NPC spellbook settings honor row order and shared reference section assignment', async ({ hostedTable: { gm } }) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago' });
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  const row = book.locator('.tidy-table-row-container').filter({ has: gm.page.locator('.cell-name', { hasText: /^Fireball$/ }) });
  await book.getByRole('button', { name: 'Configurar aba', exact: true }).click();
  const settings = gm.page.getByRole('dialog', { name: 'Configurar aba' });
  await expect(settings.locator('[data-section-key="uses"]')).toBeVisible();
  const actions = settings.locator('.sortable-listbox').filter({ has: gm.page.locator('[data-section-key="pin"]') });
  await actions.locator('[data-section-key="pin"]').click();
  await actions.getByRole('button', { name: 'Mover para cima' }).click();
  await actions.getByRole('button', { name: 'Mover para cima' }).click();
  await settings.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(row.locator('[data-tidy-column-key="row-actions"] > button').first()).toHaveAttribute('aria-label', 'Fixar Fireball');
  await row.getByRole('button', { name: 'Menu da magia: Fireball' }).click();
  await gm.page.getByText('Ver detalhes', { exact: true }).click();
  const details = gm.page.getByRole('dialog', { name: 'Fireball', exact: true });
  await details.getByRole('button', { name: 'Alterar seção: Magias', exact: true }).click();
  const select = gm.page.getByRole('dialog', { name: /Escolher se/ });
  await select.getByRole('textbox', { name: /Nome da nova se/ }).fill('Ofensivas');
  await select.getByRole('button', { name: 'Salvar', exact: true }).click();
  await details.getByRole('button', { name: 'Alterar seção: Ações', exact:true }).click();
  await select.getByRole('textbox', { name: /Nome da nova se/ }).fill('Ações de magia');
  await select.getByRole('button', { name:'Salvar', exact:true }).click();
  await expect(details.getByRole('region',{name:'Seções',exact:true})).toContainText('Ações de magia');
  await details.getByRole('button', { name: 'Fechar ficha' }).click();
  await expect(book.locator('[data-tidy-section-key="custom:spell:Ofensivas"]')).toContainText('Fireball');
  await sheet.locator('button[data-tab="statblock"]').click();
  await expect(sheet.locator('.tidy-tab[data-tab="statblock"] [data-tidy-section-key="custom:spell:Ações de magia"]')).toContainText('Fireball');
});

test('multi-spell NPC action allows one spell and spends the recharge only once', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Pit Fiend', { name: 'Diabo' });
  const token = await tokenOf(gm, 'Diabo');
  if (!token) throw new Error('Missing NPC');
  await (await openHud(gm, 'Diabo')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Diabo', exact: true });
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  await book.getByRole('button', { name: /Opções de conjuração: Hellfire Spellcasting/ }).click();
  const cast = gm.page.getByRole('dialog', { name: 'Hellfire Spellcasting', exact: true });
  await cast.getByRole('combobox').nth(1).selectOption('');
  await cast.getByRole('checkbox', { name: /Aguardar reações/ }).check();
  await cast.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.filter(entry => entry.kind === 'spell_cast' && entry.tokenId === token.id).length).toBe(1);
  await expect.poll(async () => (await stateOf(player)).chat.filter(entry => entry.kind === 'spell_cast' && entry.tokenId === token.id).length).toBe(1);
  const row = book.locator('.tidy-table-row-container').filter({ has: gm.page.locator('.cell-name', { hasText: /^Hellfire Spellcasting$/ }) });
  await expect(row).toContainText('0/1');
});
test('NPC spell context commands work on the current token without editing the original block', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token) throw new Error('Missing NPC');
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  const row = book.locator('.tidy-table-row-container').filter({ has: gm.page.locator('.cell-name', { hasText: /^Fireball$/ }) });
  const menu = gm.page.getByRole('menu');
  const openMenu = async () => {
    await row.locator('.item-name').click({ button: 'right' });
    await expect(menu).toBeVisible();
  };
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Fixar em Estatísticas', exact: true }).click();
  await sheet.locator('button[data-tab="statblock"]').click();
  const statblock = sheet.locator('.tidy-tab[data-tab="statblock"]');
  await expect(statblock.locator('.sheet-pin')).toContainText('Fireball');
  await sheet.locator('button[data-tab="spellbook"]').click();
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Criar pergaminho', exact: true }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Criar pergaminho', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.npcInventory?.inventory.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ itemId: 'spell_scroll', spellId: 'fireball', variantId: 'level_3', quantity: 1 }),
  ]));
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcInventory?.inventory.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ itemId: 'spell_scroll', spellId: 'fireball' }),
  ]));
  await expect(row).toContainText('2/2');
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Editar', exact: true }).click();
  await expect(book.getByRole('spinbutton', { name: 'Quantidade de usos: Fireball' })).toBeVisible();
  await row.locator('.item-name').click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Ver detalhes' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Escolher se/ })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Ver detalhes' }).click();
  await expect(gm.page.getByRole('dialog', { name: 'Fireball', exact: true })).toBeVisible();
  await gm.page.getByRole('dialog', { name: 'Fireball', exact: true }).getByRole('button', { name: 'Fechar ficha' }).click();
  await sheet.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.monsterId).toBe(token.monsterId);
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Duplicar como ação' }).click();
  await expect(book.getByText('Fireball (cópia)', { exact: true }).first()).toBeVisible();
  await sheet.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Descartar' }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.monsterId).toBe(token.monsterId);
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Remover', exact: true }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(book.getByRole('button', { name: 'Editar Fireball', exact: true })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await gm.page.getByRole('alertdialog').getByRole('button', { name: 'Descartar' }).click();
  await expect(row).toBeVisible();
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Gastar uso sem conjurar' }).click();
  await expect(row).toContainText('1/2');
  await openMenu();
  await menu.getByRole('menuitem', { name: 'Recuperar uso' }).click();
  await expect(row).toContainText('2/2');
  const concentration = await gm.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'monster.cast', data: { tokenId, spellId: 'invisibility' },
  }), token.id);
  expect(concentration).toMatchObject({ ok: true, value: { status: 'applied' } });
  const invisible = book.locator('.tidy-table-row-container').filter({ has: gm.page.locator('.cell-name', { hasText: /^Invisibility$/ }) });
  await invisible.locator('.item-name').click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Encerrar concentração' }).click();
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.concentration).toBeNull();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.concentration).toBeNull();
});

test('NPC spellbook direct cast uses the map target and publishes the resolved effect', async ({ table: { gm, player } }) => {
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena NPC');
  await placeMonster(gm, 'Mage', { name: 'Mago', owner: 'Ana' });
  const token = await tokenOf(gm, 'Mago');
  if (!token) throw new Error('Missing NPC');
  const inserted = await gm.page.evaluate(mapId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'token.create', data: { mapId, name: 'Alvo', position: { x: 100, y: 100 }, size: 'medium', monsterId: 'goblin_warrior' },
  }), token.mapId);
  expect(inserted).toMatchObject({ ok: true, value: { status: 'applied' } });
  const target = await tokenOf(gm, 'Alvo');
  if (!target) throw new Error('Missing target');
  await gm.page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'token.target', data: { tokenIds: [id] } }), target.id);
  await (await openHud(gm, 'Mago')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Mago', exact: true });
  await sheet.locator('button[data-tab="spellbook"]').click();
  await sheet.locator('.tidy-tab[data-tab="spellbook"]').getByRole('button', { name: /Opções de conjuração: Fireball/ }).click();
  const dialog = gm.page.getByRole('dialog', { name: 'Fireball', exact: true });
  await expect(dialog.locator('.spell-cast-part')).toBeVisible();
  await dialog.getByRole('button', { name: 'Conjurar e resolver' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.some(entry => entry.kind === 'spell_damage' || entry.kind === 'save_roll')).toBe(true);
  await expect.poll(async () => (await stateOf(player)).chat.some(entry => entry.kind === 'spell_cast' && entry.tokenId === token.id)).toBe(true);
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.uses.spent['spell_fireball']).toBe(1);
});