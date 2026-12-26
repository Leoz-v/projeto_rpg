import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { confirm, expect, openTool, test } from './support/app';
import { stateOf } from './support/map';

test('the player browses the SRD by name, source and category without editing tools', async ({ table: { player } }, info) => {
  await openTool(player, 'Compêndio');
  const library = player.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  const results = library.getByRole('list', { name: 'Entradas do compêndio' });
  const search = library.getByLabel('Buscar no compêndio');
  await expect(library.getByRole('button', { name: 'Abrir pacote: Itens publicados' })).toContainText('0 entradas');
  const bestiary = library.getByRole('button', { name: 'Abrir pacote: Bestiário' });
  await bestiary.click();
  await expect(library.getByRole('heading', { name: 'Bestiário' })).toBeVisible();
  await expect(search).toBeFocused();
  await search.fill('fireball');
  await expect(library.getByText('Nenhuma entrada encontrada.')).toBeVisible();
  await library.getByRole('button', { name: 'Pacotes', exact: true }).click();
  await library.getByRole('button', { name: 'Ver todas as entradas' }).click();
  await expect(library.getByText(/Página 1 de /)).toBeVisible();
  await library.getByRole('button', { name: 'Próxima página' }).click();
  await expect(library.getByText(/Página 2 de /)).toBeVisible();
  await search.fill('fireball');
  await library.getByLabel('Categoria').selectOption('spells');
  await library.getByLabel('Fonte').selectOption('srd');
  const fireball = results.locator('.compendium-sheet-card').filter({ has: player.page.getByText('Fireball', { exact: true }) });
  await expect(fireball).toContainText('3º círculo');
  await expect(fireball.getByText('SRD', { exact: true })).toBeVisible();
  await fireball.dblclick();
  const fireballSheet = player.page.getByRole('dialog', { name: 'Fireball', exact: true });
  await expect(fireballSheet).toBeVisible();
  await expect(fireballSheet.getByRole('region',{name:'Ataque / Dano',exact:true})).toContainText('8d6 Fogo');
  expect((await fireballSheet.boundingBox())?.width).toBeLessThanOrEqual(621);
  await fireballSheet.screenshot({path:info.outputPath('compendium-spell-dark.png')});
  await fireballSheet.getByTitle('Mudar para tema claro').click();
  await expect(fireballSheet).toHaveClass(/theme-light/);
  await fireballSheet.screenshot({path:info.outputPath('compendium-spell-light.png')});
  const casting = fireballSheet.getByRole('region', { name: 'Conjuração', exact: true });
  await expect(casting).toContainText('Componentes');
  await expect(casting).toContainText('Duração');
  await expect(fireballSheet.locator('.tidy-spell-publication')).toHaveText('SRD 5.2.1');
  const identity = fireballSheet.locator('.tidy-spell-header');
  await expect(identity.locator('.subtitle')).toHaveText('3º círculo · Evocação');
  await expect(identity.locator('.school .tidy-item-school-icon')).toBeVisible();
  await expect(identity.getByRole('img', { name: 'Evocação' })).toBeVisible();
  await expect(fireballSheet.locator('.spell-classes')).toContainText('Wizard');
  await expect(fireballSheet.locator('.item-image-container [role="img"]')).toBeVisible();
  const nameRect = await identity.locator('.identity-info').boundingBox();
  const iconRect = await identity.locator('.school').boundingBox();
  expect(nameRect && iconRect && nameRect.x + nameRect.width <= iconRect.x + 1).toBe(true);
  const rangeTip = casting.getByText('Alcance', { exact: true }).locator('../..');
  await rangeTip.focus();
  await expect(rangeTip).toBeFocused();
  await expect(player.page.getByRole('tooltip')).toContainText('Alcance declarado');
  await fireballSheet.getByRole('tab', {name:'Detalhes',exact:true}).click();
  await expect(fireballSheet.getByRole('combobox',{name:'Círculo da magia'})).toBeDisabled();
  await fireballSheet.screenshot({path:info.outputPath('spell-details-read-only-light.png')});
  await fireballSheet.getByRole('tab', { name: /^Atividades/ }).click();
  await expect(fireballSheet.getByRole('heading', { name: /^Atividades 1$/ })).toBeVisible();
  await expect(fireballSheet.getByRole('region',{name:'Partes da resolução',exact:true}).getByRole('button',{name:'Salvaguarda',exact:true})).toBeVisible();
  await fireballSheet.screenshot({path:info.outputPath('spell-activities-read-only-light.png')});
  await fireballSheet.getByTitle('Mudar para tema escuro').click();
  await fireballSheet.screenshot({path:info.outputPath('spell-activities-read-only-dark.png')});
  await fireballSheet.evaluate(node=>{node.style.width='950px';node.style.maxWidth='950px';});
  const activity=fireballSheet.getByRole('region',{name:'Partes da resolução',exact:true});
  await expect(activity.locator('.tidy-table-cell[data-tidy-column-key="formulas"]')).toHaveText('8d6');
  await expect(activity.locator('.tidy-table-cell[data-tidy-column-key="uses"]')).toHaveText('—');
  await expect(activity.getByRole('button',{name:/^Usar /})).toHaveCount(0);
  await expect(fireballSheet.getByTitle('Alternar para Modo Edição')).toHaveCount(0);
  await expect(fireballSheet.getByRole('button',{name:'Clonar para homebrew',exact:true})).toHaveCount(0);
  await expect(fireballSheet.getByRole('button',{name:'Editar entrada',exact:true})).toHaveCount(0);
  await fireballSheet.getByRole('tab', { name: /^Efeitos/ }).click();
  await expect(fireballSheet.getByText('Nenhum efeito estruturado nesta magia.')).toBeVisible();
  await fireballSheet.getByRole('button', { name: 'Fechar ficha' }).click();
  await search.fill('shield of faith');
  const shield = results.locator('.compendium-sheet-card').filter({ has: player.page.getByText('Shield of Faith', { exact: true }) });
  await shield.dblclick();
  const shieldSheet = player.page.getByRole('dialog', { name: 'Shield of Faith', exact: true });
  await shieldSheet.getByRole('tab', { name: /^Efeitos/ }).click();
  await shieldSheet.getByRole('button', { name: /^Bônus fixo/ }).click();
  await expect(shieldSheet.locator('[data-tidy-sheet-part="effect-summary"]')).toContainText('CA');
  await expect(shieldSheet.getByRole('button', { name: 'Criar efeito' })).toHaveCount(0);
  await shieldSheet.getByRole('button', { name: 'Fechar ficha' }).click();
  await library.getByLabel('Categoria').selectOption('creatures');
  await expect(library.getByText('Nenhuma entrada encontrada.')).toBeVisible();
  await search.fill('goblin warrior');
  const goblin = results.locator('.compendium-sheet-card').filter({ has: player.page.getByText('Goblin Warrior', { exact: true }) });
  await expect(goblin).toContainText('CA 15');
  await goblin.click({ button: 'right' });
  await player.page.getByRole('menu', { name: 'Ações: Goblin Warrior' }).getByRole('menuitem', { name: 'Detalhes' }).click();
  const goblinSheet = player.page.getByRole('dialog', { name: 'Goblin Warrior' });
  await expect(goblinSheet).toBeVisible();
  await goblinSheet.getByRole('button', { name: 'Fechar ficha' }).click();
  await expect(player.page.getByRole('button', { name: 'Homebrew', exact: true })).toHaveCount(0);
});


test('GM receives edit and clone actions on a catalog spell sheet', async ({hostedTable:{gm}}) => {
  await openTool(gm,'Compêndio');
  const library=gm.page.getByRole('region',{name:'Biblioteca do compêndio'});
  await library.getByRole('button',{name:'Ver todas as entradas'}).click();
  await library.getByLabel('Buscar no compêndio').fill('fireball');
  await library.getByLabel('Categoria').selectOption('spells');
  const card=library.getByRole('list',{name:'Entradas do compêndio'}).locator('.compendium-sheet-card').filter({has:gm.page.getByText('Fireball',{exact:true})});
  await card.dblclick();
  const sheet=gm.page.getByRole('dialog',{name:'Fireball',exact:true});
  await expect(sheet.getByRole('button',{name:'Clonar para homebrew',exact:true})).toBeVisible();
  await expect(sheet.getByRole('button',{name:'Editar entrada',exact:true})).toBeVisible();
  await expect(sheet.getByTitle('Alternar para Modo Edição')).toHaveCount(0);
});

test('editing an SRD item in the Compendium preserves the existing inventory instance', async ({hostedTable:{gm}})=>{
  const send=async(intent:Intent)=>{
    const result=await gm.page.evaluate(i=>(window as unknown as {vtt:VttApi}).vtt.sendIntent(i),intent);
    expect(result.ok&&result.value.status==='applied').toBe(true);
  };
  await send({kind:'character.create',data:{name:'Catalog item owner'}});
  const characterId=Object.values((await stateOf(gm)).characters).find(row=>row.name==='Catalog item owner')?.id;
  if(!characterId)throw new Error('Character missing');
  await send({kind:'inventory.add',data:{characterId,itemId:'longsword'}});
  const before=(await stateOf(gm)).characters[characterId]?.inventory.items.find(row=>row.itemId==='longsword');
  expect(before).toBeDefined();
  await openTool(gm,'Compêndio');
  const library=gm.page.getByRole('region',{name:'Biblioteca do compêndio'});
  await library.getByRole('button',{name:'Ver todas as entradas'}).click();
  await library.getByLabel('Buscar no compêndio').fill('longsword');
  await library.getByLabel('Categoria').selectOption('items');
  const card=library.getByRole('list',{name:'Entradas do compêndio'}).locator('.compendium-sheet-card').filter({has:gm.page.getByText('Longsword',{exact:true})});
  await card.dblclick();
  await gm.page.getByRole('dialog',{name:'Longsword',exact:true}).getByRole('button',{name:'Editar entrada',exact:true}).click();
  const edit=gm.page.getByRole('region',{name:'Editar item',exact:true});
  const editor=gm.page.getByRole('dialog',{name:'Longsword',exact:true}).filter({has:edit});
  await editor.getByLabel('Nome do item',{exact:true}).fill('Longsword local');
  await edit.getByRole('button',{name:'Salvar',exact:true}).click();
  await confirm(gm,'Salvar','Salvar a mudança no item publicado?');
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{}).find(row=>row.kind==='item'&&row.definition.id==='longsword')).toMatchObject({
    origin:{kind:'srd'},status:'published',definition:{name:'Longsword local',id:'longsword'},
  });
  expect((await stateOf(gm)).characters[characterId]?.inventory.items.find(row=>row.itemId==='longsword')).toMatchObject({instanceId:before?.instanceId,quantity:before?.quantity});
});

async function pointerDrag(source: Locator, target: Locator) {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error('Drag source or destination is not visible');
  const mouse = source.page().mouse;
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await mouse.down();
  await mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
  await mouse.up();
}

test('GM drops an item and spell onto an open character sheet in game mode', async ({ hostedTable: { gm } }) => {
  await gm.page.setViewportSize({ width: 1400, height: 900 });
  async function send(intent: Intent) {
    const result = await gm.page.evaluate(i => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
    expect(result.ok && result.value.status === 'applied').toBe(true);
  }
  await send({ kind: 'character.create', data: { name: 'Compendium Test' } });
  const id = Object.values((await stateOf(gm)).characters).find(c => c.name === 'Compendium Test')?.id;
  if (!id) throw new Error('Character not created');
  const { character } = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as {
    character: Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  };
  await send({ kind: 'character.update', data: { characterId: id, baseScores: character.baseScores, steps: character.steps } });
  await openTool(gm, 'Fichas');
  await gm.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Compendium Test', exact: true }).click();
  const sheet = gm.page.locator('[data-compendium-recipient-kind="character"]');
  await expect(sheet.getByRole('button', { name: 'Alternar para Modo Edição', exact: true })).toBeVisible();
  // Keep both the library and actor window visible for a real pointer drag.
  const handle = sheet.locator('.sheet-handle > span');
  const rect = await handle.boundingBox();
  if (!rect) throw new Error('Sheet header not visible');
  await gm.page.mouse.move(rect.x + 10, rect.y + rect.height / 2);
  await gm.page.mouse.down();
  await gm.page.mouse.move(rect.x + 330, rect.y + rect.height / 2, { steps: 12 });
  await gm.page.mouse.up();
  await openTool(gm, 'Compêndio');
  const library = gm.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  const search = library.getByLabel('Buscar no compêndio');
  const modal = gm.page.getByRole('dialog', { name: 'Adicionar do compêndio' });
  await search.fill('longsword');
  await library.getByLabel('Categoria').selectOption('items');
  await pointerDrag(library.locator('.compendium-sheet-card').filter({ has: gm.page.getByText('Longsword', { exact: true }) }), sheet);
  await expect(modal.getByRole('button', { name: 'Adicionar item' })).toBeEnabled();
  await modal.getByRole('button', { name: 'Adicionar item' }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.inventory.items.some(item => item.itemId === 'longsword')).toBe(true);
  await expect(modal).not.toBeVisible();
  await search.fill('fireball');
  await library.getByLabel('Categoria').selectOption('spells');
  await pointerDrag(library.locator('.compendium-sheet-card').filter({ has: gm.page.getByText('Fireball', { exact: true }) }), sheet);
  await modal.getByLabel('Atributo de conjuração').selectOption('int');
  await modal.getByRole('button', { name: 'Conceder magia' }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.adjustments.some(adjustment => adjustment.effects.some(effect => effect.type === 'grant_spell' && effect.spellId === 'fireball'))).toBe(true);
  await expect(modal).not.toBeVisible();
  const edit = sheet.getByRole('button', { name: 'Alternar para Modo Edição', exact: true });
  await expect(edit).toBeVisible();
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  const granted = book.locator('[data-item-id="fireball"]').filter({ hasText: 'Compêndio: Fireball' });
  await expect(granted).toBeVisible();
  await granted.getByRole('button', { name: 'Menu da magia: Fireball' }).click();
  const menu = gm.page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'Remover magia' })).toHaveCount(0);
  await gm.page.keyboard.press('Escape');
  await edit.click();
  await granted.getByRole('button', { name: 'Menu da magia: Fireball' }).click();
  await menu.getByRole('menuitem', { name: 'Remover magia' }).click();
  await gm.page.getByRole('button', { name: 'Remover magia', exact: true }).click();
  await expect.poll(async () => (await stateOf(gm)).characters[id]?.adjustments.some(adjustment =>
    adjustment.effects.some(effect => effect.type === 'grant_spell' && effect.spellId === 'fireball'))).toBe(false);
  await expect(granted).toHaveCount(0);
  // The same spell learned by the wizard through progression is untouched.
  await expect(book.locator('[data-item-id="fireball"]')).toHaveCount(1);
});
