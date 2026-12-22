import { describe, expect, it } from 'vitest';
import { actorNotes, journalDrafts, referenceTable } from './references';

describe('referências nativas do Compendium Studio',()=>{
  it('preserva texto e ordem das páginas, sem truncar conteúdo',()=>{
    const text='a'.repeat(3999)+'😀'+'b'.repeat(20);
    const draft=journalDrafts({pages:[{name:'Longa',type:'text',text},{name:'Última',text:'fim'}]},'Journal');
    expect(draft.map(entry=>entry.visibility)).toEqual(['private','private','private']);
    expect(draft.slice(0,2).map(entry=>entry.content).join('')).toBe(text);
    expect(draft[2]?.content).toBe('fim');
    expect(journalDrafts({pages:[{name:'Spell list',spells:['spell1','unresolved']}]},'Journal',id=>id==='spell1'?'Magic Missile':undefined)[0]?.content)
      .toBe('Vínculos de origem:\nMagic Missile\nReferência não resolvida: unresolved');
    expect(()=>journalDrafts({pages:[{text:'x'.repeat(80001)}]},'Journal')).toThrow('limite');
  });
  it('converte pesos e intervalos e bloqueia sem reposição ou fórmulas abusivas',()=>{
    expect(referenceTable({results:[{weight:2,text:'A'},{weight:5,text:'B'}]},'Weighted',()=>undefined)).toEqual({
      name:'Weighted',formula:'1d7',rows:[{range:[1,2],text:'A'},{range:[3,7],text:'B'}],
    });
    expect(referenceTable({formula:'d6',replacement:true,results:[{range:[1,6],text:'Loot',link:'item'}]},'Ranged',()=> 'Rope').rows[0]?.text).toBe('Loot — Rope');
    expect(()=>referenceTable({replacement:false,results:[{text:'A'}]},'Unique',()=>undefined)).toThrow('sem reposição');
    expect(()=>referenceTable({formula:'999999d6',results:[{range:[1,6],text:'A'}]},'Bad',()=>undefined)).toThrow();
    expect(()=>referenceTable({formula:'1d6',results:[{range:[1,4],text:'A'},{range:[4,6],text:'B'}]},'Overlap',()=>undefined)).toThrow();
  });
  it('conserva valores e inventário de origem como notas, não regras calculadas',()=>{
    const notes=actorNotes({type:'character',abilities:{str:{value:17}},inventory:[{name:'Gear'}]},'Actor');
    expect(notes[0]?.content).toContain('str: 17');
    expect(notes[0]?.content).toContain('Gear');
    expect(()=>actorNotes({type:'vehicle'},'Boat')).toThrow('Apenas modelos');
  });
});
