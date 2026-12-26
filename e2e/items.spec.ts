import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import type { Locator } from '@playwright/test';
import type { VttApi } from '../src/shared/ipc';
import { type Intent, itemDrafts, publishedItems, type SessionState, WORLD_UNITS_PER_CELL } from '../src/shared/protocol';
import { chat, confirm, expect, joinTable, openTool, type Person, test } from './support/app';
import { createMap, placeMonster, stateOf } from './support/map';

const itemDrafts0 = (state: SessionState) => Object.values(itemDrafts(state))[0];
const publishedItem0 = (state: SessionState) => Object.values(publishedItems(state))[0];

/** Prepara a mesa pela API do preload; o que o teste confere passa pela tela. */
async function send(person: Person, intent: Intent): Promise<void> {
  const refused = await person.page.evaluate(async (i) => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.sendIntent(i);
    return result.ok ? (result.value.status === 'rejected' ? result.value.message : null) : result.error.message;
  }, intent);
  expect(refused).toBeNull();
}

/** Cria o personagem da Ana com uma ficha pronta e devolve o id. */
async function createCharacter(player: Person, fixture: string, name: string): Promise<string> {
  await send(player, { kind: 'character.create', data: { name } });
  // The IntentResult acknowledges the Host's commit, not the arrival of its
  // filtered state on this player. Wait for the actual newly created character.
  const find = async () => Object.values((await stateOf(player)).characters).find(character => character.name === name)?.id;
  await expect.poll(find).toBeDefined();
  const id = await find();
  if (!id) throw new Error('Created character missing from the player view: ' + name);
  const { character } = JSON.parse(readFileSync(`packages/rules-engine/tests/fixtures/${fixture}.json`, 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(player, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  return id;
}

/** A Bardo Lia (Bardo 6) do mestre, com token no mapa ativo. */
async function createBard(gm: Person): Promise<string> {
  await send(gm, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.values((await stateOf(gm)).characters).find((c) => c.name === 'Lia')?.id ?? '';
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/halfling-bard-6.json', 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send(gm, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Lia', position: { x: 0, y: 0 }, size: 'small', characterId: id } });
  return id;
}

async function openInventory(player: Person, name: string) {
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name }).click();
  await player.page.getByRole('tab', { name: 'Inventário' }).click();
  return player.page.locator('.tidy-tab[data-tab="inventory"]');
}

/** Native Quadrone row containers include inline host controls after the row.
 * Scope by the exact visible name rather than obsolete listitem/row roles. */
function tidyRow(scope: Locator, name: string): Locator {
  return scope.locator('.tidy-table-row-container[data-item-id]').filter({
    has: scope.page().locator('.cell-name').and(scope.page().getByText(name, { exact: true })),
  });
}

function attackRow(player: Person, name: string): Locator {
  return tidyRow(player.page.locator('.tidy-tab[data-tab="actions"] [data-tidy-section-key="attacks"]'), name);
}

/** Open the native item sheet from its inventory row, not the legacy drawer. */
async function openItemActivities(player: Person, inventory: Locator, rowName: string, itemName = rowName): Promise<Locator> {
  const row = tidyRow(inventory, rowName);
  await row.locator('button.item-name').click();
  await row.locator('[data-tidy-sheet-part="item-summary"]').getByRole('button', { name: 'Abrir ficha do item', exact: true }).click();
  const dialog = player.page.getByRole('dialog', { name: itemName, exact: true });
  await dialog.getByRole('tab').and(dialog.locator('[data-tab-id="activities"]')).click();
  return dialog.getByRole('tabpanel').and(dialog.locator('[data-tab="activities"]'));
}

test('GM reveals an unidentified inventory instance in the native item sheet', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  const identification = { identified: false, name: 'Anel antigo', description: 'Forjado em metal escuro.' };
  await send(gm, { kind: 'inventory.add', data: { characterId: id, itemId: 'ring_of_protection', identification } });
  const instanceId = (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'ring_of_protection')?.instanceId;
  expect(instanceId).toBeDefined();
  const inventory = await openInventory(player, 'Thorin');
  const unknown = tidyRow(inventory, 'Anel antigo');
  await expect(unknown).toBeVisible();
  await expect(unknown.locator('.cell-context')).toHaveText('Não identificado');
  await expect(unknown.locator('[data-tidy-item-type]')).toHaveAttribute('data-tidy-item-type','other');
  await expect(tidyRow(inventory, 'Ring of Protection')).toHaveCount(0);
  await unknown.locator('button.item-name').click();
  await unknown.getByRole('button', { name: 'Abrir ficha do item', exact: true }).first().click();
  const playerDialog = player.page.getByRole('dialog', { name: 'Anel antigo', exact: true });
  await expect(playerDialog).toContainText('Forjado em metal escuro.');
  await expect(playerDialog).not.toContainText('Ring of Protection');
  await expect(playerDialog.getByRole('button', { name: 'Salvar identificação' })).toHaveCount(0);
  const gmInventory = await openInventory(gm, 'Thorin');
  const known = tidyRow(gmInventory, 'Ring of Protection');
  await known.locator('button.item-name').click();
  await known.getByRole('button', { name: 'Abrir ficha do item', exact: true }).first().click();
  const gmDialog = gm.page.getByRole('dialog', { name: 'Ring of Protection', exact: true });
  await gmDialog.getByRole('button', { name: 'Compartilhar descrição no chat' }).click();
  await expect.poll(async () => (await stateOf(player)).chat.findLast(entry => entry.kind === 'message')).toMatchObject({ text: 'Item: Anel antigo\n\nForjado em metal escuro.' });
  await gmDialog.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await gmDialog.getByLabel('Item identificado', { exact: true }).check();
  await gmDialog.getByRole('button', { name: 'Salvar identificação', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.instanceId === instanceId)?.identification?.identified).toBe(true);
  await expect(tidyRow(inventory, 'Ring of Protection')).toBeVisible();
  await expect(player.page.getByRole('dialog', { name: 'Ring of Protection', exact: true })).toBeVisible();
  expect((await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.instanceId === instanceId)).toMatchObject({ itemId: 'ring_of_protection', quantity: 1 });
});

test('GM customizes identified inventory copy artwork and formatted prose', async ({ table: {gm, player} }, info) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(gm,{kind:'inventory.add',data:{characterId:id,itemId:'rope'}});
  const inventory = await openInventory(gm,'Thorin');
  const row = tidyRow(inventory,'Rope');
  await row.locator('button.item-name').click();
  await row.getByRole('button',{name:'Abrir ficha do item',exact:true}).first().click();
  const dialog = gm.page.getByRole('dialog',{name:'Rope',exact:true});
  await dialog.getByRole('button',{name:'Copiar nome: Rope'}).click();
  await expect.poll(async()=>gm.app.evaluate(({clipboard})=>clipboard.readText())).toBe('Rope');
  await dialog.getByRole('button',{name:'Ver peso nos detalhes'}).click();
  await expect(dialog.locator('[data-item-field="weight"]')).toBeFocused();
  await dialog.getByRole('button',{name:'Ver quantidade nos detalhes'}).click();
  await expect(dialog.getByRole('tab',{name:'Detalhes',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(dialog.getByRole('spinbutton',{name:'Quantidade',exact:true})).toBeFocused();
  await dialog.getByRole('button',{name:'Personalizar cópia'}).click();
  const file = info.outputPath('copy.png');
  const png = await gm.app.evaluate(({nativeImage})=>nativeImage.createFromBitmap(Buffer.from([255,0,0,255,0,255,0,255]),{width:2,height:1}).toPNG().toString('base64'));
  await writeFile(file,Buffer.from(png,'base64'));
  await gm.app.evaluate(({dialog},path)=>{dialog.showOpenDialog=()=>Promise.resolve({canceled:false,filePaths:[path]});},file);
  await dialog.getByRole('button',{name:'Escolher arte da cópia'}).click();
  await dialog.getByLabel('Nome da cópia').fill('Corda ilustrada');
  const description = dialog.getByLabel('Descrição da cópia');
  await description.fill('# História\nTrançada à mão.\n- Fibra escura');
  await description.evaluate((node:HTMLTextAreaElement)=>{ const start=node.value.indexOf('Trançada'); node.setSelectionRange(start,start+'Trançada'.length); });
  await dialog.locator('.tidy-copy-appearance').getByRole('toolbar',{name:'Formatação'}).getByRole('button',{name:'Negrito'}).click();
  await expect(description).toHaveValue('# História\n**Trançada** à mão.\n- Fibra escura');
  await dialog.getByRole('button',{name:'Salvar aparência'}).click();
  await expect.poll(async()=> (await stateOf(gm)).characters[id]?.inventory.items.find(entry=>entry.itemId==='rope')?.appearance?.artwork).toMatch(/^[0-9a-f]{64}$/);
  const playerInventory = await openInventory(player,'Thorin');
  const personalized = tidyRow(playerInventory,'Corda ilustrada');
  await personalized.locator('button.item-name').click();
  await expect(personalized.locator('[data-tidy-sheet-part="item-summary"] strong')).toHaveText('Trançada');
  await personalized.getByRole('button',{name:'Abrir ficha do item',exact:true}).first().click();
  const playerDialog = player.page.getByRole('dialog',{name:'Corda ilustrada',exact:true});
  await expect(playerDialog.locator('.tidy-sheet-prose strong')).toHaveText('Trançada');
  await expect(playerDialog.locator('.tidy-sheet-prose li')).toHaveText('Fibra escura');
  await expect.poll(async()=>playerDialog.locator('.item-image-container img').evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBe(2);
  await playerDialog.getByRole('button',{name:'Personalizar cópia'}).click();
  await expect(playerDialog.getByRole('button',{name:'Salvar identificação'})).toHaveCount(0);
  await playerDialog.getByLabel('Nome da cópia').fill('Corda da Ana');
  const playerFile=info.outputPath('owner-copy.png');
  const playerPng=await player.app.evaluate(({nativeImage})=>nativeImage.createFromBitmap(Buffer.from([0,0,255,255,255,0,0,255,0,255,0,255]),{width:3,height:1}).toPNG().toString('base64'));
  await writeFile(playerFile,Buffer.from(playerPng,'base64'));
  await player.app.evaluate(({dialog},path)=>{dialog.showOpenDialog=()=>Promise.resolve({canceled:false,filePaths:[path]});},playerFile);
  await playerDialog.getByRole('button',{name:'Escolher arte da cópia'}).click();
  await playerDialog.getByRole('button',{name:'Salvar aparência'}).click();
  await expect.poll(async()=> (await stateOf(gm)).characters[id]?.inventory.items.find(entry=>entry.itemId==='rope')?.appearance?.name).toBe('Corda da Ana');
  const ownerSheet = player.page.getByRole('dialog',{name:'Corda da Ana',exact:true});
  await expect.poll(async()=>ownerSheet.locator('.item-image-container img').evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBe(3);
  await expect.poll(async()=>gm.page.getByRole('dialog',{name:'Corda da Ana',exact:true}).locator('.item-image-container img').evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBe(3);
  if (process.env.E2E_CAPTURE_ITEM_SHEET === '1') {
    await ownerSheet.screenshot({path:info.outputPath('identified-copy-details.png')});
    await ownerSheet.getByRole('tab',{name:'Descrição',exact:true}).click();
    await ownerSheet.screenshot({path:info.outputPath('identified-copy-sheet.png')});
  }
});

test('native spellbook shows declared material supply and consumes it on cast', async ({ table: {gm, player} }) => {
  const characterId = await createCharacter(player, 'elf-wizard-7', 'Lia');
  const spellId = 'homebrew_candle_rite';
  await send(gm,{kind:'content.create',data:{content:{kind:'spell',definition:{
    id:spellId,name:'Rito de velas',level:1,school:'divination',castingTime:'Action',range:'Self',
    components:{verbal:true,somatic:false,material:'Duas velas'},duration:'Instantaneous',concentration:false,ritual:false,
    description:'As velas são gastas.',classes:[],resolution:[],materialRequirements:[{itemId:'candle',quantity:2,costGp:0,consumed:true}],
  }}}});
  const record = Object.values((await stateOf(gm)).content ?? {}).find(row=>row.definition.id===spellId);
  if (!record) throw new Error('Missing spell draft');
  await send(gm,{kind:'content.publish',data:{id:record.id,expectedRevision:record.revision}});
  await send(gm,{kind:'adjustment.add',data:{characterId,name:'Rito de velas',effects:[{type:'grant_spell',spellId,ability:'int',uses:'slot'}]}});
  await player.page.getByRole('region',{name:'Personagens'}).getByRole('button',{name:'Lia',exact:true}).click();
  const actor = player.page.getByRole('dialog',{name:'Lia',exact:true});
  await actor.locator('button[data-tab="spellbook"]').click();
  const spellbook = actor.locator('.tidy-tab[data-tab="spellbook"]');
  await spellbook.getByRole('button',{name:'Opções de conjuração: Rito de velas',exact:true}).click();
  const cast=player.page.getByRole('dialog',{name:'Rito de velas',exact:true});
  await expect(cast.getByRole('region',{name:'Suprimentos materiais'})).toContainText('0/2');
  await expect(cast.getByRole('button',{name:'Conjurar',exact:true})).toBeDisabled();
  await send(gm,{kind:'inventory.add',data:{characterId,itemId:'candle',quantity:3}});
  await expect(cast.getByRole('region',{name:'Suprimentos materiais'})).toContainText('3/2');
  await cast.getByLabel('Como conjurar').selectOption('slot-1');
  await cast.getByRole('button',{name:'Conjurar',exact:true}).click();
  await expect.poll(async()=> (await stateOf(gm)).characters[characterId]?.inventory.items.find(item=>item.itemId==='candle')?.quantity).toBe(1);
  expect((await stateOf(gm)).characters[characterId]?.spellSlotsSpent.byLevel[1]).toBe(1);
});

test('imported spell timing is consistent in spellbook filters and Actions', async ({ table: {gm, player} }) => {
  const characterId = await createCharacter(player, 'elf-wizard-7', 'Lia');
  const cases = [
    ['action', '1 action', 'Ação'],
    ['bonus', '1 bonus action (after hitting)', 'Ação bônus'],
    ['reaction', '1 reaction (when hit (by a spell), or falling)', 'Reação'],
  ] as const;
  for (const [kind, castingTime] of cases) {
    const spellId = 'homebrew_timing_' + kind;
    await send(gm, {kind:'content.create',data:{content:{kind:'spell',definition:{
      id:spellId,name:'Tempo ' + kind,level:1,school:'divination',castingTime,range:'Self',
      components:{verbal:true,somatic:false},duration:'Instantaneous',concentration:false,ritual:false,
      description:'Original condition text.',classes:[],resolution:[],
    }}}});
    const record = Object.values((await stateOf(gm)).content ?? {}).find(row => row.definition.id===spellId);
    if (!record) throw new Error('Missing spell draft: ' + spellId);
    await send(gm,{kind:'content.publish',data:{id:record.id,expectedRevision:record.revision}});
    await send(gm,{kind:'adjustment.add',data:{characterId,name:'Tempo ' + kind,effects:[{type:'grant_spell',spellId,ability:'int',uses:'at_will'}]}});
  }
  await player.page.getByRole('region',{name:'Personagens'}).getByRole('button',{name:'Lia',exact:true}).click();
  const sheet = player.page.getByRole('dialog',{name:'Lia',exact:true});
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  const filters = book.getByRole('group',{name:'Filtrar tipo de magia'});
  for (const [kind,,label] of cases) {
    await filters.getByRole('button',{name:label,exact:true}).click();
    for (const [other] of cases) {
      const row = book.locator('[data-item-id="homebrew_timing_' + other + '"]');
      if (kind === other) await expect(row).toBeVisible();
      else await expect(row).toHaveCount(0);
    }
    await filters.getByRole('button',{name:'Todas',exact:true}).click();
  }
  await expect(book.getByLabel('Reação (when hit (by a spell), or falling)',{exact:true})).toBeVisible();
  await sheet.locator('button[data-tab="actions"]').click();
  const actions = sheet.locator('.tidy-tab[data-tab="actions"]');
  for (const [kind] of cases) {
    await expect(actions.locator('[data-tidy-section-key="spell:activation:' + kind + '"] [data-item-id="homebrew_timing_' + kind + '"]')).toBeVisible();
  }
});

test('GM edits a published spell from the character reference, while the player cannot', async ({table:{gm,player}}) => {
  const characterId=await createCharacter(player,'elf-wizard-7','Lia');
  const spellId='homebrew_reference_edit';
  await send(gm,{kind:'content.create',data:{content:{kind:'spell',definition:{
    id:spellId,name:'Rito editável',level:1,school:'divination',castingTime:'1 action',range:'60 ft',
    components:{verbal:true,somatic:false},duration:'Instantaneous',concentration:false,ritual:false,
    description:'Original.',chatDescription:'**Mensagem curta.**',classes:[],resolution:[],
  }}}});
  const record=Object.values((await stateOf(gm)).content??{}).find(row=>row.definition.id===spellId);
  if(!record)throw new Error('Missing spell draft');
  await send(gm,{kind:'content.publish',data:{id:record.id,expectedRevision:record.revision}});
  await send(gm,{kind:'adjustment.add',data:{characterId,name:'Rito editável',effects:[{type:'grant_spell',spellId,ability:'int',uses:'at_will'}]}});
  const open=async(person:Person,name:string)=>{
    await person.page.getByRole('region',{name:'Personagens'}).getByRole('button',{name:'Lia',exact:true}).click();
    const sheet=person.page.getByRole('dialog',{name:'Lia',exact:true});
    await sheet.locator('button[data-tab="spellbook"]').click();
    await sheet.getByRole('button',{name:'Menu da magia: '+name,exact:true}).click();
    await person.page.getByRole('menuitem',{name:'Ver detalhes',exact:true}).click();
    return person.page.getByRole('dialog',{name,exact:true});
  };
  const playerRef=await open(player,'Rito editável');
  await expect(playerRef.getByRole('button',{name:'Ações da definição da magia',exact:true})).toHaveCount(0);
  const short=playerRef.getByRole('region',{name:'Seção: Descrição de Chat',exact:true});
  await short.getByRole('button',{name:'Descrição de Chat',exact:true}).click();
  await expect(short.locator('strong')).toHaveText('Mensagem curta.');
  await expect(playerRef.getByRole('region',{name:'Seção: Descrição',exact:true})).toContainText('Original.');
  const gmRef=await open(gm,'Rito editável');
  await gmRef.getByRole('button',{name:'Ações da definição da magia',exact:true}).click();
  await gm.page.getByRole('menuitem',{name:'Editar entrada',exact:true}).click();
  const edit=gm.page.getByRole('region',{name:'Editar magia',exact:true});
  await expect(edit.getByLabel('Alcance — quantidade',{exact:true})).toBeEnabled();
  await edit.getByLabel('Alcance — quantidade',{exact:true}).fill('90');
  await edit.getByRole('button',{name:'Salvar',exact:true}).click();
  await confirm(gm,'Salvar','Salvar a mudança no conteúdo publicado?');
  await expect.poll(async()=>(await stateOf(gm)).content?.[record.id]?.definition).toMatchObject({range:'90 ft'});
  await expect(playerRef).toContainText('90 ft');
});

test('GM directly edits an SRD spell and clones its effective definition without replacing the original grant', async ({hostedTable:{gm}}) => {
  const characterId=await createCharacter(gm,'elf-wizard-7','Lia');
  await gm.page.getByRole('region',{name:'Personagens'}).getByRole('button',{name:'Lia',exact:true}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Lia',exact:true});
  await sheet.locator('button[data-tab="spellbook"]').click();
  await sheet.getByRole('button',{name:'Menu da magia: Fire Bolt',exact:true}).click();
  await gm.page.getByRole('menuitem',{name:'Ver detalhes',exact:true}).click();
  const ref=gm.page.getByRole('dialog',{name:'Fire Bolt',exact:true});
  await ref.getByRole('button',{name:'Ações da definição da magia',exact:true}).click();
  await gm.page.getByRole('menuitem',{name:'Editar entrada',exact:true}).click();
  let edit=gm.page.getByRole('region',{name:'Editar magia',exact:true});
  await expect(edit.getByLabel('Alcance — quantidade',{exact:true})).toBeEnabled();
  await edit.getByLabel('Alcance — quantidade',{exact:true}).fill('75');
  await edit.getByRole('button',{name:'Salvar',exact:true}).click();
  await confirm(gm,'Salvar','Salvar a mudança no conteúdo publicado?');
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{}).find(row=>row.kind==='spell'&&row.definition.id==='fire_bolt')).toMatchObject({
    status:'published',origin:{kind:'srd'},definition:{id:'fire_bolt',range:'75 feet'},
  });
  await expect(edit.getByLabel('Alcance — quantidade',{exact:true})).toHaveValue('75');
  await gm.page.getByRole('dialog',{name:'Fire Bolt',exact:true}).filter({has:edit}).getByRole('button',{name:'Fechar ficha',exact:true}).click();
  await ref.getByRole('button',{name:'Ações da definição da magia',exact:true}).click();
  await gm.page.getByRole('menuitem',{name:'Clonar para homebrew',exact:true}).click();
  await confirm(gm,'Clonar','Clonar a entrada para homebrew?');
  edit=gm.page.getByRole('region',{name:'Editar magia',exact:true});
  await expect(edit.getByLabel('Alcance — quantidade',{exact:true})).toHaveValue('75');
  await edit.getByLabel('Alcance — quantidade',{exact:true}).fill('85');
  await edit.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{}).find(row=>row.kind==='spell'&&row.definition.name==='Fire Bolt (cópia)')).toMatchObject({
    status:'draft',definition:{range:'85 feet'},
  });
  const actor=await gm.page.evaluate(id=>(window as unknown as {vtt:VttApi}).vtt.characterSheet(id),characterId);
  expect(actor.ok&&actor.value.spellDetails?.fire_bolt?.range).toBe('75 feet');
});

test('GM overrides training in the item sheet and the Host changes the actual attack', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'longsword' } });
  const inventory = await openInventory(player, 'Thorin');
  const sword = tidyRow(inventory, 'Longsword');
  await sword.getByRole('checkbox', { name: 'equipado', exact: true }).click();
  const instanceId = (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'longsword')?.instanceId;
  if (!instanceId) throw new Error('Missing sword');
  const attack = async () => {
    const result = await player.page.evaluate(characterId => (window as unknown as { vtt: VttApi }).vtt.characterSheet(characterId), id);
    return result.ok ? result.value.sheet?.attacks.find(row => row.instanceId === instanceId) : undefined;
  };
  await expect.poll(attack).toMatchObject({ proficient: true });
  const before = await attack();
  if (!before) throw new Error('Missing attack');
  await sword.locator('button.item-name').click();
  await sword.getByRole('button', { name: 'Abrir ficha do item', exact: true }).first().click();
  const playerDialog = player.page.getByRole('dialog', { name: 'Longsword', exact: true });
  await playerDialog.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await expect(playerDialog.getByLabel('Treinamento nesta instância')).toHaveCount(0);
  const gmInventory = await openInventory(gm, 'Thorin');
  const gmSword = tidyRow(gmInventory, 'Longsword');
  await gmSword.locator('button.item-name').click();
  await gmSword.getByRole('button', { name: 'Abrir ficha do item', exact: true }).first().click();
  const gmDialog = gm.page.getByRole('dialog', { name: 'Longsword', exact: true });
  await gmDialog.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await gmDialog.getByLabel('Treinamento nesta instância').selectOption('untrained');
  await expect.poll(attack).toMatchObject({ proficient: false, mastery: { available: false }, attack: { total: before.attack.total - 3 } });
  await gmDialog.getByLabel('Treinamento nesta instância').selectOption('inherit');
  await expect.poll(attack).toMatchObject({ proficient: true, attack: { total: before.attack.total } });
});

test('native tool sheet applies a GM proficiency override and rolls the exact copy', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'thieves_tools' } });
  const name = "Thieves' Tools";
  const gmInventory = await openInventory(gm, 'Thorin');
  const gmRow = tidyRow(gmInventory, name);
  await gmRow.locator('button.item-name').click();
  await gmRow.getByRole('button', { name: 'Abrir ficha do item', exact: true }).first().click();
  const gmDialog = gm.page.getByRole('dialog', { name, exact: true });
  await gmDialog.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await gmDialog.getByLabel('Proficiência nesta ferramenta').selectOption('expertise');
  const instance = () => stateOf(gm).then(state => state.characters[id]?.inventory.items.find(item => item.itemId === 'thieves_tools'));
  await expect.poll(instance).toMatchObject({ toolProficiencyOverride: 'expertise' });
  const entry = await instance();
  if (!entry) throw new Error('missing tool instance');
  const inv = await openInventory(player, 'Thorin');
  const row = tidyRow(inv, name);
  await row.locator('button.item-name').click();
  await row.getByRole('button', { name: 'Abrir ficha do item', exact: true }).first().click();
  const dialog = player.page.getByRole('dialog', { name, exact: true });
  await dialog.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await expect(dialog.getByLabel('Proficiência nesta ferramenta')).toHaveCount(0);
  const check = await player.page.evaluate(async ({ id, instanceId }) => {
    const result = await (window as unknown as { vtt: VttApi }).vtt.characterSheet(id);
    return result.ok ? result.value.sheet?.toolChecks.find(check => check.instanceId === instanceId) : undefined;
  }, { id, instanceId: entry.instanceId });
  if (!check) throw new Error('missing derived tool');
  expect(check.toolProficiency).toBe('expertise');
  await dialog.getByRole('button', { name: /Testar esta ferramenta/ }).click();
  const roller = player.page.getByRole('dialog', { name: 'Teste de ' + name, exact: true });
  await roller.getByRole('button', { name: 'Rolar', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(item => item.kind === 'd20_roll')).toMatchObject({
    target: { kind: 'tool', toolId: 'thieves_tools', instanceId: entry.instanceId }, modifier: check.total,
  });
});

test('native item attack activity targets a token and the Host resolves the attack', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'longsword' } });
  const inventory = await openInventory(player, 'Thorin');
  const sword = tidyRow(inventory, 'Longsword');
  await sword.getByRole('checkbox', { name: 'equipado', exact: true }).click();
  await expect(sword.getByRole('checkbox', { name: 'equipado', exact: true })).toBeChecked();
  const activities = await openItemActivities(player, inventory, 'Longsword');
  const row = activities.locator('[data-activity-id="attack"]');
  await row.getByRole('button', { name: 'Usar Longsword', exact: true }).click();
  const panel = row.locator('[data-tidy-sheet-part="activity-use"]');
  await panel.getByLabel('Alvo dos ataques').selectOption({ label: 'Goblin' });
  await panel.getByRole('button', { name: 'Atacar', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(entry => entry.kind === 'attack_roll')).toMatchObject({
    attackerName: 'Thorin', targetName: 'Goblin', label: 'Longsword',
  });
});

test('both potion entry points heal and consume the same inventory instance', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'potion_of_healing', variantId: 'greater', quantity: 3 } });
  await send(gm, { kind: 'hp.change', data: { target: { characterId: id }, change: { kind: 'damage', amount: 30 } } });
  const instance = (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'potion_of_healing')?.instanceId;
  expect(instance).toBeDefined();
  const inventory = await openInventory(player, 'Thorin');
  const activities = await openItemActivities(player, inventory, 'Potion of Healing (greater)');
  const row = activities.locator('[data-activity-id="use"]');
  await row.getByRole('button', { name: 'Usar Usar item', exact: true }).click();
  const panel = row.locator('[data-tidy-sheet-part="activity-use"]');
  await panel.getByRole('button', { name: 'Usar item', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirmar uso', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.instanceId === instance)?.quantity).toBe(2);
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.hp.damage).toBeLessThan(30);
  const healed = 30 - ((await stateOf(gm)).characters[id]?.hp.damage ?? 30);
  expect(healed).toBeGreaterThanOrEqual(8);
  expect(healed).toBeLessThanOrEqual(20);
  await expect(chat(gm)).toContainText('usou Potion of Healing (greater)');
  await expect.poll(async () => (await stateOf(player)).characters[id]?.hp.damage).toBe(30 - healed);

  // Repõe apenas o dano para conferir a segunda entrada da interface com a mesma pilha.
  await player.page.getByRole('dialog', { name: 'Potion of Healing (greater)', exact: true }).getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await send(gm, { kind: 'hp.change', data: { target: { characterId: id }, change: { kind: 'damage', amount: healed } } });
  await expect.poll(async () => (await stateOf(player)).characters[id]?.hp.damage).toBe(30);
  const potion = tidyRow(inventory, 'Potion of Healing (greater)');
  const quantity = potion.locator('[data-tidy-sheet-part="item-summary"]');
  // A ficha do item já expandiu a linha; se necessário, abre novamente o resumo.
  if (!await quantity.isVisible()) await potion.getByRole('button', { name: 'Potion of Healing (greater)', exact: true }).click();
  await expect(quantity).toContainText('× 2');
  await potion.getByRole('button', { name: 'usar', exact: true }).click();
  await potion.getByRole('button', { name: 'Confirmar uso' }).click();
  await expect(quantity).toContainText('× 1');
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.instanceId === instance)?.quantity).toBe(1);
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.hp.damage).toBeLessThan(30);
  const inlineHealed = 30 - ((await stateOf(gm)).characters[id]?.hp.damage ?? 30);
  expect(inlineHealed).toBeGreaterThanOrEqual(8);
  expect(inlineHealed).toBeLessThanOrEqual(20);
  await expect.poll(async () => (await stateOf(player)).characters[id]?.hp.damage).toBe(30 - inlineHealed);
  await expect(chat(gm)).toContainText(`Thorin: +${inlineHealed} PV`);
});

test('native item casting activity preserves Host eligibility checks and spends only item charges', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'elf-wizard-7', 'Lia');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'wand_of_fireballs' } });
  const inventory = await openInventory(player, 'Lia');
  const activities = await openItemActivities(player, inventory, 'Wand of Fireballs');
  const row = activities.locator('[data-activity-id="spell:fireball"]');
  await row.getByRole('button', { name: 'Usar Fireball', exact: true }).click();
  const panel = row.locator('[data-tidy-sheet-part="activity-use"]');
  await expect(panel).toContainText('Cargas 7/7');
  await panel.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel).toContainText('Cargas 7/7');
  const dialog = player.page.getByRole('dialog', { name: 'Wand of Fireballs', exact: true });
  await dialog.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  const wand = tidyRow(inventory, 'Wand of Fireballs');
  await wand.getByRole('checkbox', { name: 'equipado', exact: true }).click();
  await expect(wand.getByRole('checkbox', { name: 'equipado', exact: true })).toBeChecked();
  await wand.getByRole('checkbox', { name: 'sintonizado', exact: true }).click();
  await expect(wand.getByRole('checkbox', { name: 'sintonizado', exact: true })).toBeChecked();
  // Reopen the already expanded inventory row.
  await wand.locator('[data-tidy-sheet-part="item-summary"]').getByRole('button', { name: 'Abrir ficha do item', exact: true }).click();
  await dialog.getByRole('tab').and(dialog.locator('[data-tab-id="activities"]')).click();
  await row.getByRole('button', { name: 'Usar Fireball', exact: true }).click();
  const slotsBefore = (await stateOf(gm)).characters[id]?.spellSlotsSpent;
  await panel.getByLabel('Magia de Wand of Fireballs').selectOption({ index: 2 });
  await panel.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect(panel).toContainText('Cargas 4/7');
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(entry => entry.kind === 'spell_cast')).toMatchObject({ spellId: 'fireball', characterId: id });
  expect((await stateOf(gm)).characters[id]?.spellSlotsSpent).toEqual(slotsBefore);
});

test('native scroll activity consumes its instance without spending a spell slot', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'elf-wizard-7', 'Lia');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'spell_scroll', variantId: 'level_3', spellId: 'fireball' } });
  const slotsBefore = (await stateOf(gm)).characters[id]?.spellSlotsSpent;
  const instance = (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'spell_scroll')?.instanceId;
  expect(instance).toBeDefined();
  const inventory = await openInventory(player, 'Lia');
  const activities = await openItemActivities(player, inventory, 'Spell Scroll (Level 3): Fireball', 'Spell Scroll (Level 3)');
  const row = activities.locator('[data-activity-id="scroll"]');
  await row.getByRole('button', { name: 'Usar Fireball', exact: true }).click();
  await row.locator('[data-tidy-sheet-part="activity-use"]').getByRole('button', { name: 'Ler pergaminho', exact: true }).click();
  await confirm(player, 'Ler pergaminho');
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.inventory.items.some(entry => entry.instanceId === instance)).toBe(false);
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(entry => entry.kind === 'spell_cast')).toMatchObject({ spellId: 'fireball', using: { item: 'Spell Scroll' } });
  expect((await stateOf(gm)).characters[id]?.spellSlotsSpent).toEqual(slotsBefore);
});

test('a wand: the player casts with charges, the GM resolves the damage and the dawn recharges it', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const id = await createCharacter(player, 'elf-wizard-7', 'Lia');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'wand_of_fireballs' } });
  const inventory = await openInventory(player, 'Lia');
  const wand = tidyRow(inventory, 'Wand of Fireballs');
  // Os usos ficam na coluna nativa; os controles de conjuração são abertos explicitamente.
  await wand.getByRole('button', { name: 'usar', exact: true }).click();
  const charges = wand.locator('.inventory-inline-controls .item-charges');
  await expect(charges).toContainText('Cargas 7/7');

  // Sem sintonizar nem empunhar, o Host recusa.
  await charges.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect(charges.getByRole('alert')).toBeVisible();
  const equipped = wand.getByRole('checkbox', { name: 'equipado', exact: true });
  const attuned = wand.getByRole('checkbox', { name: 'sintonizado', exact: true });
  await equipped.click();
  await expect(equipped).toBeChecked();
  await attuned.click();
  await expect(attuned).toBeChecked();
  await charges.getByLabel('Magia de Wand of Fireballs', { exact: true }).selectOption({ index: 2 });
  await charges.getByRole('button', { name: 'Conjurar', exact: true }).click();
  await expect(charges).toContainText('Cargas 4/7');
  await expect(chat(gm)).toContainText('Fireball');
  await expect(chat(gm)).toContainText('Conjurada em círculo maior (5º)');

  await openTool(gm, 'Jornada');
  await gm.page.getByRole('region', { name: 'Amanhecer' }).getByRole('button', { name: 'Amanhecer' }).click();
  await expect(chat(player)).toContainText('Amanheceu.');
  await expect(charges).toBeVisible();
  await expect(charges).not.toContainText('Cargas 4/7');
});

test('Sneak Attack: the player marks it on the sheet, and the GM gets the damage to apply', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Zombie', { name: 'Zumbi' });
  const id = await createCharacter(player, 'tiefling-rogue-5', 'Nix');
  await send(player, { kind: 'inventory.add', data: { characterId: id, itemId: 'rapier' } });
  const inventory = await openInventory(player, 'Nix');
  const rapier = tidyRow(inventory, 'Rapier').getByRole('checkbox', { name: 'equipado', exact: true });
  await rapier.click();
  await expect(rapier).toBeChecked();
  await player.page.getByRole('tab', { name: 'Ações' }).click();
  await player.page.getByLabel('Alvo dos ataques').selectOption({ label: 'Zumbi' });
  const sneak = player.page.getByRole('checkbox', { name: /Sneak Attack/ });
  // Até acertar: a caixa se desmarca a cada ataque.
  await expect(async () => {
    await sneak.check();
    await attackRow(player, 'Rapier').locator('.tidy-table-row-use-button').and(player.page.getByRole('button', { name: 'Rolar ataque: Rapier', exact: true })).click();
    await expect(sneak).not.toBeChecked();
    await expect(chat(gm)).toContainText('Sneak Attack', { timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await expect(chat(gm).getByRole('button', { name: /Aplicar/ }).first()).toBeVisible();
});

test('Rage: the player starts it, sees it on the sheet and ends it', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'orc-barbarian-5', 'Grok');
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Grok' }).click();
  const features = player.page.getByRole('region', { name: 'Características', exact: true });
  await features.getByRole('button', { name: 'Usar Rage', exact: true }).click();
  await expect(features.getByText('ativa')).toBeVisible();
  await expect(chat(gm)).toContainText('usou Rage');
  expect((await stateOf(gm)).characters[id]?.adjustments.map((a) => a.name)).toEqual(['Rage']);
  await features.getByRole('button', { name: 'Encerrar Rage' }).click();
  await expect(features.getByText('ativa')).toHaveCount(0);
  await expect(chat(gm)).toContainText('fim de Rage');
});

test('Bardic Inspiration: the Bard gives the die, the player adds it after seeing a roll', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  const fighter = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await createBard(gm);
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 0 }, size: 'medium', characterId: fighter } });

  await openTool(gm, 'Fichas');
  await gm.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Lia', exact: true }).click();
  const features = gm.page.getByRole('region', { name: 'Características', exact: true });
  await features.getByRole('button', { name: 'Usar Bardic Inspiration', exact: true }).click();
  await features.getByRole('form', { name: 'Usar Bardic Inspiration' }).getByRole('button', { name: 'Confirmar' }).click();
  await expect(chat(player)).toContainText('Thorin recebe um dado de Bardic Inspiration (1d8)');

  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin' }).click();
  await expect(player.page.getByRole('region', { name: 'Dado de inspiração' })).toContainText('1d8');
  // Skills are also available on the Attributes tab, independent of sidebar preferences.
  await player.page.getByRole('tab', { name: 'Atributos', exact: true }).click();
  const attributes = player.page.getByRole('tabpanel').and(player.page.locator('[data-tab="attributes"]'));
  await attributes.getByRole('button', { name: 'Rolar História', exact: true }).click();
  await player.page.getByRole('button', { name: 'Fechar ficha' }).click();
  await chat(player).getByRole('button', { name: 'Somar Bardic Inspiration (1d8)' }).click();
  await expect(chat(gm)).toContainText('novo total');
  await expect(chat(player).getByRole('button', { name: /Somar Bardic Inspiration/ })).toHaveCount(0);
  expect((await stateOf(gm)).characters[fighter]?.inspiration).toBeNull();
});

test('Bardic Inspiration on a missed attack: the attack waits and the player adds the die', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const fighter = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(player, { kind: 'inventory.add', data: { characterId: fighter, itemId: 'longsword' } });
  const bard = await createBard(gm);
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 0 }, size: 'medium', characterId: fighter } });
  const thorin = Object.values((await stateOf(gm)).tokens).find((t) => t.name === 'Thorin')?.id ?? '';
  await send(gm, { kind: 'feature.use', data: { characterId: bard, featureId: 'bardic_inspiration', targetTokenId: thorin } });
  // Para o ataque errar sem depender da sorte (+7 contra CA 15 acerta 65% das vezes): só o 20 natural acerta.
  await send(gm, { kind: 'adjustment.add', data: { characterId: fighter, name: 'Erra', effects: [{ type: 'flat_bonus', target: 'attack.melee', value: -20 }] } });

  const inventory = await openInventory(player, 'Thorin');
  const sword = tidyRow(inventory, 'Longsword').getByRole('checkbox', { name: 'equipado', exact: true });
  await sword.click();
  await expect(sword).toBeChecked();
  await player.page.getByRole('tab', { name: 'Ações' }).click();
  await player.page.getByLabel('Alvo dos ataques').selectOption({ label: 'Goblin' });
  const attack = attackRow(player, 'Longsword').locator('.tidy-table-row-use-button').and(player.page.getByRole('button', { name: 'Rolar ataque: Longsword', exact: true }));
  // Até errar (o 20 natural ainda acerta): no acerto o dado continua guardado.
  await expect(async () => {
    await attack.click();
    await expect.poll(async () => Object.keys((await stateOf(gm)).pendingAttacks).length, { timeout: 1500 }).toBe(1);
  }).toPass({ timeout: 30_000 });
  // O mestre também pode decidir: vê o ataque esperando com os botões.
  await expect(chat(gm).getByRole('button', { name: 'Aceitar o erro' })).toBeVisible();
  await player.page.getByRole('button', { name: 'Fechar ficha' }).click();
  await chat(player).getByRole('button', { name: 'Somar Bardic Inspiration (1d8)' }).click();
  await expect.poll(async () => Object.keys((await stateOf(gm)).pendingAttacks).length).toBe(0);
  await expect(chat(gm)).toContainText('Bardic Inspiration (Lia)');
  expect((await stateOf(gm)).characters[fighter]?.inspiration).toBeNull();
});

test('Bardic Inspiration on a failed save: the consequences wait for the player', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  const fighter = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  const bard = await createBard(gm);
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 0 }, size: 'medium', characterId: fighter } });
  const thorin = Object.values((await stateOf(gm)).tokens).find((t) => t.name === 'Thorin')?.id ?? '';
  await send(gm, { kind: 'feature.use', data: { characterId: bard, featureId: 'bardic_inspiration', targetTokenId: thorin } });
  // CD 30: falha certa, com ou sem o dado.
  await send(gm, {
    kind: 'save.force',
    data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 30, damage: [{ dice: '2d6', type: 'fire' }], onSuccess: 'half' } }, targetTokenIds: [thorin], visibility: 'public' },
  });
  await expect(chat(gm)).toContainText('Aguardando Thorin decidir se usa a inspiração');
  expect(Object.keys((await stateOf(gm)).proposals)).toEqual([]);
  await chat(player).getByRole('button', { name: 'Somar Bardic Inspiration (1d8)' }).click();
  await expect(chat(gm)).toContainText('ainda falhou');
  await expect.poll(async () => Object.keys((await stateOf(gm)).proposals).length).toBe(1);
  expect((await stateOf(gm)).characters[fighter]?.inspiration).toBeNull();
});

test('Breath Weapon: the player picks the targets on the sheet and the GM gets the damage', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const id = await createCharacter(player, 'dragonborn-paladin-6', 'Kava');
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Kava' }).click();
  const features = player.page.getByRole('region', { name: 'Características', exact: true });
  await features.getByRole('button', { name: 'Usar Breath Weapon', exact: true }).click();
  const form = features.getByRole('form', { name: 'Usar Breath Weapon' });
  await expect(form.getByRole('button', { name: 'Confirmar' })).toBeDisabled();
  await form.getByLabel('Goblin').check();
  await form.getByRole('button', { name: 'Confirmar' }).click();
  await expect(chat(gm)).toContainText('usou Breath Weapon');
  await expect.poll(async () => Object.keys((await stateOf(gm)).proposals).length).toBe(1);
  expect((await stateOf(gm)).characters[id]?.resourcesSpent['breath_weapon']).toBe(1);
});

test('Stunning Strike: the Monk punches from the sheet and uses it on the hit, from the chat', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Mosteiro');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const id = await createCharacter(player, 'dwarf-monk-6', 'Kai');
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Kai' }).click();
  await player.page.getByLabel('Alvo dos ataques').selectOption({ label: 'Goblin' });
  const unarmed = attackRow(player, 'Unarmed Strike');
  await unarmed.getByRole('button', { name: 'Unarmed Strike', exact: true }).click();
  await expect(unarmed.locator('[data-tidy-sheet-part="item-summary"]')).toContainText('1d8');
  // Até acertar.
  await expect(async () => {
    await unarmed.locator('.tidy-table-row-use-button').and(player.page.getByRole('button', { name: 'Rolar ataque: Unarmed Strike', exact: true })).click();
    await expect.poll(async () => (await stateOf(gm)).chat.findLast((e) => e.kind === 'attack_roll')?.hit, { timeout: 1500 }).toBe(true);
  }).toPass({ timeout: 30_000 });
  await player.page.getByRole('button', { name: 'Fechar ficha' }).click();
  await chat(player).getByRole('button', { name: 'Stunning Strike' }).last().click();
  await expect(chat(gm)).toContainText('usou Stunning Strike');
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.resourcesSpent['focus_points']).toBe(1);
});

test('a spell scroll: the player picks the spell when adding it and reads it', async ({ table: { gm, player } }) => {
  await createCharacter(player, 'elf-wizard-7', 'Lia');
  const inventory = await openInventory(player, 'Lia');
  await player.page.getByRole('button', { name: 'Alternar para Modo Edição', exact: true }).click();
  const drawer = inventory.getByRole('button', { name: 'Adicionar item do compêndio', exact: true });
  await drawer.click();
  await inventory.getByRole('searchbox', { name: 'Adicionar item do compêndio', exact: true }).fill('spell scroll');
  await inventory.getByRole('button', { name: 'Spell Scroll', exact: true }).click();
  await inventory.getByLabel('Variante').selectOption({ label: 'Spell Scroll (Level 3)' });
  await inventory.getByLabel('Magia').selectOption({ label: 'Fireball' });
  await inventory.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await drawer.click();
  await expect(drawer).toHaveAttribute('aria-expanded', 'false');

  const scroll = tidyRow(inventory, 'Spell Scroll (Level 3): Fireball');
  await scroll.getByRole('button', { name: 'ler', exact: true }).click();
  await expect(scroll).toHaveCount(0);
  await expect(chat(gm)).toContainText('Fireball');
  await expect(chat(gm)).toContainText('por item');
});

test('pending damage follows fog visibility across live updates and reconnect', async ({ table: { gm, player, port } }) => {
  await createMap(gm, 'Caverna');
  await placeMonster(gm, 'Goblin Warrior', { name: 'Goblin' });
  const goblin = Object.values((await stateOf(gm)).tokens).find((token) => token.name === 'Goblin');
  if (!goblin) throw new Error('Expected target');
  await send(gm, {
    kind: 'save.force',
    data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 30, damage: [{ dice: '2d6', type: 'fire' }], onSuccess: 'none' } }, targetTokenIds: [goblin.id], visibility: 'public' },
  });
  const [proposalId] = Object.keys((await stateOf(gm)).proposals);
  if (!proposalId) throw new Error('Expected damage proposal');
  const playerProposals = async () => Object.keys((await stateOf(player)).proposals);
  await expect.poll(playerProposals).toEqual([proposalId]);

  const cells = [{
    x: Math.floor(goblin.position.x / WORLD_UNITS_PER_CELL),
    y: Math.floor(goblin.position.y / WORLD_UNITS_PER_CELL),
  }];
  await send(gm, { kind: 'fog.manual.paint', data: { mapId: goblin.mapId, mode: 'cover', cells } });
  await expect.poll(playerProposals).toEqual([]);
  expect(Object.keys((await stateOf(gm)).proposals)).toEqual([proposalId]);

  await player.page.getByRole('button', { name: 'Sair da mesa' }).click();
  await expect(gm.page.getByText('(desconectado)')).toBeAttached();
  await joinTable(player, port);
  await expect.poll(playerProposals).toEqual([]);
  await send(gm, { kind: 'fog.manual.paint', data: { mapId: goblin.mapId, mode: 'reveal', cells } });
  await expect.poll(playerProposals).toEqual([proposalId]);
});

test('a damage reaction: the player sees the proposed damage against the character and halves it before the GM applies', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  const fighter = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Thorin', position: { x: 100, y: 0 }, size: 'medium', characterId: fighter } });
  const thorin = Object.values((await stateOf(gm)).tokens).find((t) => t.name === 'Thorin')?.id ?? '';
  await send(gm, { kind: 'adjustment.add', data: { characterId: fighter, name: 'Esquiva', effects: [{ type: 'damage_reaction', id: 'dodge', name: 'Esquiva', trigger: 'damage', reduce: { kind: 'halve' } }] } });
  // CD 30: falha certa.
  await send(gm, {
    kind: 'save.force',
    data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 30, damage: [{ dice: '2d6', type: 'fire' }], onSuccess: 'none' } }, targetTokenIds: [thorin], visibility: 'public' },
  });
  await expect.poll(async () => Object.keys((await stateOf(player)).proposals).length).toBe(1);
  const before = Object.values((await stateOf(gm)).proposals)[0]?.amount ?? 0;
  // O jogador reage; aplicar continua sendo só do mestre.
  await expect(chat(player).getByRole('button', { name: /Aplicar/ })).toHaveCount(0);
  await chat(player).getByRole('button', { name: 'Reação: Esquiva' }).click();
  await expect(chat(gm)).toContainText(`Thorin usou Esquiva: dano ${before} → ${Math.floor(before / 2)}`);
  await expect(chat(player).getByText('Esquiva usada neste dano.')).toBeVisible();
  await chat(gm).getByRole('button', { name: `Aplicar ${Math.floor(before / 2)}` }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[fighter]?.hp.damage).toBe(Math.floor(before / 2));
  expect((await stateOf(player)).proposals).toEqual({});
});

test('Relentless Endurance: the player drops to 0 HP and chooses to stay at 1 HP', async ({ table: { gm, player } }) => {
  const orc = await createCharacter(player, 'orc-barbarian-5', 'Grok');
  await send(gm, { kind: 'hp.change', data: { target: { characterId: orc }, change: { kind: 'damage', amount: 50 } } });
  await expect(chat(gm)).toContainText('Grok caiu a 0 PV');
  await chat(player).getByRole('button', { name: 'Usar Relentless Endurance' }).click();
  await expect(chat(gm)).toContainText('Grok usou Relentless Endurance: fica com 1 PV');
  await expect.poll(async () => (await stateOf(gm)).characters[orc]?.hp.damage).toBe(49);
  expect((await stateOf(player)).pendingZeroHp).toEqual({});
});

test('Cutting Words: the Bard cuts the damage of an enemy roll from the chat, before the GM applies', async ({ table: { gm, player } }) => {
  await createMap(gm, 'Caverna');
  const bard = await createCharacter(player, 'halfling-bard-6', 'Lia');
  const mapId = (await stateOf(gm)).activeMapId ?? '';
  await send(gm, { kind: 'token.create', data: { mapId, name: 'Lia', position: { x: 100, y: 0 }, size: 'small', characterId: bard } });
  const lia = Object.values((await stateOf(gm)).tokens).find((t) => t.name === 'Lia')?.id ?? '';
  // CD 30: falha certa; 4d6 de Fogo.
  await send(gm, {
    kind: 'save.force',
    data: { source: { custom: { name: 'Bafo', ability: 'dex', dc: 30, damage: [{ dice: '4d6', type: 'fire' }], onSuccess: 'none' } }, targetTokenIds: [lia], visibility: 'public' },
  });
  await expect.poll(async () => Object.keys((await stateOf(player)).proposals).length).toBe(1);
  const before = Object.values((await stateOf(gm)).proposals)[0]?.amount ?? 0;
  await chat(player).getByRole('button', { name: 'Cutting Words: −1d8 no dano' }).click();
  await expect(chat(gm)).toContainText('Cutting Words');
  await expect.poll(async () => (await stateOf(gm)).characters[bard]?.resourcesSpent['bardic_inspiration']).toBe(1);
  const after = Object.values((await stateOf(gm)).proposals)[0]?.amount ?? 0;
  expect(after).toBeLessThan(before);
  await expect(chat(player).getByRole('button', { name: /Cutting Words/ })).toHaveCount(0);
});

test('GM creates, edits and publishes a homebrew item through the Tidy sheet', async ({ table: { gm, player } }) => {
  await openTool(player, 'Compêndio');
  const library = player.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  const publishedPack = library.getByRole('button', { name: 'Abrir pacote: Itens publicados' });
  await expect(publishedPack).toContainText('0 entradas');
  await publishedPack.click();
  await expect(library.getByText('Nenhum item foi publicado nesta campanha.')).toBeVisible();
  await expect(player.page.getByRole('button', { name: 'Homebrew', exact: true })).toHaveCount(0);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const homebrewWin = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await homebrewWin.getByRole('button', { name: 'Criar novo', exact: true }).click();
  await homebrewWin.getByRole('group', { name: 'Tipo de conteúdo' }).getByRole('button', { name: 'Item', exact: true }).click();
  const creator = homebrewWin.getByRole('region', { name: 'Criar conteúdo homebrew' });
  await creator.getByLabel('Nome', { exact: true }).fill('Corda de teste');
  await creator.getByRole('button', { name: 'Criar rascunho' }).click();
  await homebrewWin.getByRole('button', { name: 'Catálogo', exact: true }).click();
  const catalog = homebrewWin.getByRole('region', { name: 'Itens', exact: true });
  await expect(catalog.getByText('Corda de teste', { exact: true })).toBeVisible();
  await expect(player.page.getByRole('dialog', { name: 'Homebrew', exact: true })).toHaveCount(0);
  await expect(library.getByText('Nenhum item foi publicado nesta campanha.')).toBeVisible();
  await catalog.getByRole('button', { name: 'Editar ficha: Corda de teste' }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Corda de teste', exact: true });
  await expect(sheet.getByLabel('Nome do item')).toBeVisible();
  await sheet.getByLabel('Nome do item').fill('Corda revisada');
  const edited = gm.page.getByRole('dialog', { name: 'Corda revisada', exact: true });
  await edited.getByRole('button', { name: 'Salvar', exact:true }).click();
  await expect.poll(async () => itemDrafts0(await stateOf(gm))).toMatchObject({ revision: 2, definition: { name: 'Corda revisada' } });
  await expect(edited.getByRole('button', { name: 'Salvar', exact:true })).toBeDisabled();
  await edited.getByRole('button', { name: 'Fechar ficha' }).click();
  await catalog.getByRole('button', { name: 'Publicar: Corda revisada' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedItem0(await stateOf(player))?.definition.name).toBe('Corda revisada');
  await expect(library.getByText('Corda revisada', { exact: true })).toBeVisible();
  await library.getByRole('button', { name: 'Pacotes', exact: true }).click();
  await expect(publishedPack).toContainText('1 entrada');
  await publishedPack.click();
  const result = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchItems('Corda revisada'));
  expect(result).toMatchObject({ ok: true, value: [{ name: 'Corda revisada' }] });
  await catalog.getByRole('button', { name: 'Ver ficha: Corda revisada' }).click();
  await expect(gm.page.getByRole('dialog', { name: 'Corda revisada', exact: true }).getByTitle('Alternar para Modo Edição')).toHaveCount(0);
  await gm.page.getByRole('dialog', { name: 'Corda revisada', exact: true }).getByRole('button', { name: 'Fechar ficha' }).click();
  await catalog.getByRole('button', { name: 'Revisar texto: Corda revisada' }).click();
  const published = gm.page.getByRole('dialog', { name: 'Corda revisada', exact: true });
  await expect(published.getByRole('tab',{name:'Descrição',exact:true})).toHaveAttribute('aria-selected','true');
  await published.getByLabel('Nome do item').fill('Corda final');
  const revised = gm.page.getByRole('dialog', { name: 'Corda final', exact: true });
  await revised.getByRole('button', { name: 'Salvar', exact:true }).click();
  await confirm(gm, 'Salvar');
  await expect.poll(async () => publishedItem0(await stateOf(player))).toMatchObject({ revision: 3, definition: { name: 'Corda final' } });
  await expect(revised.getByRole('button', { name: 'Salvar', exact:true })).toBeDisabled();
  await revised.getByRole('button', { name: 'Fechar ficha' }).click();
  await expect(library.getByText('Corda final', { exact: true })).toBeVisible();
  await expect(library.getByText('Corda revisada', { exact: true })).toHaveCount(0);
  const updated = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchItems('Corda final'));
  expect(updated).toMatchObject({ ok: true, value: [{ name: 'Corda final' }] });
  await catalog.getByRole('button', { name: 'Copiar para rascunho: Corda final' }).click();
  await confirm(gm, 'Copiar');
  await expect.poll(async () => itemDrafts0(await stateOf(gm))).toMatchObject({ revision: 1, definition: { name: 'Corda final' } });
  expect(itemDrafts0(await stateOf(player))).toBeUndefined();
});

test('named item activities share one item and charge the configured quantity', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(gm, { kind: 'content.create', data: { content: { kind: 'item', definition: {
    id: 'homebrew_field_kit', name: 'Kit de campo', kind: 'gear', activation: 'carried', effects: [], contents: [], consumable: false,
    activities: [
      { id: 'bandage', name: 'Curativo', time: 'action', activation: 'equipped', quantity: 2, costs: [{ kind: 'material', itemId: 'rope', quantity: 2 }, { kind: 'resource', resourceId: 'second_wind', amount: 1 }], use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } },
      { id: 'check', name: 'Revisar', time: 'bonus', activation: 'carried', quantity: 0, use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } },
    ],
  } } } });
  const draft = itemDrafts0(await stateOf(gm));
  if (!draft) throw new Error('Missing item draft');
  await send(gm, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } });
  await send(gm, { kind: 'inventory.add', data: { characterId: id, itemId: 'homebrew_field_kit', quantity: 3 } });
  await send(gm, { kind: 'inventory.add', data: { characterId: id, itemId: 'rope', quantity: 3 } });
  await send(gm, { kind: 'hp.change', data: { target: { characterId: id }, change: { kind: 'damage', amount: 20 } } });
  const inventory = await openInventory(player, 'Thorin');
  await tidyRow(inventory, 'Kit de campo').getByRole('checkbox', { name: 'equipado', exact: true }).click();
  await expect(tidyRow(inventory, 'Kit de campo').getByRole('checkbox', { name: 'equipado', exact: true })).toBeChecked();
  const activities = await openItemActivities(player, inventory, 'Kit de campo');
  const bandage = activities.locator('[data-activity-id="use:bandage"]');
  const check = activities.locator('[data-activity-id="use:check"]');
  await expect(bandage).toContainText('Curativo');
  await expect(check).toContainText('Revisar');
  await bandage.getByRole('button', { name: 'Usar Curativo' }).click();
  await expect(bandage).toContainText('Consome 2 unidade(s)');
  await expect(bandage.getByLabel('Custos da atividade')).toContainText('Rope: 2');
  await expect(bandage.getByLabel('Custos da atividade')).toContainText('Second Wind: 1');
  await bandage.getByRole('button', { name: 'Confirmar uso' }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'homebrew_field_kit')?.quantity).toBe(1);
  await expect(bandage.getByRole('button', { name: 'Usar atividade' })).toBeDisabled();
  await check.getByRole('button', { name: 'Usar Revisar' }).click();
  await check.getByRole('button', { name: 'Confirmar uso' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.filter(entry => entry.kind === 'item_used').length).toBe(2);
  expect((await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'homebrew_field_kit')?.quantity).toBe(1);
  expect((await stateOf(gm)).characters[id]?.inventory.items.find(entry => entry.itemId === 'rope')?.quantity).toBe(1);
  expect((await stateOf(gm)).characters[id]?.resourcesSpent.second_wind).toBe(1);
});


test('independent activity uses refresh after the configured rest', async ({ table: { gm, player } }) => {
  const id = await createCharacter(player, 'dwarf-fighter-5', 'Thorin');
  await send(gm, { kind: 'content.create', data: { content: { kind: 'item', definition: {
    id: 'homebrew_recovery_kit', name: 'Kit de recuperação', kind: 'gear', activation: 'carried', effects: [], contents: [], consumable: false,
    activities: [
      { id: 'restore', name: 'Restaurar', activation: 'carried', quantity: 0, uses: { max: 1, recovery: 'short_rest' }, use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } },
      { id: 'reserve', name: 'Reserva', activation: 'carried', quantity: 0, uses: { max: 2, recovery: 'dawn' }, use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } },
    ],
  } } } });
  const draft = itemDrafts0(await stateOf(gm));
  if (!draft) throw new Error('Missing item draft');
  await send(gm, { kind: 'item_definition.publish', data: { draftId: draft.id, expectedRevision: draft.revision } });
  await send(gm, { kind: 'inventory.add', data: { characterId: id, itemId: 'homebrew_recovery_kit' } });
  await send(gm, { kind: 'hp.change', data: { target: { characterId: id }, change: { kind: 'damage', amount: 10 } } });
  const inventory = await openInventory(player, 'Thorin');
  const activities = await openItemActivities(player, inventory, 'Kit de recuperação');
  const restore = activities.locator('[data-activity-id="use:restore"]');
  const reserve = activities.locator('[data-activity-id="use:reserve"]');
  await expect(restore).toContainText('1/1');
  await expect(reserve).toContainText('2/2');
  await restore.getByRole('button', { name: 'Usar Restaurar' }).click();
  await restore.getByRole('button', { name: 'Confirmar uso' }).click();
  await expect(restore).toContainText('0/1');
  await expect(restore.getByRole('button', { name: 'Usar atividade' })).toBeDisabled();
  await expect(reserve).toContainText('2/2');
  await send(gm, { kind: 'rest.start', data: { kind: 'short', characterIds: [id] } });
  await send(gm, { kind: 'rest.finish', data: {} });
  await expect(restore).toContainText('1/1');
  await expect(restore.getByRole('button', { name: 'Usar atividade' })).toBeEnabled();
});
