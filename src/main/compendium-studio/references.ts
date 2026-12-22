import { z } from 'zod';
import { type StudioRollTable, StudioRollTableSchema } from '../../shared/protocol/studio-references';
import { type JournalDraft, MAX_JOURNAL_ENTRIES } from '../../shared/protocol/state';

const JournalPage = z.object({ name:z.string().optional(), type:z.string().optional(), text:z.string().optional(), spells:z.array(z.string()).max(1000).optional(), item:z.string().optional() });
const Results = z.array(z.object({range:z.tuple([z.number(),z.number()]).optional(),weight:z.number().optional(),text:z.string().optional(),link:z.string().optional()})).min(1).max(200);
const Actor = z.object({type:z.string(), description:z.string().optional(), abilities:z.record(z.string(),z.object({value:z.number().optional()})).optional(), inventory:z.array(z.object({name:z.string(),type:z.string().optional()})).optional()});
const MAX_PAGE = 4000;

/** Texto vindo do exportador já é texto simples. Nunca renderizamos HTML de suplemento. */
function safeText(value:string):string {
  return value.replace(/\0/g,'').replace(/\r\n/g,'\n').trim();
}
function drafts(title:string, text:string):JournalDraft[] {
  const content = safeText(text);
  const chunks: string[] = [];
  let offset = 0;
  while(offset < content.length) {
    let end = Math.min(offset + MAX_PAGE,content.length);
    if (end < content.length && /[\uD800-\uDBFF]/.test(content.charAt(end-1))) end--;
    chunks.push(content.slice(offset,end)); offset=end;
    if (chunks.length > MAX_JOURNAL_ENTRIES) throw new Error('O texto ultrapassa o limite do diário nativo.');
  }
  return chunks.map((part,i)=>({title:chunks.length===1 ? title.slice(0,120) : title.slice(0,105)+' ('+String(i+1)+'/'+String(chunks.length)+')',content:part,visibility:'private'}));
}

export function journalDrafts(record: Record<string,unknown>, name:string, linkName:(id:string)=>string|undefined=()=>undefined):JournalDraft[] {
  const pages = z.array(JournalPage).max(1000).parse(record.pages);
  const entries = pages.flatMap(page=>{
    const references=[...(page.spells??[]),...(page.item?[page.item]:[])];
    const linked=references.map(id=>linkName(id)??'Referência não resolvida: '+id);
    const value=[page.text??'',...(linked.length?['Vínculos de origem:',...linked]:[])].join('\n');
    return value.trim()?drafts(page.name?.trim()||name,value):[];
  });
  if (!entries.length) throw new Error('O diário não contém páginas de texto compatíveis.');
  if (entries.length>MAX_JOURNAL_ENTRIES) throw new Error('O diário excede o limite de páginas do diário nativo.');
  return entries;
}

export function referenceTable(record:Record<string,unknown>,name:string,linkName:(id:string)=>string|undefined):StudioRollTable {
  if(record.replacement===false) throw new Error('Tabela sem reposição exige controle persistente de resultados; preservada como referência.');
  const rows=Results.parse(record.results);
  const text=(row:typeof rows[number]):string=>{
    const linked=row.link ? linkName(row.link) : undefined;
    const value=safeText(row.text??'');
    return [value,linked && linked!==value ? linked : undefined].filter(Boolean).join(' — ') || 'Resultado sem texto';
  };
  const formula=typeof record.formula==='string' ? record.formula.replace(/\s+/g,'').toLowerCase() : '';
  if (rows.every(row=>row.range!==undefined) && formula) {
    return StudioRollTableSchema.parse({name:name.slice(0,100),formula:/^d\d/.test(formula)?'1'+formula:formula,
      rows:rows.map(row=>({range:row.range,text:text(row)}))});
  }
  if (rows.some(row=>row.range!==undefined) || formula) throw new Error('Fórmula ou intervalos incompletos; revise a tabela.');
  let total=0;
  const weighted=rows.map(row=>{
    const weight=z.int().min(1).max(10000).parse(row.weight??1);
    const range:[number,number]=[total+1,total+weight]; total+=weight;
    return {range,text:text(row)};
  });
  return StudioRollTableSchema.parse({name:name.slice(0,100),formula:'1d'+String(total),rows:weighted});
}

export function actorNotes(record:Record<string,unknown>,name:string):JournalDraft[] {
  const actor=Actor.parse(record);
  if(actor.type!=='character') throw new Error('Apenas modelos de personagem são usados como rascunho; NPCs com bloco válido entram no bestiário.');
  const lines=['Modelo importado: '+name,'Os atributos finais e a progressão da origem não foram usados como atributos-base. Reconstrua as escolhas na ficha.'];
  if(actor.description) lines.push('',safeText(actor.description));
  if(actor.abilities) lines.push('', 'Atributos publicados na origem:',...Object.entries(actor.abilities).flatMap(([key,value])=>value.value===undefined?[]:[key+': '+String(value.value)]));
  if(actor.inventory?.length) lines.push('', 'Inventário de origem (referência, não equipado):',...actor.inventory.map(item=>item.name+(item.type?' ('+item.type+')':'')));
  return drafts('Modelo de origem',lines.join('\n'));
}
