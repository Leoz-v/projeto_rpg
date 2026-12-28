import { readFileSync } from 'node:fs';
import { CharacterSchema } from 'rules-engine/schemas';
import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { expect, freePort, hostCampaign, test } from './support/app';
import { stateOf } from './support/map';

test('a GM renames a group through the Tidy sheet and the Host saves it', async ({ open }) => {
  const gm = await open('Mestre');
  await hostCampaign(gm, 'Ficha Quadrone', await freePort());

  const groups = gm.page.getByRole('region', { name: 'Grupos', exact: true });
  await groups.getByRole('button', { name: /Grupos/ }).click();
  await groups.getByRole('textbox', { name: 'Nome do grupo' }).fill('Expedição');
  await groups.getByRole('button', { name: 'Criar', exact: true }).click();
  await groups.getByRole('button', { name: 'Expedição (0)', exact: true }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Expedição', exact: true });
  await sheet.getByTitle('Alternar para Modo Edição').click();
  const name = sheet.getByRole('textbox', { name: 'Nome do grupo', exact: true });
  await name.fill('Expedição da Mina');
  await name.press('Enter');

  await expect(gm.page.getByRole('dialog', { name: 'Expedição da Mina', exact: true })).toBeVisible();
  await expect(groups.getByRole('button', { name: 'Expedição da Mina (0)', exact: true })).toBeVisible();
  const group = Object.values((await stateOf(gm)).groups ?? {}).find(entry => entry.name === 'Expedição da Mina');
  expect(group?.revision).toBe(2);
});

test('sheet casting inherits map targets, supports upcasting and favorites, and resolves into chat', async ({ open }) => {
  const gm = await open('Mestre');
  const { page } = gm;
  await page.setViewportSize({ width: 1400, height: 1000 });
  await hostCampaign(gm, 'Conjuração Quadrone', await freePort());
  const send = async (intent: Intent) => {
    const result = await page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result, intent.kind).toMatchObject({ ok: true, value: { status: 'applied' } });
  };

  await send({ kind: 'character.create', data: { name: 'Elara' } });
  const actor = Object.values((await stateOf(gm)).characters).find(entry => entry.name === 'Elara');
  if (!actor) throw new Error('Elara não encontrada');
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send({ kind: 'character.update', data: { characterId: actor.id, baseScores, steps } });
  const result = await page.evaluate(id => (window as unknown as { vtt: VttApi }).vtt.characterSheet(id), actor.id);
  if (!result.ok || !result.value.sheet) throw new Error('Ficha indisponível');
  const wizard = result.value.sheet.spellcasting.classes.find(entry => entry.classId === 'wizard');
  if (!wizard) throw new Error('Mago não encontrado');
  const spellIds = ['magic_missile', ...wizard.spells.filter(id => id !== 'magic_missile')].slice(0, wizard.preparedSpells);
  await send({ kind: 'spell.prepare_wizard', data: { characterId: actor.id, expectedRevision: 0, spellIds } });

  await send({ kind: 'map.create', data: { name: 'Arena', width: 10, height: 10 } });
  const map = Object.values((await stateOf(gm)).maps).find(entry => entry.name === 'Arena');
  if (!map) throw new Error('Mapa não encontrado');
  await send({ kind: 'token.create', data: { mapId: map.id, name: 'Elara', position: { x: 100, y: 100 }, size: 'medium', characterId: actor.id } });
  await send({ kind: 'token.create', data: { mapId: map.id, name: 'Goblin', position: { x: 150, y: 100 }, size: 'small', monsterId: 'goblin_warrior' } });
  const target = Object.values((await stateOf(gm)).tokens).find(token => token.name === 'Goblin');
  if (!target) throw new Error('Alvo não encontrado');
  await send({ kind: 'token.target', data: { tokenIds: [target.id] } });

  await page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Elara', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Elara', exact: true });
  await sheet.locator('button[data-tab="features"]').click();
  await sheet.getByRole('button', { name: /^Menu da característica:/ }).first().click();
  await page.getByText('Exibir no chat', { exact: true }).click();
  const rules = page.getByRole('region', { name: 'Chat e rolagens' }).locator('.shared-rule');
  await expect(rules.first().locator('.rule-kind')).toHaveText('Característica');
  await expect(rules.first().locator('.rules-text')).toBeVisible();

  await sheet.locator('button[data-tab="spellbook"]').click();
  const spellbook = sheet.locator('.tidy-tab[data-tab="spellbook"]');
  await spellbook.getByRole('button', { name: 'Menu da magia: Fire Bolt', exact: true }).click();
  await page.getByText('Exibir no chat', { exact: true }).click();
  const shared = rules.nth(1);
  await expect(shared.getByRole('heading', { name: 'Fire Bolt' })).toBeVisible();
  await expect(shared.locator('.rule-value').first()).toHaveText('1d10');

  const bolt = spellbook.getByRole('button', { name: 'Opções de conjuração: Fire Bolt', exact: true });
  await bolt.click();
  const cast = page.getByRole('dialog', { name: 'Fire Bolt', exact: true });
  await expect(cast.getByLabel('Alvo 1', { exact: true })).toHaveValue(target.id);
  await cast.getByRole('button', { name: 'Vantagem', exact: true }).click();
  await expect(cast.getByRole('button', { name: 'Vantagem', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await cast.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(cast).toHaveCount(0);
  expect((await stateOf(gm)).chat.some(entry => entry.kind === 'spell_cast')).toBe(false);

  const missile = spellbook.getByRole('button', { name: 'Opções de conjuração: Magic Missile', exact: true });
  await missile.click();
  const missiles = page.getByRole('dialog', { name: 'Magic Missile', exact: true });
  await missiles.getByLabel('Como conjurar').selectOption('slot-2');
  for (let index = 1; index <= 4; index++) {
    await expect(missiles.getByLabel(`Alvo ${index}`, { exact: true })).toHaveValue(target.id);
  }
  await missiles.getByRole('button', { name: 'Conjurar e resolver', exact: true }).click();
  await expect(missiles).toHaveCount(0);
  await expect.poll(async () => {
    const state = await stateOf(gm);
    const entry = state.chat.findLast(row => row.kind === 'spell_damage');
    return entry?.kind === 'spell_damage' ? entry.results.map(row => row.targetTokenId) : [];
  }).toEqual(Array<string>(4).fill(target.id));
  expect((await stateOf(gm)).characters[actor.id]?.spellSlotsSpent.byLevel['2']).toBe(1);

  await spellbook.locator('[data-item-id="fire_bolt"]').getByRole('button', { name: 'Fixar nos favoritos', exact: true }).click();
  await spellbook.locator('[data-item-id="magic_missile"]').getByRole('button', { name: 'Fixar nos favoritos', exact: true }).click();
  await sheet.locator('button[data-tab="favorites"]').click();
  const favorites = sheet.locator('[data-favorite-id]');
  await expect(favorites.first()).toHaveAttribute('data-favorite-id', 'spell:fire_bolt');
  const missileFavorite = sheet.locator('[data-favorite-id="spell:magic_missile"]');
  await missileFavorite.hover();
  const first = await favorites.first().boundingBox();
  if (!first) throw new Error('Missing favorite');
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 4, { steps: 12 });
  await expect(favorites.first()).toHaveAttribute('data-favorite-drop-position', 'before');
  await page.mouse.up();
  await expect(favorites.first()).toHaveAttribute('data-favorite-id', 'spell:magic_missile');
  await expect(missiles).toHaveCount(0);
  const favorite = sheet.locator('[data-favorite-id="spell:fire_bolt"]').getByRole('button', { name: 'Usar Fire Bolt', exact: true });
  await favorite.click();
  await expect(cast.getByLabel('Alvo 1', { exact: true })).toHaveValue(target.id);
  await cast.getByRole('button', { name: 'Desvantagem', exact: true }).click();
  await cast.getByRole('button', { name: 'Conjurar e resolver', exact: true }).click();
  await expect(cast).toHaveCount(0);
  await expect.poll(async () => {
    const state = await stateOf(gm);
    return state.chat.findLast(entry => entry.kind === 'attack_roll');
  }).toMatchObject({ kind: 'attack_roll', mode: 'disadvantage', targetTokenId: target.id });
});

test('configuration rows reorder by pointer and keyboard and cancel on Escape', async ({ open }) => {
  const gm = await open('Mestre');
  const { page } = gm;
  await page.setViewportSize({ width: 1400, height: 1000 });
  await hostCampaign(gm, 'Ordem das colunas', await freePort());
  await page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'character.create', data: { name: 'Lira' },
  }));
  const actor = Object.values((await stateOf(gm)).characters).find(entry => entry.name === 'Lira');
  if (!actor) throw new Error('Missing character');
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'character.update', data,
  }), { characterId: actor.id, baseScores, steps });
  await page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Lira', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Lira', exact: true });
  await sheet.getByRole('button', { name: 'Alternar para Modo Edição' }).click();
  await sheet.locator('button[data-tab="inventory"]').click();
  await sheet.locator('.tidy-tab[data-tab="inventory"]').getByRole('button', { name: 'Configurar aba', exact: true }).click();
  const list = page.locator('.sheet-tab-configuration .sortable-listbox-items-list').filter({
    has: page.locator('li.listbox-item:nth-child(2)'),
  }).first();
  const labels = list.locator('.sortable-listbox-item-label');
  await expect(labels.nth(1)).toBeVisible();
  const original = await labels.allTextContents();
  const startDrag = async () => {
    const grip = list.locator('.drag-grip').first();
    await grip.scrollIntoViewIfNeeded();
    await grip.hover();
    const target = await labels.nth(1).boundingBox();
    if (!target) throw new Error('Missing drop target');
    await page.mouse.down();
    await page.mouse.move(target.x + 10, target.y + target.height * 0.85, { steps: 12 });
    await expect(list.locator('.drop-line')).toBeVisible();
  };
  await startDrag();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(labels).toHaveText(original);
  await startDrag();
  await page.mouse.up();
  await expect(labels).toHaveText([...original.slice(0, 2).reverse(), ...original.slice(2)]);
  await labels.nth(1).press('Alt+ArrowUp');
  await expect(labels).toHaveText(original);
});

test('owned spell header distinguishes the original circle, school, class lists and casting source', async ({ hostedTable: { gm } }, info) => {
  const { page } = gm;
  const send = async (intent: Intent) => {
    const result = await page.evaluate(request => (window as unknown as { vtt: VttApi }).vtt.sendIntent(request), intent);
    expect(result, intent.kind).toMatchObject({ ok: true, value: { status: 'applied' } });
  };
  await send({ kind: 'character.create', data: { name: 'Elara' } });
  await expect.poll(async()=>Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Elara')?.id).toBeTruthy();
  const actor = Object.values((await stateOf(gm)).characters).find(entry => entry.name === 'Elara');
  if (!actor) throw new Error('Elara não encontrada');
  const fixture = JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json', 'utf8')) as { character: unknown };
  const { baseScores, steps } = CharacterSchema.parse(fixture.character);
  await send({ kind: 'character.update', data: { characterId: actor.id, baseScores, steps } });
  await page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Elara', exact: true }).click();
  const sheet=page.getByRole('dialog',{name:'Elara',exact:true});
  await sheet.locator('button[data-tab="spellbook"]').click();
  const book=sheet.locator('.tidy-tab[data-tab="spellbook"]');
  await book.getByRole('button',{name:'Menu da magia: Fire Bolt',exact:true}).click();
  await page.getByRole('menuitem',{name:'Ver detalhes',exact:true}).click();
  const spell=page.getByRole('dialog',{name:'Fire Bolt',exact:true});
  await expect(spell.locator('.tidy-spell-header .subtitle')).toHaveText('Truque · Evocação');
  await expect(spell.locator('.school .tidy-item-school-icon')).toBeVisible();
  await expect(spell.locator('.spell-classes')).toContainText('Wizard');
  await expect(spell.locator('.spell-classes')).toContainText('Sorcerer');
  await expect(spell.locator('.tidy-spell-source .pill')).toHaveText('Wizard');
  await expect(spell.locator('.tidy-spell-publication')).toHaveText('SRD 5.2.1');
  await expect(spell.getByRole('region',{name:'Ataque / Dano',exact:true})).toContainText('2d10 Fogo');
  if (process.env['E2E_SCREENSHOTS'] === '1') await spell.screenshot({path:info.outputPath('owned-spell-header.png')});
  await spell.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await expect(spell.getByRole('region',{name:'Alvos',exact:true})).toContainText('1 ataque');
  await expect(spell.getByRole('region',{name:'Fonte de conjuração',exact:true})).toContainText('Inteligência');
  await expect(spell.getByRole('region',{name:'Usos e recuperação',exact:true})).toContainText('Truque');
  if (process.env['E2E_SCREENSHOTS'] === '1') await spell.screenshot({path:info.outputPath('owned-spell-details-dark.png')});
  await spell.getByRole('tab',{name:/^Atividades/}).click();
  if (process.env['E2E_SCREENSHOTS'] === '1') await spell.screenshot({path:info.outputPath('owned-spell-activities-dark.png')});
  const activities=spell.locator('[data-tidy-sheet-part="activity-table"]');
  // Exercise both widths; the observer must reveal columns on a wide sheet
  // and retain formula/uses under the row when space is constrained.
  await spell.evaluate(node=>{node.style.width='950px';node.style.maxWidth='950px';});
  await expect(activities.locator('.tidy-table-header-cell[data-tidy-column-key="formulas"]')).toBeVisible();
  await expect(activities.locator('.tidy-table-cell[data-tidy-column-key="formulas"]')).toHaveText('2d10');
  await expect(activities.locator('.tidy-table-cell[data-tidy-column-key="uses"]')).toHaveText('À vontade');
  await spell.evaluate(node=>{node.style.width='440px';node.style.maxWidth='440px';});
  await expect(activities.locator('.tidy-table-header-cell[data-tidy-column-key="formulas"]')).toHaveCount(0);
  await activities.locator('button.item-name').click();
  await expect(activities).toContainText('Fórmula: 2d10');
  await activities.getByRole('button',{name:'Usar Ataque',exact:true}).click();
  const cast=page.locator('.spell-casting-dialog');
  await expect(cast).toBeVisible();
  await expect(cast.getByLabel('Classe de conjuração')).toHaveValue('wizard');
  await cast.getByRole('button',{name:'Cancelar',exact:true}).click();
  expect((await stateOf(gm)).chat.some(row=>row.kind==='spell_cast')).toBe(false);
  await activities.getByRole('button',{name:'Usar Ataque',exact:true}).click();
  await cast.getByRole('checkbox',{name:/Aguardar reações/}).check();
  await cast.getByRole('button',{name:'Conjurar',exact:true}).click();
  await expect.poll(async()=>(await stateOf(gm)).chat.findLast(row=>row.kind==='spell_cast')).toMatchObject({kind:'spell_cast',characterId:actor.id,classId:'wizard',effect:{ability:'int'}});
  await spell.getByRole('button',{name:'Fechar ficha'}).click();
  // The same cantrip granted with a different ability must use that exact
  // reference's route, even though the wizard has a higher Intelligence.
  await send({kind:'adjustment.add',data:{characterId:actor.id,name:'Dádiva lunar',effects:[{type:'grant_spell',spellId:'fire_bolt',ability:'cha',uses:'at_will'}]}});
  const grantRow=book.locator('[data-item-id="fire_bolt"]').filter({hasText:'Dádiva lunar'});
  await expect(grantRow).toBeVisible();
  await grantRow.getByRole('button',{name:'Menu da magia: Fire Bolt',exact:true}).click();
  await page.getByRole('menuitem',{name:'Ver detalhes',exact:true}).click();
  const grant=page.getByRole('dialog',{name:'Fire Bolt',exact:true});
  await grant.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await expect(grant.getByRole('region',{name:'Fonte de conjuração',exact:true})).toContainText('Carisma');
  await expect(grant.getByRole('region',{name:'Fonte de conjuração',exact:true})).not.toContainText('Inteligência');
  await grant.getByRole('tab',{name:/^Atividades/}).click();
  await grant.getByRole('button',{name:'Usar Ataque',exact:true}).click();
  await expect(cast.getByLabel('Atributo de conjuração')).toHaveValue('cha');
  await expect(cast.getByLabel('Atributo de conjuração').locator('option')).toHaveCount(1);
  await cast.getByRole('checkbox',{name:/Aguardar reações/}).check();
  await cast.getByRole('button',{name:'Conjurar',exact:true}).click();
  await expect.poll(async()=>(await stateOf(gm)).chat.findLast(row=>row.kind==='spell_cast')).toMatchObject({kind:'spell_cast',characterId:actor.id,effect:{ability:'cha'}});
});

test('spell reference changes preparation through the native revisioned selection and stays live', async ({hostedTable:{gm}}, info) => {
  const {page}=gm;
  const send=async(intent:Intent)=>{
    const result=await page.evaluate(request=>(window as unknown as {vtt:VttApi}).vtt.sendIntent(request),intent);
    expect(result,intent.kind).toMatchObject({ok:true,value:{status:'applied'}});
  };
  await send({kind:'character.create',data:{name:'Elara'}});
  await expect.poll(async()=>Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Elara')?.id).toBeTruthy();
  const actor=Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Elara');
  if(!actor)throw new Error('Elara não encontrada');
  const fixture=JSON.parse(readFileSync('packages/rules-engine/tests/fixtures/elf-wizard-7.json','utf8')) as {character:unknown};
  const {baseScores,steps}=CharacterSchema.parse(fixture.character);
  await send({kind:'character.update',data:{characterId:actor.id,baseScores,steps}});
  const result=await page.evaluate(id=>(window as unknown as {vtt:VttApi}).vtt.characterSheet(id),actor.id);
  if(!result.ok||!result.value.sheet)throw new Error('Ficha indisponível');
  const wizard=result.value.sheet.spellcasting.classes.find(entry=>entry.classId==='wizard');
  if(!wizard)throw new Error('Mago não encontrado');
  const initial=['magic_missile',...wizard.spells.filter(id=>id!=='magic_missile')].slice(0,wizard.preparedSpells);
  const replacement=wizard.spells.find(id=>!initial.includes(id));
  if(!replacement)throw new Error('Magia alternativa ausente');
  await send({kind:'spell.prepare_wizard',data:{characterId:actor.id,expectedRevision:0,spellIds:initial}});
  await page.getByRole('region',{name:'Personagens'}).getByRole('button',{name:'Elara',exact:true}).click();
  const sheet=page.getByRole('dialog',{name:'Elara',exact:true});
  await sheet.locator('button[data-tab="spellbook"]').click();
  await sheet.locator('.tidy-tab[data-tab="spellbook"]').getByRole('button',{name:'Menu da magia: Magic Missile',exact:true}).click();
  await page.getByRole('menuitem',{name:'Ver detalhes',exact:true}).click();
  const spell=page.getByRole('dialog',{name:'Magic Missile',exact:true});
  const prepare=spell.getByRole('button',{name:'Alterar preparação da magia',exact:true});
  await expect(prepare).toHaveAttribute('aria-pressed','true');
  await spell.getByRole('tab',{name:'Detalhes',exact:true}).click();
  await expect(spell.getByRole('region',{name:'Usos e recuperação',exact:true})).toContainText('Descanso longo');
  if (process.env['E2E_SCREENSHOTS'] === '1') await spell.screenshot({path:info.outputPath('prepared-spell-dark.png')});
  await spell.getByTitle('Mudar para tema claro').click();
  await expect(spell).toHaveClass(/theme-light/);
  if (process.env['E2E_SCREENSHOTS'] === '1') await spell.screenshot({path:info.outputPath('prepared-spell-light.png')});
  await prepare.click();
  const dialog=page.getByRole('dialog',{name:'Preparar magias',exact:true});
  await dialog.getByRole('checkbox',{name:'Magic Missile',exact:true}).uncheck();
  await dialog.getByRole('checkbox',{name:result.value.names[replacement],exact:true}).check();
  await dialog.getByRole('button',{name:'Salvar preparação',exact:true}).click();
  await expect.poll(async()=>((await stateOf(gm)).characters[actor.id]?.wizardPreparation?.spellIds??[]).includes(replacement)).toBe(true);
  await dialog.getByRole('button',{name:'Fechar',exact:true}).click();
  await expect(prepare).toHaveAttribute('aria-pressed','false');
});
