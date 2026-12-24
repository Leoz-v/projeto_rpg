import type { VttApi } from '../src/shared/ipc';
import type { Intent } from '../src/shared/protocol';
import { expect, type Person, test } from './support/app';
import { stateOf } from './support/map';

async function send(person:Person,intent:Intent){
  const result=await person.page.evaluate(request=>(window as unknown as {vtt:VttApi}).vtt.sendIntent(request),intent);
  expect(result).toMatchObject({ok:true,value:{status:'applied'}});
}
test('GM and member open the native renown sheet and only the GM can edit it',async({table:{gm,player}})=>{
  await send(player,{kind:'character.create',data:{name:'Lia'}});
  await expect.poll(async()=>Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Lia')).toBeDefined();
  const char=Object.values((await stateOf(gm)).characters).find(entry=>entry.name==='Lia');
  if(!char)throw new Error('Personagem não encontrado');
  await send(gm,{kind:'faction.create',data:{name:'Sentinelas',motto:'Proteja',description:'A guilda da cidade',visibility:'public',memberVisibility:'self',members:[{characterId:char.id,rank:'Iniciada',renown:0}]}});
  for(const person of [player,gm]){
    const factions=person.page.getByRole('region',{name:'Facções'});
    await factions.getByRole('button',{name:/Facções/}).click();
    await factions.getByRole('button',{name:'Sentinelas (1)',exact:true}).click();
    const faction=person.page.getByRole('dialog',{name:'Sentinelas',exact:true});
    await faction.getByRole('button',{name:'Abrir renome de Lia',exact:true}).click();
    const sheet=person.page.getByRole('dialog',{name:'Renome: Lia',exact:true});
    await expect(sheet.getByRole('region',{name:'Renome',exact:true})).toContainText('0');
    await expect(sheet.getByRole('tab',{name:'Efeitos',exact:true})).toHaveCount(0);
    if(person===player)await expect(sheet.getByTitle('Alternar para Modo Edição')).toHaveCount(0);
    else{
      await sheet.getByTitle('Alternar para Modo Edição').click();
      await sheet.getByRole('tab',{name:'Detalhes',exact:true}).click();
      await sheet.getByLabel('Patente',{exact:true}).fill('Guardiã');
      await sheet.getByRole('spinbutton',{name:'Renome',exact:true}).fill('12');
      await sheet.getByRole('button',{name:'Salvar renome',exact:true}).click();
      await expect.poll(async()=>Object.values((await stateOf(gm)).factions??{})[0]?.members[0]).toMatchObject({rank:'Guardiã',renown:12});
    }
    await sheet.getByRole('button',{name:'Fechar ficha',exact:true}).click();
  }
});
