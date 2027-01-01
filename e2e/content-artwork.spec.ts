import { writeFile } from 'node:fs/promises';
import type { VttApi } from '../src/shared/ipc';
import { captureStep, confirm, expect, openTool, test } from './support/app';
import { stateOf } from './support/map';

test('native definition artwork is staged, published, downloaded by a player, and removable',async({table:{gm,player}},info)=>{
  const created=await gm.page.evaluate(async()=> (window as unknown as {vtt:VttApi}).vtt.sendIntent({kind:'content.create',data:{content:{kind:'item',definition:{id:'homebrew_artwork_kit',name:'Kit ilustrado',kind:'gear',weight:1,activation:'equipped',effects:[],consumable:false,contents:[]}}}}));
  expect(created).toMatchObject({ok:true,value:{status:'applied'}});
  const file=info.outputPath('artwork.png');
  const png=await gm.app.evaluate(({nativeImage})=>nativeImage.createFromBitmap(Buffer.from([255,0,0,255,0,255,0,255]),{width:2,height:1}).toPNG().toString('base64'));
  await writeFile(file,Buffer.from(png,'base64'));
  await gm.app.evaluate(({dialog},path)=>{dialog.showOpenDialog=()=>Promise.resolve({canceled:false,filePaths:[path]});},file);
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  const hub=gm.page.getByRole('dialog',{name:'Homebrew',exact:true});
  await hub.getByRole('region',{name:'Itens',exact:true}).getByRole('button',{name:'Editar ficha: Kit ilustrado'}).click();
  const sheet=gm.page.getByRole('dialog',{name:'Kit ilustrado',exact:true});
  const record=async()=>Object.values((await stateOf(gm)).content??{}).find(entry=>entry.definition.id==='homebrew_artwork_kit');
  await sheet.getByRole('button',{name:'Escolher arte',exact:true}).click();
  await expect(sheet.locator('.item-image-container img')).toBeVisible();
  expect((await record())?.artwork).toBeUndefined();
  await sheet.getByRole('button',{name:'Descartar',exact:true}).click();
  await expect(sheet.locator('.item-image-container img')).toHaveCount(0);
  await sheet.getByRole('button',{name:'Escolher arte',exact:true}).click();
  await sheet.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=> (await record())?.artwork).toMatch(/^[0-9a-f]{64}$/);
  expect(Object.values((await stateOf(player)).content??{}).some(entry=>entry.definition.id==='homebrew_artwork_kit')).toBe(false);
  await sheet.getByRole('button',{name:'Publicar',exact:true}).click();
  await confirm(gm,'Publicar');
  await expect.poll(async()=>Object.values((await stateOf(player)).content??{}).find(entry=>entry.definition.id==='homebrew_artwork_kit')?.artwork).toBe((await record())?.artwork);
  const reader = Object.entries((await stateOf(gm)).players).find(([, p]) => p.role === 'player')?.[0];
  if (!reader) throw new Error('Missing player');
  await gm.page.evaluate(() => (window as unknown as {vtt:VttApi}).vtt.sendIntent({kind:'sheet.copy',data:{kind:'item',sourceId:'homebrew_artwork_kit'}}));
  const copy = Object.values((await stateOf(gm)).campaignSheets ?? {})[0];
  if (!copy) throw new Error('Missing copy');
  await gm.page.evaluate(({copy, reader}) => (window as unknown as {vtt:VttApi}).vtt.sendIntent({
    kind:'sheet.access', data:{type:'document',id:copy.id,ownerId:copy.ownerId,readerIds:[reader],editorIds:[],folder:null},
  }), {copy,reader});
  await openTool(player, 'Fichas');
  await player.page.locator('.characters').getByRole('button', { name:'Kit ilustrado', exact:true }).click();
  const publicSheet=player.page.getByRole('dialog',{name:'Kit ilustrado',exact:true});
  const img=publicSheet.locator('.item-image-container img');
  await expect.poll(async()=>img.evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBe(2);
  await expect(publicSheet.getByRole('button',{name:'Trocar arte',exact:true})).toHaveCount(0);
  await sheet.getByRole('button',{name:'Remover arte própria',exact:true}).click();
  await sheet.getByRole('button',{name:'Salvar',exact:true}).click();
  await confirm(gm,'Salvar','Salvar a arte publicada?');
  await expect.poll(async()=> (await record())?.artwork).toBeUndefined();
  await expect(img).toBeVisible(); // a cópia conserva a arte original
});

test('spell portrait is editable in the draft and opens artwork in the published sheet', async ({hostedTable:{gm}}, info) => {
  const result=await gm.page.evaluate(async()=> (window as unknown as {vtt:VttApi}).vtt.sendIntent({
    kind:'content.create',data:{content:{kind:'spell',definition:{
      id:'homebrew_portrait_spell',name:'Luz colorida',level:0,school:'illusion',castingTime:'Action',range:'60 ft',
      duration:'Instantaneous',components:{verbal:true,somatic:false},concentration:false,ritual:false,classes:['wizard'],description:'Uma luz.',resolution:[],
    }}}}));
  expect(result).toMatchObject({ok:true,value:{status:'applied'}});
  const file=info.outputPath('spell-artwork.png');
  const png=await gm.app.evaluate(({nativeImage})=>nativeImage.createFromBitmap(Buffer.from([255,0,0,255,0,255,0,255]),{width:2,height:1}).toPNG().toString('base64'));
  await writeFile(file,Buffer.from(png,'base64'));
  await gm.app.evaluate(({dialog},path)=>{dialog.showOpenDialog=()=>Promise.resolve({canceled:false,filePaths:[path]});},file);
  await openTool(gm,'Compêndio');
  await gm.page.getByRole('button',{name:'Homebrew',exact:true}).click();
  const hub=gm.page.getByRole('dialog',{name:'Homebrew',exact:true});
  await hub.getByRole('region',{name:'Magias',exact:true}).getByRole('button',{name:'Editar: Luz colorida'}).click();
  const draft=gm.page.getByRole('dialog',{name:'Luz colorida',exact:true});
  await expect(draft.locator('.tidy-spell-header .subtitle')).toHaveText('Truque · Ilusão');
  await expect(draft.locator('.spell-classes')).toContainText('Wizard');
  await draft.getByRole('button',{name:'Editar arte de Luz colorida'}).click();
  await expect(draft.locator('.item-image-container img')).toBeVisible();
  await captureStep(draft, 'spell-draft.png');
  await draft.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(async()=>Object.values((await stateOf(gm)).content??{}).find(entry=>entry.definition.id==='homebrew_portrait_spell')?.artwork).toMatch(/^[0-9a-f]{64}$/);
  await draft.getByRole('button',{name:'Publicar',exact:true}).click();
  await confirm(gm,'Publicar');
  await draft.getByRole('button',{name:'Fechar ficha'}).click();
  await hub.getByRole('button',{name:'Fechar',exact:true}).click();
  const lib=gm.page.getByRole('region',{name:'Biblioteca do compêndio'});
  await lib.getByRole('button',{name:'Ver todas as entradas'}).click();
  await lib.getByLabel('Buscar no compêndio').fill('Luz colorida');
  await lib.locator('.compendium-sheet-card').filter({has:gm.page.getByText('Luz colorida',{exact:true})}).dblclick();
  const sheet=gm.page.getByRole('dialog',{name:'Luz colorida',exact:true});
  await expect(sheet.locator('.tidy-spell-header .subtitle')).toHaveText('Truque · Ilusão');
  await expect(sheet.locator('.school .tidy-item-school-icon')).toBeVisible();
  await expect(sheet.locator('.spell-classes')).toContainText('Wizard');
  const image=sheet.getByRole('button',{name:'Ver arte de Luz colorida'});
  await expect.poll(async()=>image.locator('img').evaluate((node:HTMLImageElement)=>node.naturalWidth)).toBe(2);
  await captureStep(sheet, 'spell-published-artwork.png');
  await image.click();
  const portrait=sheet.locator('dialog.tidy-portrait-popout');
  await expect(portrait).toBeVisible();
  await expect(portrait.locator('img')).toBeVisible();
  await portrait.getByRole('button',{name:'Fechar arte'}).click();
  await expect(portrait).not.toBeVisible();
});
