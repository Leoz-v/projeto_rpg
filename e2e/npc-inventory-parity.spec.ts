import type { VttApi } from '../src/shared/ipc';
import type { IntentData } from '../src/shared/protocol';
import { captureStep, expect, test } from './support/app';
import { createMap, openHud, placeMonster, stateOf, tokenOf } from './support/map';

test('NPC inventory filters, pins, sections and native container drops respect the instance and owner', async ({ table: { gm, player } }) => {
  // Muitos passos: numa máquina lenta da CI, o teste inteiro passa dos 90 s padrão.
  test.setTimeout(180_000);
  await gm.page.setViewportSize({ width: 1500, height: 1000 });
  await createMap(gm, 'Arena inventário');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Vigia', owner: 'Ana' });
  const token = await tokenOf(gm, 'Vigia');
  if (!token) throw new Error('Missing NPC');
  const getInventory = async () => (await stateOf(gm)).tokens[token.id]?.npcInventory;
  const setup = async (action: IntentData<'npc.inventory'>['action']) => {
    const revision = (await getInventory())?.revision ?? 0;
    const result = await gm.page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'npc.inventory', data }), { tokenId: token.id, expectedRevision: revision, action });
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
    await expect.poll(async () => (await getInventory())?.revision).toBeGreaterThan(revision);
  };
  for (const itemId of ['dagger', 'rope', 'ring_of_protection', 'backpack', 'sack']) await setup({kind:'add',itemId,quantity:itemId === 'rope' ? 2 : 1});
  const state = await getInventory();
  if (!state) throw new Error('Missing inventory');
  const item = (id: string) => {
    const found = state.inventory.items.find(row => row.itemId === id);
    if (!found) throw new Error('Missing item: ' + id);
    return found;
  };
  const dagger = item('dagger'), rope = item('rope'), ring = item('ring_of_protection'), bag = item('backpack'), sack = item('sack');
  await setup({kind:'update',instanceId:dagger.instanceId,quantity:1,equipped:true,attuned:false});
  await setup({kind:'update',instanceId:ring.instanceId,quantity:1,equipped:false,attuned:true});
  await setup({kind:'container.open',instanceId:bag.instanceId});
  await setup({kind:'container.open',instanceId:sack.instanceId});
  const bagId = (await getInventory())?.inventory.containers?.find(row => row.shell.itemId === 'backpack')?.shell.instanceId;
  const sackId = (await getInventory())?.inventory.containers?.find(row => row.shell.itemId === 'sack')?.shell.instanceId;
  if (!bagId || !sackId) throw new Error('Missing active containers');
  await (await openHud(gm, 'Vigia')).getByRole('button', {name:'Ver bloco',exact:true}).click();
  const sheet = gm.page.getByRole('dialog',{name:'Vigia',exact:true});
  await sheet.locator('button[data-tab="inventory"]').click();
  const tab = sheet.locator('.tidy-tab[data-tab="inventory"]');
  const live = tab.locator('[data-npc-instance-inventory]');
  const row = (id: string) => live.locator('[data-item-id="' + id + '"]');
  await expect(row(rope.instanceId)).toBeVisible();
  await tab.getByRole('button',{name:'Equipados',exact:true}).click();
  await expect(row(dagger.instanceId)).toBeVisible();
  await expect(row(rope.instanceId)).toHaveCount(0);
  await expect(tab.locator('[data-tidy-section-key="inventory:npc:gear-reference"]')).toHaveCount(0);
  await tab.getByRole('button',{name:'Equipados',exact:true}).click();
  await tab.getByRole('button',{name:'Sintonizados',exact:true}).click();
  await expect(row(ring.instanceId)).toBeVisible();
  await expect(row(dagger.instanceId)).toHaveCount(0);
  await tab.getByRole('button',{name:'Sintonizados',exact:true}).click();
  await row(rope.instanceId).locator('.item-name').click({button:'right'});
  const menu = gm.page.getByRole('menu');
  await expect(menu.getByRole('menuitem',{name:/Escolher se/})).toHaveCount(0);
  await menu.getByRole('menuitem',{name:'Fixar nos favoritos'}).click();
  const pins = tab.locator('[data-tidy-sheet-part="npc-inventory-pins"]');
  await expect(pins).toContainText('Rope');
  await expect(pins.locator('.pin-counter')).toContainText('2');
  await tab.getByRole('button',{name:'Configurar itens fixados'}).click();
  await tab.getByRole('textbox',{name:'Apelido de Rope'}).fill('Corda da expedição');
  await expect(pins).toContainText('Corda da expedição');
  await tab.getByRole('button',{name:'Configurar itens fixados'}).click();
  await pins.getByRole('button',{name:'Abrir item fixado: Rope'}).click();
  const inspector = gm.page.getByRole('dialog',{name:'Rope',exact:true});
  await expect(inspector).toBeVisible();
  await inspector.getByRole('button',{name:'Fechar ficha'}).click();
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await row(rope.instanceId).getByRole('button',{name:/Escolher seção: Rope/}).click();
  const selector = gm.page.getByRole('dialog',{name:'Escolher seção'});
  await selector.getByRole('textbox',{name:'Nome da nova seção'}).fill('Suprimentos');
  await selector.getByRole('button',{name:'Salvar',exact:true}).click();
  const custom = live.locator('[data-tidy-section-key="custom:inventory:Suprimentos"]');
  await expect(custom).toContainText('Rope');
  await row(ring.instanceId).getByRole('button',{name:/Escolher seção:/}).dragTo(custom.locator('.tidy-table-header-row'));
  await expect(custom).toContainText('Ring of Protection');
  await expect(row(dagger.instanceId).locator('.item-name')).toHaveAttribute('draggable','false');
  await captureStep(gm.page, 'npc-inventory-interactions.png');
  // Rolar com o botão já apertado tira a corda do lugar, e o arraste não começa.
  await live.locator('[data-npc-drop-container="' + bagId + '"]').scrollIntoViewIfNeeded();
  await row(rope.instanceId).locator('.item-name').dragTo(live.locator('[data-npc-drop-container="' + bagId + '"]'));
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcInventory?.inventory.containers?.find(c => c.shell.instanceId === bagId)?.items).toEqual([expect.objectContaining({itemId:'rope',quantity:2})]);
  await expect(pins).toHaveCount(0);
  const insideBag = live.locator('[data-npc-drop-container="' + bagId + '"]');
  await insideBag.locator('.item-name').click();
  const storedRope = insideBag.locator('[data-npc-stored-item]');
  await expect(storedRope).toContainText('Rope');
  await storedRope.dragTo(tab.locator('[data-npc-drop-root]'));
  await expect.poll(async () => (await getInventory())?.inventory.items).toEqual(expect.arrayContaining([expect.objectContaining({itemId:'rope',quantity:2})]));
  await live.locator('[data-npc-drop-container="' + sackId + '"] .item-name').dragTo(live.locator('[data-npc-drop-container="' + bagId + '"]'));
  await expect.poll(async () => (await getInventory())?.inventory.containers?.find(c => c.shell.instanceId === sackId)?.parentId).toBe(bagId);
  await live.locator('[data-npc-drop-container="' + sackId + '"] .item-name').dragTo(tab.locator('[data-npc-drop-root]'));
  await expect.poll(async () => (await getInventory())?.inventory.containers?.find(c => c.shell.instanceId === sackId)?.parentId).toBeNull();
  expect((await stateOf(player)).tokens[token.id]?.monsterId).toBe(token.monsterId);
  await (await openHud(player,'Vigia')).getByRole('button',{name:'Ver bloco',exact:true}).click();
  const playerSheet = player.page.getByRole('dialog',{name:'Vigia',exact:true});
  await playerSheet.locator('button[data-tab="inventory"]').click();
  await expect(playerSheet.locator('[data-tidy-sheet-part="npc-inventory-pins"]')).toHaveCount(0);
  await expect(playerSheet.locator('[data-tidy-section-key="custom:inventory:Suprimentos"]')).toHaveCount(0);
});

test('NPC item identification is editable by the GM and revealed live to its owner', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Arena identificação');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Vigia', owner: 'Ana' });
  const token = await tokenOf(gm, 'Vigia');
  if (!token) throw new Error('Missing NPC');
  const result = await gm.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'npc.inventory', data: { tokenId, expectedRevision: 0, action: { kind: 'add', itemId: 'ring_of_protection', quantity: 1 } },
  }), token.id);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
  const entry = (await stateOf(gm)).tokens[token.id]?.npcInventory?.inventory.items[0];
  if (!entry) throw new Error('Missing ring');
  await (await openHud(gm, 'Vigia')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Vigia', exact: true });
  await sheet.locator('button[data-tab="inventory"]').click();
  const row = sheet.locator('[data-npc-instance-inventory] [data-item-id="' + entry.instanceId + '"]');
  await row.locator('.tidy-table-row-use-button').click();
  const gmItem = gm.page.getByRole('dialog', { name: 'Ring of Protection', exact: true });
  await expect(gmItem).toContainText('You gain a +1 bonus to Armor Class and saving throws while wearing this ring.');
  await gmItem.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await gmItem.getByLabel('Item identificado', { exact: true }).uncheck();
  await gmItem.getByLabel('Nome não identificado', { exact: true }).fill('Anel do vigia');
  await gmItem.getByLabel('Descrição não identificada', { exact: true }).fill('Uma faixa de ferro.');
  await gmItem.getByRole('button', { name: 'Salvar identificação' }).click();
  await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcInventory?.inventory.items[0]?.identification?.identified).toBe(false);
  await (await openHud(player, 'Vigia')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const playerSheet = player.page.getByRole('dialog', { name: 'Vigia', exact: true });
  await playerSheet.locator('button[data-tab="inventory"]').click();
  const playerRow = playerSheet.locator('[data-npc-instance-inventory] [data-item-id="' + entry.instanceId + '"]');
  await expect(playerRow).toContainText('Anel do vigia');
  await playerRow.locator('.tidy-table-row-use-button').click();
  const playerItem = player.page.getByRole('dialog', { name: 'Anel do vigia', exact: true });
  await expect(playerItem).toContainText('Uma faixa de ferro.');
  await expect(playerItem.getByRole('button', { name: 'Salvar identificação' })).toHaveCount(0);
  await expect(gmItem.getByRole('tab',{name:'Detalhes',exact:true})).toHaveAttribute('aria-selected','true');
  await gmItem.getByLabel('Item identificado', { exact: true }).check();
  await gmItem.getByRole('button', { name: 'Salvar identificação' }).click();
  await expect(player.page.getByRole('dialog', { name: 'Ring of Protection', exact: true })).toBeVisible();
});


test('NPC named item activity spends a material and restores its own uses on rest', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Arena atividades');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Vigia', owner: 'Ana' });
  const token = await tokenOf(gm, 'Vigia');
  if (!token) throw new Error('Missing NPC');
  const created = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'content.create', data: { content: { kind: 'item', definition: {
      id: 'homebrew_npc_medical_kit', name: 'Kit médico NPC', kind: 'gear', activation: 'carried', effects: [], contents: [], consumable: false,
      activities: [{ id: 'treat', name: 'Tratar', activation: 'carried', quantity: 0, uses: { max: 1, recovery: 'short_rest' }, costs: [{ kind: 'material', itemId: 'rope', quantity: 1 }], use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } }],
    } } },
  }));
  expect(created).toMatchObject({ ok: true, value: { status: 'applied' } });
  const draft = Object.values((await stateOf(gm)).content ?? {}).find(row => row.kind === 'item' && row.definition.id === 'homebrew_npc_medical_kit');
  if (!draft) throw new Error('Missing draft');
  const published = await gm.page.evaluate(async data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'item_definition.publish', data }), { draftId: draft.id, expectedRevision: draft.revision });
  expect(published).toMatchObject({ ok: true, value: { status: 'applied' } });
  for (const itemId of ['homebrew_npc_medical_kit', 'rope']) {
    const revision = (await stateOf(gm)).tokens[token.id]?.npcInventory?.revision ?? 0;
    const result = await gm.page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'npc.inventory', data }), { tokenId: token.id, expectedRevision: revision, action: { kind: 'add' as const, itemId, quantity: 1 } });
    expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
    await expect.poll(async () => (await stateOf(player)).tokens[token.id]?.npcInventory?.revision).toBe(revision + 1);
  }
  const instanceId = (await stateOf(gm)).tokens[token.id]?.npcInventory?.inventory.items[0]?.instanceId ?? '';
  await (await openHud(player, 'Vigia')).getByRole('button', { name: 'Ver bloco', exact: true }).click();
  const sheet = player.page.getByRole('dialog', { name: 'Vigia', exact: true });
  await sheet.locator('button[data-tab="inventory"]').click();
  await sheet.locator('[data-npc-instance-inventory] [data-item-id="' + instanceId + '"] .tidy-table-row-use-button').click();
  const item = player.page.getByRole('dialog', { name: 'Kit médico NPC', exact: true });
  await item.getByRole('tab', { name: /^Atividades/ }).click();
  const row = item.locator('[data-activity-id="use:treat"]');
  await expect(row).toContainText('1/1');
  await row.getByRole('button', { name: 'Usar Tratar' }).click();
  await expect(row.getByLabel('Custos da atividade')).toContainText('Disponíveis: 1');
  await row.getByRole('button', { name: 'Usar atividade' }).click();
  await expect(row).toContainText('0/1');
  await expect.poll(async () => (await stateOf(gm)).tokens[token.id]?.npcInventory?.inventory.items.some(entry => entry.itemId === 'rope')).toBe(false);
  const rest = await gm.page.evaluate(tokenId => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'monster.rest', data: { tokenId, kind: 'short' } }), token.id);
  expect(rest).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect(row).toContainText('1/1');
});
