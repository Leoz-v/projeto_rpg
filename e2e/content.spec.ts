import { CharacterSchema } from 'rules-engine/schemas';
import { readFile, writeFile } from 'node:fs/promises';
import type { VttApi } from '../src/shared/ipc';
import { CONTENT_KIND_LABEL, publishedContent, type ContentKind } from '../src/shared/protocol';
import { captureStep, confirm, expect, openTool, test } from './support/app';
import { stateOf } from './support/map';

async function createHomebrewDraft(gm: Parameters<typeof openTool>[0], kind: ContentKind, name: string, fromLabel?: string) {
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('button', { name: 'Criar novo', exact: true }).click();
  await win.getByRole('group', { name: 'Tipo de conteúdo' }).getByRole('button', { name: CONTENT_KIND_LABEL[kind], exact: true }).click();
  const creator = win.getByRole('region', { name: 'Criar conteúdo homebrew' });
  await creator.getByLabel('Nome', { exact: true }).fill(name);
  if (fromLabel) {
    await creator.getByLabel('Começar de').selectOption({ label: fromLabel });
  }
  await creator.getByRole('button', { name: 'Criar rascunho' }).click();
  await win.getByRole('button', { name: 'Catálogo', exact: true }).click();
}

/** Ferramenta de criação (notas 0231 e 0234): uma espécie copiada do SRD, editada, publicada e usada pelo jogador. */
test('GM creates a species from the SRD, edits it in the native definition sheet and publishes it', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'species', 'Anão da montanha', 'Dwarf');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const section = win.getByRole('region', { name: 'Espécies', exact: true });
  await section.getByRole('button', { name: 'Editar: Anão da montanha' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Anão da montanha', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar espécie' });
  const speed = editor.getByLabel('Deslocamento (ft)', { exact: true });
  await expect(speed).toHaveValue('30');

  // Um valor inválido mostra o erro junto do campo e impede salvar.
  await speed.fill('7');
  await expect(editor.getByText(/impedem? salvar/)).toBeVisible();
  await expect(speed).toHaveAttribute('aria-invalid', 'true');
  await expect(editor.getByRole('button', { name: 'Salvar' })).toBeDisabled();

  await speed.fill('40');
  await sheet.getByTitle('Alternar para Modo Jogo').click();
  await expect(speed).toHaveCount(0);
  await expect(editor.getByText('40', { exact: true })).toBeVisible();
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await expect(speed).toHaveValue('40');
  await editor.getByRole('tab', { name: /^Progressão/ }).click();
  const levels = editor.getByRole('region', { name: 'Concessões por nível', exact: true });
  await levels.getByRole('button', { name: 'Adicionar nível' }).click();
  await levels.getByLabel('Nível a adicionar', {exact:true}).selectOption('3');
  const grants = levels.getByRole('region', { name: 'Concessões', exact: true });
  await grants.getByRole('button', { name: 'Adicionar em Concessões' }).click();
  await grants.getByLabel('Tipo a adicionar', {exact:true}).selectOption({label:'Escolha'});
  const identity = grants.getByLabel('Identificador', {exact:true});
  const choiceId = await identity.inputValue();
  expect(choiceId).toMatch(/^decl_[a-z0-9]+$/);
  await grants.getByLabel('Escolher', {exact:true}).selectOption({label:'Especialização em perícia'});
  await expect(identity).toHaveValue(choiceId);
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { speed: 40, levels: expect.arrayContaining([{level:3,grants:[{kind:'choice',id:choiceId,count:1,options:{pick:'skill_expertise'}}]}]) } });
  expect(publishedContent((await stateOf(player)).content)).toEqual([]);

  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Anão da montanha']);
  await sheet.getByRole('button', { name: 'Fechar ficha' }).click();

  // O jogador vê a espécie no compêndio e na criação de personagem.
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  const options = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.creationOptions());
  expect(options).toMatchObject({ ok: true, value: { species: expect.arrayContaining([expect.objectContaining({ name: 'Anão da montanha', speed: 40 })]) } });
});

test('GM copies an SRD background, changes an ability option and the player can pick it', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'background', 'Escriba', 'Acolyte');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const section = win.getByRole('region', { name: 'Antecedentes', exact: true });
  await section.getByRole('button', { name: 'Editar: Escriba' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Escriba', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar antecedente' });
  const third = editor.getByRole('group', { name: 'Atributos do antecedente' }).getByLabel('3º');
  await expect(third).toHaveValue('5');
  // Repetir um atributo é recusado pelo schema do motor.
  await third.selectOption({ label: 'Inteligência' });
  await expect(editor.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  await third.selectOption({ label: 'Destreza' });
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { abilityOptions: ['int', 'wis', 'dex'] } });
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Escriba']);

  const options = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.creationOptions());
  expect(options).toMatchObject({ ok: true, value: { backgrounds: expect.arrayContaining([expect.objectContaining({ name: 'Escriba', abilityOptions: ['int', 'wis', 'dex'] })]) } });
});

test('GM copies an SRD class, edits the hit die and prepared spells and the player can pick it (note 0237)', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'class', 'Arcanista', 'Wizard');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const section = win.getByRole('region', { name: 'Classes', exact: true });
  await section.getByRole('button', { name: 'Editar: Arcanista' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Arcanista', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar classe' });
  await editor.getByLabel('Dado de Vida (faces)').selectOption({ label: '8' });
  const first = editor.getByRole('group', { name: 'Magias preparadas por nível de classe' }).getByLabel('1º', { exact: true });
  await expect(first).toHaveValue('4');
  await first.fill('5');

  // Os campos de um nível só aparecem com ele aberto: o Bruxo tem centenas de concessões.
  await editor.getByRole('tab', { name: /^Progressão/ }).click();
  const levels = editor.getByRole('region', { name: /Concessões por nível/ });
  await expect(levels.getByLabel('Nível', { exact: true })).toHaveCount(0);
  await levels.getByRole('button', { name: 'Nível 1', exact: true }).click();
  await expect(levels.getByLabel('Nível', { exact: true })).toHaveValue('1');

  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { hitDie: 8, spellcasting: { preparedSpells: [5, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25] } } });
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Arcanista']);

  const options = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.creationOptions());
  expect(options).toMatchObject({ ok: true, value: { classes: expect.arrayContaining([expect.objectContaining({ name: 'Arcanista', hitDie: 8 })]) } });
});

test('GM makes a subclass for a homebrew class, picking the class by name (note 0238)', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'class', 'Guerreiro');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const classes = win.getByRole('region', { name: 'Classes', exact: true });
  await classes.getByRole('button', { name: 'Editar: Guerreiro' }).click();
  const classSheet = gm.page.getByRole('dialog', { name: 'Guerreiro', exact: true });
  await classSheet.getByRole('region', { name: 'Editar classe' }).getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Guerreiro']);
  await classSheet.getByRole('button', { name: 'Fechar ficha' }).click();

  await createHomebrewDraft(gm, 'subclass', 'Bruto', 'Champion');
  const section = win.getByRole('region', { name: 'Subclasses', exact: true });
  await section.getByRole('button', { name: 'Editar: Bruto' }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Bruto', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar subclasse' });
  const cls = editor.getByLabel('Classe', { exact: true });
  await expect(cls.locator('option:checked')).toHaveText('Fighter');
  await cls.selectOption({ label: 'Guerreiro' });
  await editor.getByRole('button', { name: 'Salvar' }).click();
  const records = async () => Object.values((await stateOf(gm)).content ?? {});
  const warriorId = (await records()).find(r => r.kind === 'class')?.definition.id;
  await expect.poll(async () => (await records()).find(r => r.kind === 'subclass')).toMatchObject({ revision: 2, definition: { classId: warriorId } });
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name).sort()).toEqual(['Bruto', 'Guerreiro']);
});

test('GM copies an SRD spell, picks its classes by name and publishes it (note 0239)', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'spell', 'Explosão', 'Fireball');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const section = win.getByRole('region', { name: 'Magias', exact: true });
  await section.getByRole('button', { name: 'Editar: Explosão' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Explosão', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar magia' });
  await expect(editor.getByRole('combobox',{name:'Círculo da magia'})).toHaveValue('3');
  await expect(editor.getByRole('checkbox',{name:'Material',exact:true})).toBeChecked();
  await expect(editor.getByLabel('Componente material',{exact:true})).toHaveValue(/bat guano/);
  await sheet.getByTitle('Mudar para tema claro').click();
  await expect(sheet).toHaveClass(/theme-light/);
  await captureStep(sheet, 'spell-details-editor-light.png');
  // As classes aparecem pelo nome, não pelo identificador.
  const classes = editor.getByRole('group', { name: 'Classes', exact: true });
  await expect(classes.getByLabel('Wizard')).toBeChecked();
  await classes.getByLabel('Sorcerer').uncheck();
  await classes.getByLabel('Cleric').check();
  // A aparência no mapa (nota 0278): os rótulos em português e o seletor de cor.
  await editor.getByRole('tab', { name: /^Atividades/ }).click();
  await captureStep(sheet, 'spell-activities-editor-light.png');
  await editor.getByText('Configuração adicional da magia',{exact:true}).click();
  await editor.getByRole('button', { name: 'Adicionar Animação no mapa', exact: true }).click();
  const animation = editor.getByRole('group', { name: 'Animação no mapa', exact: true });
  await animation.getByRole('button', { name: 'Adicionar Movimento', exact: true }).click();
  await animation.getByLabel('Movimento', { exact: true }).selectOption({ label: 'Só o impacto' });
  await animation.getByRole('button', { name: 'Adicionar Aparência de', exact: true }).click();
  await animation.getByLabel('Aparência de', { exact: true }).selectOption({ label: 'Frio' });
  await animation.getByRole('button', { name: 'Adicionar Cor', exact: true }).click();
  await animation.getByLabel('Cor', { exact: true }).fill('#00ff80');
  const resolution = editor.getByRole('region', { name: 'Partes da resolução', exact: true });
  await resolution.getByRole('button', { name: 'Salvaguarda', exact: true }).click();
  const damage = resolution.getByRole('region', { name: 'Dano', exact: true });
  await damage.getByRole('button', { name: 'Fogo', exact: true }).click();
  await damage.getByLabel('Dados', { exact: true }).fill('9d6');
  await damage.getByLabel('Somar modificador de conjuração', { exact: true }).check();
  await captureStep(sheet, 'spell-activity-expanded-light.png');
  await sheet.evaluate(node=>{node.style.width='950px';node.style.maxWidth='950px';});
  await expect(resolution.locator('.native-declaration-row > .tidy-table-cell[data-tidy-column-key="formulas"]').first()).toHaveText('9d6 + mod.');
  await expect(resolution.getByRole('button',{name:/^Usar /})).toHaveCount(0);
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({
    revision: 2, definition: { classes: ['cleric', 'wizard'], animation: { motion: 'impact_only', look: 'cold', color: '#00ff80' }, resolution: [{kind:'save',damage:[{dice:'9d6',type:'fire',perSlot:'1d6',addModifier:true}]}] },
  });
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Explosão']);
});

test('spell material rows edit real stock requirements without losing the component text', async ({ hostedTable: { gm } }) => {
  const created=await gm.page.evaluate(()=> (window as unknown as {vtt:VttApi}).vtt.sendIntent({
    kind:'content.create',data:{content:{kind:'spell',definition:{id:'homebrew_vigilia',name:'Luz de vigília',level:1,school:'evocation',
      castingTime:'1 minute',range:'Touch',duration:'1 hour',components:{verbal:true,somatic:true,material:'Two candles'},concentration:false,ritual:true,
      classes:['cleric'],description:'A small light marks the vigil.',resolution:[]}}}
  }));
  expect(created).toMatchObject({ok:true,value:{status:'applied'}});
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  const hub=gm.page.getByRole('dialog',{name:'Homebrew',exact:true});
  await hub.getByRole('button',{name:'Editar: Luz de vigília',exact:true}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Luz de vigília',exact:true});
  const editor=sheet.getByRole('region',{name:'Editar magia',exact:true});
  await sheet.getByTitle('Mudar para tema claro').click();
  await editor.getByRole('button',{name:'Vincular suprimento',exact:true}).click();
  const row=editor.getByRole('group',{name:'Suprimento 1',exact:true});
  await row.getByLabel('Item do estoque',{exact:true}).selectOption({label:'Candle'});
  await row.getByLabel('Qtd.',{exact:true}).fill('2');
  await row.getByRole('checkbox',{name:'Consumido',exact:true}).check();
  await expect(editor.getByRole('checkbox',{name:'Material',exact:true})).toBeDisabled();
  await expect(editor.getByLabel('Componente material',{exact:true})).toHaveValue('Two candles');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{}).find(entry=>entry.definition.id==='homebrew_vigilia')).toMatchObject({
    revision:2,definition:{components:{material:'Two candles'},materialRequirements:[{itemId:'candle',quantity:2,costGp:0,consumed:true}]}
  });
  await editor.getByRole('region',{name:'Suprimentos materiais',exact:true}).scrollIntoViewIfNeeded();
  await captureStep(sheet, 'spell-materials-editor-light.png');
  await row.getByRole('button',{name:'Remover suprimento 1',exact:true}).click();
  await expect(editor.getByRole('checkbox',{name:'Material',exact:true})).toBeEnabled();
});

test('spell casting selectors edit canonical native strings and preserve imported conditions', async ({ hostedTable: { gm } }) => {
  const result=await gm.page.evaluate(()=> (window as unknown as {vtt:VttApi}).vtt.sendIntent({
    kind:'content.create',data:{content:{kind:'spell',definition:{id:'homebrew_casting_controls',name:'Rito das estrelas',level:1,school:'evocation',
      castingTime:'1 reaction (when a star falls)',range:'60 ft',duration:'Concentration up to 10 minutes',
      concentration:true,ritual:false,components:{verbal:true,somatic:false},classes:['wizard'],description:'The imported original prose.',resolution:[]}}}
  }));
  expect(result).toMatchObject({ok:true,value:{status:'applied'}});
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  const hub=gm.page.getByRole('dialog',{name:'Homebrew',exact:true});
  await hub.getByRole('button',{name:'Editar: Rito das estrelas',exact:true}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Rito das estrelas',exact:true});
  const editor=sheet.getByRole('region',{name:'Editar magia',exact:true});
  await expect(editor.getByLabel('Tempo de conjuração',{exact:true})).toHaveValue('reaction');
  await expect(editor.getByLabel('Gatilho da reação',{exact:true})).toHaveAttribute('placeholder','Gatilho da reação');
  const scroll=editor.locator('.spell-definition-scroll');
  const footer=editor.locator('.native-definition-controls');
  await expect(scroll).toBeVisible();
  await editor.getByLabel('Gatilho da reação',{exact:true}).scrollIntoViewIfNeeded();
  const bodyRect=await scroll.boundingBox();
  const footerRect=await footer.boundingBox();
  expect(bodyRect&&footerRect&&bodyRect.y+bodyRect.height<=footerRect.y+1).toBe(true);
  await expect(editor.getByLabel('Gatilho da reação',{exact:true})).toHaveValue('when a star falls');
  await expect(editor.getByLabel('Alcance — quantidade',{exact:true})).toHaveValue('60');
  await expect(editor.getByLabel('Duração — quantidade',{exact:true})).toHaveValue('10');
  await expect(editor.getByRole('checkbox',{name:'Até',exact:true})).toBeChecked();
  await editor.getByRole('region',{name:'Conjuração',exact:true}).scrollIntoViewIfNeeded();
  await captureStep(sheet, 'spell-reaction-selectors.png');
  await editor.getByLabel('Duração — quantidade',{exact:true}).fill('5');
  await editor.getByLabel('Alcance — quantidade',{exact:true}).fill('30');
  await editor.getByLabel('Gatilho da reação',{exact:true}).fill('when the target falls');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  const record=async()=>Object.values((await stateOf(gm)).content??{}).find(entry=>entry.definition.id==='homebrew_casting_controls');
  await expect.poll(record).toMatchObject({revision:2,definition:{
    castingTime:'1 reaction (when the target falls)',range:'30 ft',duration:'Concentration up to 5 minutes',
    description:'The imported original prose.',concentration:true
  }});
  await editor.getByLabel('Tempo de conjuração',{exact:true}).selectOption('custom');
  await editor.getByLabel('Tempo de conjuração — texto original',{exact:true}).fill('Action (Overgrowth) or 8 hours (Enrichment)');
  await editor.getByLabel('Alcance',{exact:true}).selectOption('touch');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(record).toMatchObject({revision:3,definition:{
    castingTime:'Action (Overgrowth) or 8 hours (Enrichment)',range:'Touch',duration:'Concentration up to 5 minutes'
  }});
  await expect(editor.getByLabel('Tempo de conjuração — texto original',{exact:true})).toHaveValue('Action (Overgrowth) or 8 hours (Enrichment)');
  await editor.getByLabel('Tempo de conjuração',{exact:true}).selectOption('minute');
  await editor.getByLabel('Tempo de conjuração — quantidade',{exact:true}).fill('10');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(record).toMatchObject({revision:4,definition:{castingTime:'10 minutes',range:'Touch'}});
  await editor.getByLabel('Condição de conjuração',{exact:true}).fill('only at night (during a new moon)');
  await editor.getByLabel('Alcance',{exact:true}).selectOption('custom');
  await editor.getByLabel('Alcance — texto original',{exact:true}).fill('1 mi');
  await editor.getByLabel('Alcance',{exact:true}).selectOption('mile');
  await editor.getByLabel('Alcance — quantidade',{exact:true}).fill('2');
  await editor.getByRole('checkbox',{name:'Concentração',exact:true}).uncheck();
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(record).toMatchObject({revision:5,definition:{
    castingTime:'10 minutes (only at night (during a new moon))',range:'2 mi',duration:'Up to 5 minutes',concentration:false
  }});
  await editor.getByRole('checkbox',{name:'Concentração',exact:true}).check();
  await editor.getByLabel('Duração',{exact:true}).selectOption('special');
  await editor.getByLabel('Condição de duração',{exact:true}).fill('until the ritual ends');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(record).toMatchObject({revision:6,definition:{duration:'Special (until the ritual ends)',concentration:true}});
  await editor.getByLabel('Duração',{exact:true}).selectOption('instant');
  // An explicit switch to Instantaneous should not retain a concentration flag.
  // The authored qualifier is retained until the author removes it.
  await editor.getByLabel('Condição de duração',{exact:true}).fill('');
  await expect(editor.getByRole('checkbox',{name:'Concentração',exact:true})).not.toBeChecked();
  await expect(editor.getByRole('checkbox',{name:'Concentração',exact:true})).toBeDisabled();
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(record).toMatchObject({revision:7,definition:{duration:'Instantaneous',concentration:false}});
  const rangeQuantity=editor.getByLabel('Alcance — quantidade',{exact:true});
  await rangeQuantity.clear();
  await expect(rangeQuantity).toHaveValue('');
  await rangeQuantity.fill('0.0000002');
  expect(await rangeQuantity.evaluate(el=>(el as HTMLInputElement).checkValidity())).toBe(true);
  await editor.getByLabel('Duração',{exact:true}).selectOption('minute');
  await editor.getByLabel('Duração — quantidade',{exact:true}).fill('1.5');
  await editor.getByLabel('Tempo de conjuração — quantidade',{exact:true}).fill('0.5');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(record).toMatchObject({revision:8,definition:{
    castingTime:'0.5 minutes (only at night (during a new moon))',
    range:'0.0000002 mi',duration:'1.5 minutes',concentration:false
  }});
  await expect(editor.getByLabel('Alcance',{exact:true})).toHaveValue('mile');



  await editor.getByRole('region',{name:'Conjuração',exact:true}).scrollIntoViewIfNeeded();
  await captureStep(sheet, 'spell-casting-selectors.png');
});

test('GM edits a feat description and a real native grant, then publishes the definition', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'feat', 'Talento de teste');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('region', { name: 'Talentos', exact: true }).getByRole('button', { name: 'Editar: Talento de teste' }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Talento de teste', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar talento' });
  await editor.getByRole('tab', { name: 'Descrição' }).click();
  await editor.getByLabel('Descrição', { exact: true }).fill('Descrição editada');
  await editor.getByRole('tab', { name: /^Progressão/ }).click();
  const grants = editor.getByRole('region', { name: 'Concessões', exact: true });
  await grants.getByRole('button', { name: 'Adicionar em Concessões' }).click();
  await grants.getByLabel('Tipo a adicionar', { exact: true }).selectOption({ label: 'Aumento de atributo' });
  await grants.getByLabel('Atributo', { exact: true }).selectOption({ label: 'Força' });
  await grants.getByLabel('Quantidade', { exact: true }).fill('1');
  await grants.getByLabel('Máximo', { exact: true }).fill('20');
  await grants.getByRole('button', { name: 'Opções de Aumento de atributo', exact: true }).click();
  await gm.page.getByRole('menuitem', { name: 'Duplicar', exact: true }).click();
  await expect(grants.getByRole('button', { name: 'Aumento de atributo', exact: true })).toHaveCount(2);
  await grants.getByRole('button', { name: 'Remover Aumento de atributo', exact: true }).last().click();
  await expect(grants.getByRole('button', { name: 'Aumento de atributo', exact: true })).toHaveCount(1);
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({
    revision: 2, definition: { description: 'Descrição editada', grants: [{ kind: 'ability_increase', ability: 'str', amount: 1, max: 20 }] },
  });
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(r => r.definition.name)).toEqual(['Talento de teste']);
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  await gm.page.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await gm.page.getByRole('dialog', { name: 'Homebrew', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  await library.getByRole('button', { name: 'Ver todas as entradas' }).click();
  await library.getByLabel('Buscar no compêndio').fill('Talento de teste');
  await library.locator('.compendium-sheet-card').filter({ has: gm.page.getByText('Talento de teste', { exact: true }) }).dblclick();
  const publicSheet = gm.page.getByRole('dialog', { name: 'Talento de teste', exact: true });
  await publicSheet.getByRole('tab', { name: /^Progressão/ }).click();
  const publicGrants = publicSheet.getByRole('region', { name: 'Concessões', exact: true });
  await publicGrants.getByRole('button', { name: 'Aumento de atributo', exact: true }).click();
  await expect(publicGrants.getByText('20', { exact: true })).toBeVisible();
  await expect(publicGrants.getByRole('button', { name: 'Adicionar em Concessões' })).toHaveCount(0);
  await expect(publicSheet.getByTitle('Alternar para Modo Edição')).toHaveCount(0);
});

test('GM copies an SRD creature, sees the stat block preview and publishes it (note 0240)', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'creature', 'Goblin chefe', 'Goblin Warrior');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const section = win.getByRole('region', { name: 'Criaturas', exact: true });
  await section.getByRole('button', { name: 'Editar: Goblin chefe' }).click();

  // A ficha de NPC do Tidy abre na aba "Editar"; o bloco é a prévia montada pelo Host.
  const sheet = gm.page.getByRole('dialog', { name: 'Goblin chefe' });
  const editor = sheet.getByRole('region', { name: 'Editar criatura' });
  await editor.getByLabel('CA', { exact: true }).fill('18');
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { ac: 18 } });
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(gm)).content).map(r => r.definition.name)).toEqual(['Goblin chefe']);
  expect(publishedContent((await stateOf(player)).content)).toEqual([]);

  // O jogador não pode pesquisar o bestiário.
  const found = await player.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.searchMonsters('Goblin chefe'));
  expect(found).toMatchObject({ ok: true, value: [] });
});

test('GM copies an SRD trap, edits its trigger and the trap panel lists it once published (note 0243)', async ({ table: { gm } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'trap', 'Fosso de lanças', 'Spiked Pit');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const section = win.getByRole('region', { name: 'Armadilhas', exact: true });
  await section.getByRole('button', { name: 'Editar: Fosso de lanças' }).click();

  const sheet = gm.page.getByRole('dialog', { name: 'Fosso de lanças', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar armadilha' });
  await editor.getByLabel('Gatilho', { exact: true }).fill('Alguém pisa na tampa falsa.');
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { trigger: 'Alguém pisa na tampa falsa.' } });
  const traps = async () => {
    const result = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.traps());
    return result.ok ? result.value.map(trap => trap.name) : [];
  };
  expect(await traps()).not.toContain('Fosso de lanças');
  await editor.getByRole('button', { name: 'Publicar' }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(traps).toContain('Fosso de lanças');
});

test('GM exports homebrew to a file and imports it back, replacing and adding entries (note 0247)', async ({ table: { gm, player } }) => {
  const file = test.info().outputPath('homebrew.json');
  // Os diálogos do sistema não abrem no teste: os dois devolvem o mesmo arquivo.
  await gm.app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: path });
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
  }, file);
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'spell', 'Bola azul', 'Fireball');
  const homebrewWin = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  const spells = homebrewWin.getByRole('region', { name: 'Magias', exact: true });
  await expect(spells.getByRole('button', { name: 'Editar: Bola azul' })).toBeVisible();

  await homebrewWin.getByRole('button', { name: 'Importar…' }).click();
  const importWin = gm.page.getByRole('dialog', { name: 'Importar e pacotes', exact: true });
  await importWin.getByRole('button', { name: 'Exportar JSON', exact: true }).click();
  const exporter = importWin.getByRole('region', { name: 'Exportar homebrew JSON' });
  await exporter.getByRole('button', { name: 'Exportar 1 entrada' }).click();
  await expect(exporter.getByText('1 entrada exportada.')).toBeVisible();
  const exported = JSON.parse(await readFile(file, 'utf8')) as { format: string; entries: { kind: string; definition: { id: string; name: string } }[] };
  expect(exported).toMatchObject({ format: 'vtt-homebrew', entries: [{ kind: 'spell', definition: { name: 'Bola azul' } }] });

  // Outra mesa teria a mesma magia mudada e ainda não teria a segunda.
  const [record] = Object.values((await stateOf(gm)).content ?? {});
  if (!record || record.kind !== 'spell') throw new Error('spell draft missing');
  const renamed = await gm.page.evaluate(async ({ id, definition }) => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'content.update', data: { id, expectedRevision: 1, content: { kind: 'spell', definition: { ...definition, name: 'Bola roxa' } } },
  }), { id: record.id, definition: record.definition });
  expect(renamed).toMatchObject({ ok: true, value: { status: 'applied' } });
  const first = exported.entries[0];
  if (!first) throw new Error('entry missing');
  exported.entries.push({ ...first, definition: { ...first.definition, id: 'homebrew_bola_verde', name: 'Bola verde' } });
  await writeFile(file, JSON.stringify(exported), 'utf8');

  await importWin.getByRole('button', { name: 'Importar JSON', exact: true }).click();
  const importer = importWin.getByRole('region', { name: 'Importar homebrew JSON' });
  await importer.getByRole('button', { name: 'Escolher arquivo…' }).click();
  const existing = importer.getByLabel('Magia: Bola azul');
  await expect(existing).toHaveValue('skip');
  await expect(importer.getByText('Já existe na campanha (rascunho)')).toBeVisible();
  await expect(importer.getByLabel('Magia: Bola verde')).toHaveValue('create');
  await existing.selectOption({ label: 'Substituir a da campanha' });
  await importer.getByRole('button', { name: 'Importar 2 entradas' }).click();
  await expect(importer.getByText('2 entradas importadas.')).toBeVisible();

  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})
    .map(r => [r.definition.name, r.status, r.revision]).sort()).toEqual([['Bola azul', 'draft', 3], ['Bola verde', 'draft', 1]]);
  // Tudo entra como rascunho: nada chega aos jogadores antes de publicar.
  expect(publishedContent((await stateOf(player)).content)).toEqual([]);
});

test('GM edits the rules of a published item and the player copy adjusts (note 0248)', async ({ table: { gm, player } }) => {
  const created = await gm.page.evaluate(async () => {
    const vtt = (window as unknown as { vtt: VttApi }).vtt;
    const template = await vtt.contentTemplate({ kind: 'item', id: 'ring_of_protection' });
    if (!template.ok || template.value?.kind !== 'item') return 'template missing';
    const create = await vtt.sendIntent({ kind: 'content.create', data: { content: { kind: 'item', definition: { ...template.value.definition, id: 'homebrew_ring', name: 'Anel da casa' } } } });
    return create.ok ? create.value.status : create.error.message;
  });
  expect(created).toBe('applied');
  const [draft] = Object.values((await stateOf(gm)).content ?? {});
  if (!draft) throw new Error('draft missing');
  const published = await gm.page.evaluate(async (id) => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'content.publish', data: { id, expectedRevision: 1 } }), draft.id);
  expect(published).toMatchObject({ ok: true, value: { status: 'applied' } });

  // O jogador guarda o anel equipado e sintonizado.
  const send = (intent: Parameters<VttApi['sendIntent']>[0]) => player.page.evaluate(async (i) => (window as unknown as { vtt: VttApi }).vtt.sendIntent(i), intent);
  await send({ kind: 'character.create', data: { name: 'Thorin' } });
  await expect.poll(async () => Object.keys((await stateOf(player)).characters).length).toBe(1);
  const characterId = Object.keys((await stateOf(player)).characters)[0] ?? '';
  await send({ kind: 'inventory.add', data: { characterId, itemId: 'homebrew_ring' } });
  const copy = async () => (await stateOf(player)).characters[characterId]?.inventory.items.find(e => e.itemId === 'homebrew_ring');
  await expect.poll(copy).toBeDefined();
  const instanceId = (await copy())?.instanceId ?? '';
  expect(await send({ kind: 'inventory.update', data: { characterId, instanceId, equipped: true, attuned: true } })).toMatchObject({ ok: true, value: { status: 'applied' } });

  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('region', { name: 'Itens', exact: true }).getByRole('button', { name: 'Editar regras: Anel da casa' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Anel da casa', exact: true }).getByRole('region', { name: 'Editar item' });
  await editor.getByRole('tab', { name: /^Efeitos/ }).click();
  await editor.getByRole('button', { name: 'Remover Sintonização' }).click();
  await editor.getByLabel('Ativação', { exact: true }).selectOption({ label: 'Equipado' });

  // Antes de salvar, o mestre vê o que muda em cada cópia.
  await editor.getByRole('button', { name: 'Salvar' }).click();
  await confirm(gm, 'Salvar', 'Thorin: a sintonização foi desfeita');
  await expect.poll(async () => (await copy())?.attuned).toBe(false);
  expect(await copy()).toMatchObject({ instanceId, equipped: true });
  expect(publishedContent((await stateOf(player)).content)).toMatchObject([{ revision: 2, definition: { activation: 'equipped' } }]);
});


test('GM edits a draft physical item in the native rules sheet and publishes it', async ({ table: { gm, player } },info) => {
  const created = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'content.create', data: { content: { kind: 'item', definition: { id: 'homebrew_kit', name: 'Kit de teste', kind: 'gear', weight: 1, activation: 'carried', effects: [], consumable: false, contents: [] } } },
  }));
  expect(created).toMatchObject({ ok: true, value: { status: 'applied' } });
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('region', { name: 'Itens', exact: true }).getByRole('button', { name: 'Editar ficha: Kit de teste' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Kit de teste', exact: true }).getByRole('region', { name: 'Editar item' });
  await expect(editor.getByLabel('Peso (lb)', { exact: true })).toBeVisible();
  await editor.getByLabel('Peso (lb)', { exact: true }).fill('3');
  await editor.getByLabel('Valor', {exact:true}).fill('12');
  await editor.getByLabel('Moeda', {exact:true}).selectOption('sp');
  // Classification now lives in Details alongside the category/subtype.
  await editor.getByLabel('Consumível', {exact:true}).check();
  await expect(editor.getByLabel('Categoria de consumível', {exact:true})).toBeVisible();
  if(process.env.E2E_CAPTURE_ITEM_SHEET==='1') await editor.screenshot({path:info.outputPath('item-definition-details.png')});
  await editor.getByRole('tab', { name: /^Atividades/ }).click();
  await editor.getByRole('button', {name:'Adicionar Ao usar', exact:true}).click();
  const parts = editor.getByRole('region', {name:'Partes da atividade',exact:true});
  await parts.getByRole('button', {name:'Adicionar em Partes da atividade'}).click();
  await parts.getByLabel('Tipo a adicionar',{exact:true}).selectOption({label:'Cura'});
  await parts.getByLabel('Dados',{exact:true}).fill('2d6');
  await parts.getByLabel('Pontos de vida temporários',{exact:true}).check();
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({revision: 2, definition: { weight: 3, cost:{amount:12,coin:'sp'}, consumable:true, use:{parts:[{kind:'heal',dice:'2d6',temporary:true}]}}});
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content)).toMatchObject([{ definition: { id: 'homebrew_kit', weight: 3, use:{parts:[{kind:'heal',dice:'2d6',temporary:true}]} } }]);
});

test('native weapon editor exposes linked physical fields directly', async ({table:{gm}},info)=>{
  const created=await gm.page.evaluate(async()=> (window as unknown as {vtt:VttApi}).vtt.sendIntent({
    kind:'content.create',data:{content:{kind:'item',definition:{id:'homebrew_weapon_test',name:'Lança de teste',kind:'weapon',category:'simple',attackKind:'melee',damage:{dice:'1d6',type:'piercing'},properties:[],mastery:'sap',effects:[],activation:'equipped'}}}
  }));
  expect(created).toMatchObject({ok:true,value:{status:'applied'}});
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  await gm.page.getByRole('button',{name:'Editar ficha: Lança de teste'}).click();
  const editor=gm.page.getByRole('dialog',{name:'Lança de teste',exact:true}).getByRole('region',{name:'Editar item'});
  await editor.getByLabel('Dano base',{exact:true}).fill('1d8');
  await editor.getByLabel('Versátil',{exact:true}).check();
  await editor.getByLabel('Dano com duas mãos',{exact:true}).fill('1d10');
  await editor.getByLabel('Arremesso',{exact:true}).check();
  await editor.getByLabel('Alcance normal (ft)',{exact:true}).fill('20');
  await editor.getByLabel('Alcance longo (ft)',{exact:true}).fill('60');
  await editor.getByLabel('Alcance corpo a corpo (ft)',{exact:true}).fill('10');
  if(process.env.E2E_CAPTURE_ITEM_SHEET==='1') await editor.screenshot({path:info.outputPath('weapon-definition-details.png')});
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{})[0]).toMatchObject({definition:{damage:{dice:'1d8'},properties:['versatile','thrown'],versatileDice:'1d10',range:{normal:20,long:60},reach:10}});
  await editor.getByLabel('Versátil',{exact:true}).uncheck();
  await expect(editor.getByLabel('Dano com duas mãos',{exact:true})).toHaveCount(0);
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{})[0]?.definition).not.toHaveProperty('versatileDice');
});

test('GM publishes a native loot definition and filters by its category and rarity', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('button', { name: 'Criar novo', exact: true }).click();
  await win.getByRole('group', { name: 'Tipo de conteúdo' }).getByRole('button', { name: CONTENT_KIND_LABEL.item, exact: true }).click();
  const creator = win.getByRole('region', { name: 'Criar conteúdo homebrew' });
  await creator.getByLabel('Nome', { exact: true }).fill('Jade do Sol');
  await creator.getByLabel('Tipo inicial', { exact: true }).selectOption('loot');
  await creator.getByRole('button', { name: 'Criar rascunho' }).click();
  await win.getByRole('button', { name: 'Catálogo', exact: true }).click();
  await win.getByRole('region', { name: 'Itens', exact: true }).getByRole('button', { name: 'Editar ficha: Jade do Sol' }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Jade do Sol', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar item' });
  await editor.getByLabel('Categoria de saque', { exact: true }).selectOption({ label: 'Gema' });
  await editor.getByLabel('Subtipo de saque', { exact: true }).fill('Lapidação antiga');
  await editor.getByLabel('Raridade', { exact: true }).selectOption({ label: 'Raro' });
  await editor.getByRole('tab', { name: 'Descrição', exact: true }).click();
  await editor.getByLabel('Descrição', { exact: true }).fill('Texto completo da joia.');
  await editor.getByLabel('Descrição de Chat', { exact: true }).fill('Uma joia de jade.');
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content)).toMatchObject([{ definition: { name: 'Jade do Sol', lootType: 'gem', lootSubtype: 'Lapidação antiga', rarity: 'rare', chatDescription: 'Uma joia de jade.' } }]);
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  await gm.page.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await gm.page.getByRole('dialog', { name: 'Homebrew', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  await library.getByRole('button', { name: 'Ver todas as entradas' }).click();
  await library.getByLabel('Categoria').selectOption('items');
  await library.getByRole('button', { name: 'Filtros', exact: true }).click();
  await library.getByLabel('Tipo de item').selectOption('loot');
  await library.getByLabel('Tipo de saque', { exact: true }).selectOption('gem');
  await library.getByLabel('Raridade').selectOption('rare');
  const card = library.locator('.compendium-sheet-card').filter({ has: gm.page.getByText('Jade do Sol', { exact: true }) });
  await expect(card).toContainText('Saque · Gema');
  await card.dblclick();
  const publicSheet = gm.page.getByRole('dialog', { name: 'Jade do Sol', exact: true });
  await expect(publicSheet).toContainText('Lapidação antiga');
  await publicSheet.getByRole('button', { name: 'Compartilhar descrição no chat' }).click();
  await expect.poll(async () => (await stateOf(gm)).chat.findLast(entry => entry.kind === 'message')).toMatchObject({ text: 'Item: Jade do Sol\n\nRaridade: Raro\n\nUma joia de jade.' });
});

test('GM publishes a classified consumable and filters by its declared subtype', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('button', { name: 'Criar novo', exact: true }).click();
  await win.getByRole('group', { name: 'Tipo de conteúdo' }).getByRole('button', { name: CONTENT_KIND_LABEL.item, exact: true }).click();
  const creator = win.getByRole('region', { name: 'Criar conteúdo homebrew' });
  await creator.getByLabel('Nome', { exact: true }).fill('Flecha Azul');
  await creator.getByLabel('Tipo inicial', { exact: true }).selectOption('consumable');
  await creator.getByRole('button', { name: 'Criar rascunho' }).click();
  await win.getByRole('button', { name: 'Catálogo', exact: true }).click();
  await win.getByRole('region', { name: 'Itens', exact: true }).getByRole('button', { name: 'Editar ficha: Flecha Azul' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Flecha Azul', exact: true }).getByRole('region', { name: 'Editar item' });
  await editor.getByLabel('Categoria de consumível', { exact: true }).selectOption('ammo');
  await editor.getByLabel('Subtipo de consumível', { exact: true }).selectOption('arrow');
  await editor.getByLabel('Categoria de consumível', { exact: true }).selectOption('food');
  await expect(editor.getByLabel('Subtipo de consumível', { exact: true })).toHaveCount(0);
  await editor.getByLabel('Categoria de consumível', { exact: true }).selectOption('ammo');
  await expect(editor.getByLabel('Subtipo de consumível', { exact: true })).toHaveValue('');
  await editor.getByLabel('Subtipo de consumível', { exact: true }).selectOption('arrow');
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content)).toMatchObject([{ definition: { name: 'Flecha Azul', consumable: true, consumableType: 'ammo', consumableSubtype: 'arrow' } }]);
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  await gm.page.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await gm.page.getByRole('dialog', { name: 'Homebrew', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  const library = gm.page.getByRole('region', { name: 'Biblioteca do compêndio' });
  await library.getByRole('button', { name: 'Ver todas as entradas' }).click();
  await library.getByLabel('Categoria').selectOption('items');
  await library.getByRole('button', { name: 'Filtros', exact: true }).click();
  await library.getByLabel('Tipo de item').selectOption('consumable');
  await library.getByLabel('Tipo de consumível', { exact: true }).selectOption('ammo');
  await library.getByLabel('Subtipo de consumível', { exact: true }).selectOption('arrow');
  const card = library.locator('.compendium-sheet-card').filter({ has: gm.page.getByText('Flecha Azul', { exact: true }) });
  await expect(card).toContainText('Consumível · Munição');
  await card.dblclick();
  await expect(gm.page.getByRole('dialog', { name: 'Flecha Azul', exact: true })).toContainText('Flecha');
});

test('native definition edits the actual proficiency category and shows the published rule', async ({table:{gm,player}}) => {
  const created=await gm.page.evaluate(async()=> (window as unknown as {vtt:VttApi}).vtt.sendIntent({
    kind:'content.create',data:{content:{kind:'item',definition:{
      id:'homebrew_proficiency_kit',name:'Kit de perícia',kind:'gear',activation:'carried',consumable:false,contents:[],
      description:'**Texto base**',effects:[{type:'grant_proficiency',category:'armor',id:'shield'}],
    }}},
  }));
  expect(created).toMatchObject({ok:true,value:{status:'applied'}});
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  const hub=gm.page.getByRole('dialog',{name:'Homebrew',exact:true});
  await hub.getByRole('region',{name:'Itens',exact:true}).getByRole('button',{name:'Editar ficha: Kit de perícia'}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Kit de perícia',exact:true});
  await sheet.getByRole('tab',{name:'Descrição',exact:true}).click();
  await sheet.getByLabel('Descrição',{exact:true}).fill('**Treinamento** em perícia.');
  await sheet.getByRole('region',{name:'Seção: Descrição',exact:true}).getByRole('button',{name:'Prévia',exact:true}).click();
  await expect(sheet.locator('strong').filter({hasText:'Treinamento'})).toBeVisible();
  await sheet.getByRole('tab',{name:/^Efeitos/}).click();
  const effects=sheet.getByRole('region',{name:'Efeitos',exact:true});
  await effects.getByRole('button',{name:'Proficiência concedida: Escudos',exact:true}).click();
  await effects.getByLabel('Tipo',{exact:true}).selectOption({label:'Proficiência concedida: Perícia'});
  await effects.getByLabel('Identificador',{exact:true}).selectOption({label:'Arcanismo'});
  await sheet.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{}).find(entry=>entry.definition.id==='homebrew_proficiency_kit')).toMatchObject({
    revision:2,definition:{description:'**Treinamento** em perícia.',effects:[{type:'grant_proficiency',category:'skill',id:'arcana'}]},
  });
  await sheet.getByRole('button',{name:'Publicar',exact:true}).click();
  await confirm(gm,'Publicar');
  await expect.poll(async()=>publishedContent((await stateOf(player)).content)).toMatchObject([{definition:{id:'homebrew_proficiency_kit'}}]);
  await expect(player.page.locator('#tool-catalog, .compendium-panel')).toHaveCount(0);
  await gm.page.getByRole('button', { name: 'Fechar ficha', exact: true }).click();
  await gm.page.getByRole('dialog', { name: 'Homebrew', exact: true }).getByRole('button', { name: 'Fechar', exact: true }).click();
  const library=gm.page.getByRole('region',{name:'Biblioteca do compêndio'});
  await library.getByRole('button',{name:'Ver todas as entradas'}).click();
  await library.getByLabel('Buscar no compêndio').fill('Kit de perícia');
  await library.locator('.compendium-sheet-card').filter({has:gm.page.getByText('Kit de perícia',{exact:true})}).dblclick();
  const publicSheet=gm.page.getByRole('dialog',{name:'Kit de perícia',exact:true});
  await expect(publicSheet.locator('strong').filter({hasText:'Treinamento'})).toBeVisible();
  await publicSheet.getByRole('tab',{name:/^Efeitos/}).click();
  await publicSheet.getByRole('button',{name:'Proficiência concedida: Arcanismo',exact:true}).click();
  await expect(publicSheet.locator('dd').filter({hasText:'Arcanismo'})).toBeVisible();
  await expect(publicSheet.getByRole('tab',{name:/^Progressão/})).toHaveCount(0);
});

test('GM configures the activation and unit consumption of a named activity in the native item editor', async ({ table: { gm, player } }) => {
  const created = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'content.create', data: { content: { kind: 'item', definition: {
      id: 'homebrew_medical_kit', name: 'Kit médico', kind: 'gear', activation: 'carried', effects: [], consumable: false, contents: [],
      activities: [{ id: 'bandage', name: 'Curativo', activation: 'carried', time: 'action', quantity: 1, use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } }],
    } } },
  }));
  expect(created).toMatchObject({ ok: true, value: { status: 'applied' } });
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const hub = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await hub.getByRole('region', { name: 'Itens', exact: true }).getByRole('button', { name: 'Editar ficha: Kit médico' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Kit médico', exact: true }).getByRole('region', { name: 'Editar item' });
  await editor.getByRole('tab', { name: /^Atividades/ }).click();
  const activities = editor.getByRole('region', { name: 'Atividades de uso', exact: true });
  await activities.getByRole('button', { name: 'Curativo', exact: true }).click();
  await activities.getByLabel('Ativação', { exact: true }).selectOption({ label: 'Equipado' });
  await activities.getByLabel('Quantidade', { exact: true }).fill('2');
  const costs = activities.getByRole('region', { name: 'Custos adicionais', exact: true });
  await costs.getByRole('button', { name: 'Adicionar em Custos adicionais' }).click();
  await costs.getByLabel('Tipo a adicionar', { exact: true }).selectOption({ label: 'Material do inventário' });
  await costs.getByLabel('Item', { exact: true }).selectOption({ label: 'Rope' });
  await costs.getByLabel('Quantidade', { exact: true }).fill('3');
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { activities: [{ id: 'bandage', activation: 'equipped', quantity: 2, costs: [{ kind: 'material', itemId: 'rope', quantity: 3 }] }] } });
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content)).toMatchObject([{ definition: { activities: [{ id: 'bandage', quantity: 2, costs: [{ kind: 'material', itemId: 'rope', quantity: 3 }] }] } }]);
});

test('GM configures independent activity uses in the native item editor', async ({ table: { gm, player } }) => {
  const created = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'content.create', data: { content: { kind: 'item', definition: {
      id: 'homebrew_medical_kit', name: 'Kit médico', kind: 'gear', activation: 'carried', effects: [], consumable: false, contents: [],
      activities: [{ id: 'bandage', name: 'Curativo', activation: 'carried', time: 'action', quantity: 0, use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } }, { id: 'inspect', name: 'Inspeção', activation: 'carried', quantity: 0, use: { targets: 'one', parts: [{ kind: 'heal', dice: '1d4' }] } }],
    } } },
  }));
  expect(created).toMatchObject({ ok: true, value: { status: 'applied' } });
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  const hub = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await hub.getByRole('region', { name: 'Itens', exact: true }).getByRole('button', { name: 'Editar ficha: Kit médico' }).click();
  const editor = gm.page.getByRole('dialog', { name: 'Kit médico', exact: true }).getByRole('region', { name: 'Editar item' });
  await editor.getByRole('tab', { name: /^Atividades/ }).click();
  const activities = editor.getByRole('region', { name: 'Atividades de uso', exact: true });
  await activities.getByRole('button', { name: 'Curativo', exact: true }).click();
  await activities.getByLabel('Ativação', { exact: true }).selectOption({ label: 'Equipado' });
  await activities.getByLabel('Quantidade', { exact: true }).fill('0');
  const costs = activities.getByRole('region', { name: 'Custos adicionais', exact: true });
  await costs.getByRole('button', { name: 'Adicionar em Custos adicionais' }).click();
  await costs.getByLabel('Tipo a adicionar', { exact: true }).selectOption({ label: 'Material do inventário' });
  await costs.getByLabel('Item', { exact: true }).selectOption({ label: 'Rope' });
  await costs.getByLabel('Quantidade', { exact: true }).fill('3');
  await activities.getByRole('button', { name: 'Inspeção', exact: true }).click();
  await activities.getByRole('button', { name: 'Adicionar Usos', exact: true }).click();
  await activities.getByLabel('Máximo', { exact: true }).fill('2');
  await activities.getByLabel('Recuperação', { exact: true }).selectOption({ label: 'Descanso curto' });
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {})[0]).toMatchObject({ revision: 2, definition: { activities: [{ id: 'bandage', activation: 'equipped', quantity: 0, costs: [{ kind: 'material', itemId: 'rope', quantity: 3 }] }, { id: 'inspect', uses: { max: 2, recovery: 'short_rest' } }] } });
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content)).toMatchObject([{ definition: { activities: [{ id: 'bandage', quantity: 0, costs: [{ kind: 'material', itemId: 'rope', quantity: 3 }] }, { id: 'inspect', uses: { max: 2, recovery: 'short_rest' } }] } }]);
});


test('GM configures and delivers an equipment advancement through the native sheets', async ({ table: { gm, player } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'background', 'Soldado equipado', 'Soldier');
  const win = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await win.getByRole('region', { name: 'Antecedentes', exact: true }).getByRole('button', { name: 'Editar: Soldado equipado' }).click();
  const editorSheet = gm.page.getByRole('dialog', { name: 'Soldado equipado', exact: true });
  const editor = editorSheet.getByRole('region', { name: 'Editar antecedente' });
  await editor.getByRole('tab', { name: /^Progressão/ }).click();
  const levels = editor.getByRole('region', { name: 'Concessões por nível', exact: true });
  await levels.getByRole('button', { name: 'Nível 1', exact: true }).click();
  const grants = levels.getByRole('region', { name: 'Concessões', exact: true });
  await grants.getByRole('button', { name: 'Adicionar em Concessões' }).click();
  await grants.getByLabel('Tipo a adicionar', { exact: true }).selectOption({ label: 'Concessão de equipamento' });
  await grants.getByLabel('Nome', { exact: true }).fill('Kit inicial');
  const equipment = grants.getByRole('region', { name: 'Equipamento', exact: true });
  await equipment.getByRole('button', { name: 'Adicionar em Equipamento', exact: true }).click();
  await equipment.getByLabel('Item', { exact: true }).selectOption({ label: 'Rope' });
  await equipment.getByLabel('Quantidade', { exact: true }).fill('2');
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await editor.getByRole('button', { name: 'Publicar', exact: true }).click();
  await confirm(gm, 'Publicar');
  await expect.poll(async () => publishedContent((await stateOf(player)).content).map(row => row.definition.name)).toContain('Soldado equipado');
  const definition = publishedContent((await stateOf(gm)).content).find(row => row.definition.name === 'Soldado equipado');
  if (!definition || definition.kind !== 'background') throw new Error('Missing background');
  const fixture = CharacterSchema.parse((JSON.parse(await readFile('packages/rules-engine/tests/fixtures/dwarf-fighter-5.json', 'utf8')) as { character: unknown }).character);
  const steps = fixture.steps.map(step => step.kind === 'background' ? { ...step, backgroundId: definition.definition.id, selections: step.selections.map(selection => ({ ...selection, source: { ...selection.source, id: definition.definition.id } })) } : step);
  const created = await player.page.evaluate(() => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'character.create', data: { name: 'Thorin' } }));
  expect(created).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect.poll(async () => Object.values((await stateOf(gm)).characters).find(row => row.name === 'Thorin')?.id).toBeDefined();
  const characterId = Object.values((await stateOf(gm)).characters).find(row => row.name === 'Thorin')?.id;
  if (!characterId) throw new Error('Missing character');
  const updated = await player.page.evaluate(data => (window as unknown as { vtt: VttApi }).vtt.sendIntent({ kind: 'character.update', data }), { characterId, baseScores: fixture.baseScores, steps });
  expect(updated).toMatchObject({ ok: true, value: { status: 'applied' } });
  await expect.poll(async () => (await stateOf(gm)).characters[characterId]?.steps.length).toBe(steps.length);
  await editorSheet.getByRole('button', { name: 'Fechar ficha' }).click();
  await win.getByRole('button', { name: 'Fechar', exact: true }).click();
  await openTool(gm, 'Fichas');
  await gm.page.getByRole('region', { name: 'Personagens' }).getByRole('button', { name: 'Thorin', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Thorin', exact: true });
  await sheet.getByRole('button', { name: 'Alternar para Modo Edição', exact: true }).click();
  await sheet.locator('button[data-tab="features"]').click();
  const awards = sheet.getByRole('region', { name: 'Concessões de equipamento' });
  await expect(awards).toContainText('Rope × 2');
  await awards.getByRole('button', { name: 'Entregar equipamento' }).click();
  await confirm(gm, 'Entregar equipamento');
  await expect.poll(async () => (await stateOf(player)).characters[characterId]?.inventory.items).toMatchObject([{ itemId: 'rope', quantity: 2 }]);
  await expect(awards).toContainText('Entregue');
  await expect(awards.getByRole('button', { name: 'Entregar equipamento' })).toHaveCount(0);
});

test('definition editor localizes advanced choices without changing native identifiers or original content', async ({ table: { gm } }) => {
  const created = await gm.page.evaluate(async () => (window as unknown as { vtt: VttApi }).vtt.sendIntent({
    kind: 'content.create', data: { content: { kind: 'item', definition: {
      id: 'homebrew_locale_kit', name: 'Original Kit', kind: 'gear', activation: 'carried', consumable: false, contents: [],
      description: 'Original source text.', effects: [{ type: 'flat_bonus', target: 'save.dex', value: 2 }],
    } } },
  }));
  expect(created).toMatchObject({ ok: true, value: { status: 'applied' } });
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await gm.page.getByRole('button', { name: 'Editar ficha: Original Kit', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Original Kit', exact: true });
  const weight = sheet.getByLabel('Peso (lb)', { exact: true });
  await weight.fill('-1');
  await expect(sheet.locator('.schema-error').filter({ hasText: 'O valor deve ser maior ou igual a 0.' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Salvar', exact: true })).toBeDisabled();
  await weight.fill('1');
  await sheet.getByRole('tab', { name: /^Efeitos/ }).click();
  const effects = sheet.getByRole('region', { name: 'Efeitos', exact: true });
  await effects.getByRole('button', { name: 'Bônus fixo', exact: true }).click();
  const target = effects.getByLabel('Alvo', { exact: true });
  await expect(target.locator('option:checked')).toHaveText('Salvaguarda de Destreza');
  await target.selectOption({ label: 'Perícia: Prestidigitação' });
  await sheet.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(async () => Object.values((await stateOf(gm)).content ?? {}).find(entry => entry.definition.id === 'homebrew_locale_kit')).toMatchObject({
    revision: 2, definition: { name: 'Original Kit', description: 'Original source text.', effects: [{ type: 'flat_bonus', target: 'skill.sleight_of_hand', value: 2 }] },
  });
});


test('spell details edit per-part target counts and map template fields without losing resolution', async ({hostedTable:{gm}})=>{
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  await createHomebrewDraft(gm,'spell','Explosão dirigida','Fireball');
  const win=gm.page.getByRole('dialog',{name:'Homebrew',exact:true});
  await win.getByRole('button',{name:'Editar: Explosão dirigida',exact:true}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Explosão dirigida',exact:true});
  const editor=sheet.getByRole('region',{name:'Editar magia',exact:true});
  const target=editor.getByRole('group',{name:'Alvos: Salvaguarda',exact:true});
  const area=editor.getByRole('region',{name:'Área de efeito',exact:true});
  await expect(area.getByLabel('Forma da área',{exact:true})).toHaveValue('sphere');
  await expect(area.getByLabel('Raio (ft)',{exact:true})).toHaveValue('20');
  await target.getByRole('checkbox',{name:'Limitar alvos',exact:true}).check();
  await target.getByLabel('Máximo de alvos',{exact:true}).fill('21');
  await expect(editor.getByRole('button',{name:'Salvar',exact:true})).toBeDisabled();
  await target.getByLabel('Máximo de alvos',{exact:true}).fill('3');
  await target.getByLabel('+ por círculo acima',{exact:true}).fill('3');
  await expect(editor.getByRole('button',{name:'Salvar',exact:true})).toBeDisabled();
  await expect(target.getByText('Quantidade escalada excede o limite de 20 alvos/aplicações')).toBeVisible();
  await target.getByLabel('+ por círculo acima',{exact:true}).fill('1');
  await area.getByLabel('Quantidade de áreas',{exact:true}).selectOption('2');
  await area.getByLabel('Forma da área',{exact:true}).selectOption('cylinder');
  await expect(area.getByLabel('Raio (ft)',{exact:true})).toHaveValue('20');
  await expect(area.getByLabel('Quantidade de áreas',{exact:true})).toHaveValue('2');
  await area.getByLabel('Altura (ft)',{exact:true}).fill('30');
  await expect(area.getByText('A altura é descritiva', {exact:false})).toBeVisible();
  await area.getByLabel('Forma da área',{exact:true}).selectOption('line');
  await expect(area.getByLabel('Quantidade de áreas',{exact:true})).toHaveCount(0);
  await area.getByLabel('Comprimento (ft)',{exact:true}).fill('60');
  await area.getByLabel('Largura (ft)',{exact:true}).fill('7');
  await expect(editor.getByRole('button',{name:'Salvar',exact:true})).toBeDisabled();
  await area.getByLabel('Largura (ft)',{exact:true}).fill('10');
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  const record=async()=>Object.values((await stateOf(gm)).content??{}).find(row=>row.definition.name==='Explosão dirigida');
  await expect.poll(record).toMatchObject({revision:2,definition:{area:{shape:'line',length:60,width:10},resolution:[{kind:'save',count:{base:3,perSlot:1},damage:[{dice:'8d6'}]}]}});
  await area.scrollIntoViewIfNeeded();
  await captureStep(sheet, 'spell-target-area-editor.png');
  await area.getByLabel('Forma da área',{exact:true}).selectOption('');
  await target.getByRole('checkbox',{name:'Limitar alvos',exact:true}).uncheck();
  await editor.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>{const r=await record();return r?.kind==='spell'?{area:r.definition.area,count:r.definition.resolution[0]?.count}:null;}).toEqual({area:undefined,count:undefined});
});


test('spell Effects edits native activity declarations and shows them in play mode', async ({ hostedTable: { gm } }) => {
  await openTool(gm, 'Compêndio');
  await gm.page.getByRole('button', { name: 'Homebrew', exact: true }).click();
  await createHomebrewDraft(gm, 'spell', 'Proteção revisada', 'Shield of Faith');
  const hub = gm.page.getByRole('dialog', { name: 'Homebrew', exact: true });
  await hub.getByRole('button', { name: 'Editar: Proteção revisada', exact: true }).click();
  const sheet = gm.page.getByRole('dialog', { name: 'Proteção revisada', exact: true });
  const editor = sheet.getByRole('region', { name: 'Editar magia', exact: true });
  await editor.getByRole('tab', { name: /^Efeitos/ }).click();
  const panel = editor.locator('.tidy-tab[data-tab="effects"]');
  const effects = panel.getByRole('region', { name: 'Efeitos', exact: true });
  await effects.getByRole('button', { name: 'Bônus fixo', exact: true }).click();
  await effects.getByRole('spinbutton', { name: 'Valor', exact: true }).fill('3');
  await expect(editor.getByRole('button', { name: 'Salvar', exact: true })).toBeEnabled();
  await captureStep(sheet, 'spell-effects-editor.png');
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  const record = async () => Object.values((await stateOf(gm)).content ?? {}).find(entry => entry.definition.name === 'Proteção revisada');
  await expect.poll(record).toMatchObject({ revision: 2, definition: { resolution: [{ kind: 'buff', effects: [{ type: 'flat_bonus', target: 'ac', value: 3 }] }] } });
  await sheet.getByTitle('Alternar para Modo Jogo').click();
  const row = panel.getByRole('button', { name: /^Bônus fixo/ });
  await expect(row).toBeVisible();
  await row.click();
  await expect(panel.locator('[data-tidy-sheet-part="effect-summary"]')).toContainText('CA');
  await expect(panel.locator('[data-tidy-sheet-part="effect-summary"]')).toContainText('3');
  await expect(panel.getByRole('button', { name: 'Criar efeito' })).toHaveCount(0);
  await captureStep(sheet, 'spell-effects-play.png');
  await sheet.getByTitle('Alternar para Modo Edição').click();
  await panel.getByLabel('Nova parte de efeito').selectOption('condition');
  await panel.getByRole('button', { name: 'Adicionar parte de efeito', exact: true }).click();
  const conditions = panel.getByRole('region', { name: 'Efeitos: Condições', exact: true });
  await conditions.getByRole('checkbox', { name: 'Invisível', exact: true }).check();
  await editor.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect.poll(record).toMatchObject({ revision: 3, definition: { resolution: [
    { kind: 'buff', effects: [{ type: 'flat_bonus', target: 'ac', value: 3 }] },
    { kind: 'condition', label: 'Condições', conditions: ['invisible'] },
  ] } });
  await sheet.getByTitle('Alternar para Modo Jogo').click();
  await expect(panel.getByRole('button', { name: /^Invisível/ })).toBeVisible();

});
