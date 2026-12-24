import { readFileSync } from 'node:fs';
import type { VttApi } from '../src/shared/ipc';
import type { Intent, IntentData } from '../src/shared/protocol';
import { confirm, expect, type Person, test } from './support/app';
import { stateOf } from './support/map';

async function send(person: Person, intent: Intent): Promise<void> {
  const result = await person.page.evaluate(async (request) => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
  expect(result).toMatchObject({ ok: true, value: { status: 'applied' } });
}

test('an owner cancels a Bastion order from the group sheet without resolving it', async ({ table: { gm, player } }) => {
  await send(player, { kind: 'character.create', data: { name: 'Thorin' } });
  const character = Object.values((await stateOf(player)).characters).find(entry => entry.name === 'Thorin');
  if (!character) throw new Error('Personagem não encontrado');
  const { character: build } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as {
    character: Pick<IntentData<'character.update'>, 'baseScores' | 'steps'>;
  };
  await send(player, { kind: 'character.update', data: { characterId: character.id, baseScores: build.baseScores, steps: build.steps } });
  await send(gm, { kind: 'bastion.create', data: { characterId: character.id, name: 'Forte da Mina' } });
  const bastion = Object.values((await stateOf(gm)).bastions ?? {}).find(entry => entry.characterId === character.id);
  if (!bastion) throw new Error('Bastião não encontrado');
  await send(gm, { kind: 'bastion.build', data: { bastionId: bastion.id, expectedRevision: bastion.revision,
    name: 'Oficina', kind: 'special', size: 'roomy', hirelings: 1, defenders: 0, disabled: false, notes: '', costGp: 0, days: 0 } });
  await send(gm, { kind: 'group.create', data: { name: 'Expedição', description: '', memberIds: [character.id] } });
  const readBastion = async () => (await stateOf(gm)).bastions?.[bastion.id];

  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  const ownerSheet = player.page.getByRole('dialog', { name: 'Thorin', exact: true });
  await ownerSheet.getByRole('tab', { name: 'Bastião', exact: true }).click();
  const order = ownerSheet.getByRole('combobox', { name: 'Ordem de Oficina', exact: true });
  await ownerSheet.getByRole('button', { name: 'Abrir ficha de instalação: Oficina' }).click();
  const facilitySheet = player.page.getByRole('dialog', { name: 'Oficina', exact: true });
  await expect(facilitySheet.getByRole('region', { name: 'Instalação', exact: true })).toContainText('Ajudantes');
  await expect(facilitySheet.getByTitle('Alternar para Modo Edição')).toHaveCount(0);
  await facilitySheet.getByRole('tab', { name: /^Atividades/ }).click();
  await facilitySheet.getByRole('combobox', { name: 'Ordem de Oficina', exact: true }).selectOption('Craft');
  await facilitySheet.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await expect.poll(readBastion).toMatchObject({ revision: 3, facilities: [{ name: 'Oficina', order: 'Craft' }] });
  await expect(ownerSheet.getByRole('button', { name: 'Preparar próximo turno' })).toHaveCount(0);
  // A ficha flutuante pode cobrir a lista de grupos em janelas menores.
  await ownerSheet.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await expect(ownerSheet).toHaveCount(0);
  await player.page.getByRole('region', { name: 'Grupos' }).getByRole('button', { name: 'Expedição (1)', exact: true }).click();
  const ownerGroup = player.page.getByRole('dialog', { name: 'Expedição', exact: true });
  await ownerGroup.getByRole('tab', { name: 'Bastiões', exact: true }).click();
  const queued = ownerGroup.locator('[data-tidy-section-key="bastion-orders"] [data-item-id]');
  const purse = (await stateOf(gm)).characters[character.id]?.inventory.currency;
  expect(purse).toBeDefined();
  const menu = player.page.locator('.floating-context-menu[role="menu"]');
  const actions = menu.locator('button[role="menuitem"]:enabled');
  const expectMenuAt = async (x: number, y: number) => {
    await expect(menu).toHaveCSS('opacity', '1');
    await expect.poll(() => menu.evaluate((node, point) => {
      const rect = node.getBoundingClientRect();
      const left = Math.max(8, Math.min(point.x, window.innerWidth - rect.width - 8));
      const top = Math.max(8, Math.min(point.y, window.innerHeight - rect.height - 8));
      return Math.max(Math.abs(rect.left - left), Math.abs(rect.top - top));
    }, { x, y })).toBeLessThan(1);
  };
  await queued.scrollIntoViewIfNeeded();
  const row = await queued.evaluate(node => node.getBoundingClientRect().toJSON() as DOMRect);
  const x = Math.floor(row.left + row.width / 2);
  const y = Math.floor(row.top + row.height / 2);
  await player.page.mouse.click(x, y, { button: 'right' });
  await expectMenuAt(x, y);
  await expect(actions.first()).toBeFocused();
  await player.page.keyboard.press('ArrowUp');
  await expect(actions.last()).toBeFocused();
  await player.page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await queued.focus();
  await queued.press('Shift+F10');
  await expectMenuAt(row.left, row.bottom);
  await player.page.keyboard.press('Escape');
  await expect(queued).toBeFocused();
  await queued.press('Shift+F10');
  await player.page.getByRole('menuitem', { name: 'Cancelar ordem', exact: true }).click();
  await expect.poll(readBastion).toMatchObject({ revision: 4, turn: 0, days: 0, history: [], facilities: [{ order: null }] });
  expect((await stateOf(gm)).characters[character.id]?.inventory.currency).toEqual(purse);
  await expect(queued).toHaveCount(0);
  await ownerGroup.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await expect(ownerGroup).toHaveCount(0);
  await player.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  await ownerSheet.getByRole('tab', { name: 'Bastião', exact: true }).click();
  await expect(order).toHaveValue('');
  await order.selectOption('Craft');
  await expect.poll(readBastion).toMatchObject({ revision: 5, facilities: [{ order: 'Craft' }] });

  await gm.page.getByRole('region', { name: 'Grupos' }).getByRole('button', { name: 'Expedição (1)', exact: true }).click();
  const groupSheet = gm.page.getByRole('dialog', { name: 'Expedição', exact: true });
  await groupSheet.getByRole('tab', { name: 'Bastiões', exact: true }).click();
  await expect(groupSheet.locator('[data-tidy-section-key="bastion-orders"]').getByText('Fabricar', { exact: true })).toBeVisible();
  await groupSheet.press('Escape');
  await expect(groupSheet).toHaveCount(0);

  await gm.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  const gmSheet = gm.page.getByRole('dialog', { name: 'Thorin', exact: true });
  await gmSheet.getByRole('tab', { name: 'Bastião', exact: true }).click();
  await gmSheet.getByRole('button', { name: 'Preparar próximo turno' }).click();
  await gmSheet.getByLabel('Oficina — Fabricar').fill('As ferramentas foram preparadas.');
  await gmSheet.getByRole('button', { name: 'Resolver turno', exact: true }).click();
  await confirm(gm, 'Resolver turno', 'Resolver ordens e avançar sete dias?');
  await expect.poll(readBastion).toMatchObject({ revision: 6, turn: 1, days: 7,
    facilities: [{ name: 'Oficina', order: null }],
    history: [{ results: [{ facilityName: 'Oficina', order: 'Craft', outcome: 'As ferramentas foram preparadas.' }] }] });
  await expect(order).toHaveValue('');
});

test('GM opens and edits a native facility sheet and a reusable model', async ({ table: { gm, player } }) => {
  await send(player, {kind:'character.create',data:{name:'Helena'}});
  await expect.poll(async()=>Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Helena')).toBeDefined();
  const character = Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Helena');
  if(!character)throw new Error('Personagem não encontrado');
  const { character: build } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json','utf8')) as {character:Pick<IntentData<'character.update'>,'baseScores'|'steps'>};
  await send(player,{kind:'character.update',data:{characterId:character.id,baseScores:build.baseScores,steps:build.steps}});
  await send(gm,{kind:'bastion.create',data:{characterId:character.id,name:'Torre'}});
  await expect.poll(async()=>Object.values((await stateOf(gm)).bastions??{}).find(entry=>entry.characterId===character.id)).toBeDefined();
  const bastion=Object.values((await stateOf(gm)).bastions??{}).find(entry=>entry.characterId===character.id);
  if(!bastion)throw new Error('Bastião não encontrado');
  await send(gm,{kind:'bastion.build',data:{bastionId:bastion.id,expectedRevision:bastion.revision,name:'Biblioteca',kind:'special',size:'roomy',hirelings:1,defenders:0,disabled:false,notes:'Original',costGp:0,days:0}});
  await gm.page.getByRole('region',{name:'Personagens'}).getByRole('button',{name:'Helena',exact:true}).click();
  const actor=gm.page.getByRole('dialog',{name:'Helena',exact:true});
  await actor.getByRole('tab',{name:'Bastião',exact:true}).click();
  await actor.getByRole('button',{name:'Abrir ficha de instalação: Biblioteca'}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Biblioteca',exact:true});
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await sheet.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await sheet.getByLabel('Ajudantes',{exact:true}).fill('2');
  await sheet.getByRole('tab',{name:'Descrição',exact:true}).click();
  await sheet.getByRole('textbox',{name:'Notas',exact:true}).fill('Reformada');
  await sheet.getByRole('button',{name:'Salvar instalação',exact:true}).click();
  await expect.poll(async()=> (await stateOf(gm)).bastions?.[bastion.id]?.facilities[0]).toMatchObject({name:'Biblioteca',hirelings:2,notes:'Reformada',size:'roomy'});
  await sheet.getByRole('button',{name:'Fechar ficha',exact:true}).click();
  await actor.getByRole('button',{name:'Alternar para Modo Edição',exact:true}).click();
  await actor.getByText(/Catálogo de instalações/).click();
  await actor.getByRole('button',{name:'Novo modelo',exact:true}).click();
  const model=gm.page.getByRole('dialog',{name:'Nova instalação',exact:true});
  await model.getByRole('textbox',{name:'Nome do item'}).fill('Oficina arcana');
  const editedModel=gm.page.getByRole('dialog',{name:'Oficina arcana',exact:true});
  await editedModel.getByLabel('Custo da construção (PO)',{exact:true}).fill('250');
  await editedModel.getByRole('button',{name:'Salvar modelo',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).bastionCatalog??{}).find(entry=>entry.name==='Oficina arcana')).toMatchObject({costGp:250});
});
