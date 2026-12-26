import { spellCastingDisplay } from '../../../../spell-casting-fields';
import { spellTargetText } from '../../../../../../shared/spell-target-presentation';
import { spellActivityLabel } from './activity-table-presentation';
import type { ReactNode } from 'react';
import { GoldHeaderUnderline } from '../../components/GoldHeaderUnderline';
import type { TidyItemSheetData } from '../../host-api';
import { itemSchool } from './item-presentation';
import { ABILITY_LABEL, signed } from '../../labels';

/** Shared Quadrone legend, form rhythm and components between definitions and actor references. */
export function SpellDetailSection({title,children}: {title:string;children:ReactNode}) {
  return <section className="spell-detail-section" aria-label={title}>
    <header><h3>{title}</h3><GoldHeaderUnderline/></header>
    <div className="spell-detail-body">{children}</div>
  </section>;
}
export function SpellDetailValue({label,value,original}: {label:string;value:ReactNode;original?:string|undefined}) {
  return <div className="spell-detail-value"><span>{label}</span><div className="spell-detail-read-value" title={original}>{value}</div></div>;
}
export function SpellComponentGrid({children}: {children:ReactNode}) {
  return <div className="spell-component-group" role="group" aria-label="Componentes da magia">
    <div className="spell-detail-label">Componentes da magia</div>
    <div className="spell-component-grid">{children}</div>
  </div>;
}

/** Only display states actually projected from the actor or the catalog. */
export function SpellReferenceDetails({item}: {item:TidyItemSheetData}) {
  const details=item.details??{};
  const rows=(fields: readonly [string,unknown][])=>fields.flatMap(([label,value])=>value!==undefined&&value!==''?[<SpellDetailValue key={label} label={label} value={typeof value==='boolean'?(value?'Sim':'Não'):String(value)}/>]:[]);
  const circle=(value:unknown)=>typeof value==='number'?(value===0?'Truque':value+'º círculo'):undefined;
  const knownVsm = typeof details.components==='string' && /^(?:[VSM](?:\s*,\s*[VSM])*|Sem)$/i.test(details.components);
  const parts=knownVsm?new Set(String(details.components).toUpperCase().split(/\s*,\s*/)):undefined;
  const checks: [string,boolean|undefined][]=[
    ['Verbal',parts?.has('V')],['Somático',parts?.has('S')],['Material',parts?.has('M')],
    ['Concentração',typeof details.concentration==='boolean'?details.concentration:undefined],['Ritual',typeof details.ritual==='boolean'?details.ritual:undefined]
  ];
  const base=details.baseLevel??details.level;
  return <div className="spell-details-layout" data-tidy-sheet-part="item-subtype-details" data-item-subtype="spell">
    <SpellDetailSection title="Detalhes da magia">
      {rows([['Círculo',circle(base)],['Escola de magia',itemSchool(details.school)?.label??details.school],['Círculo efetivo',base!==details.level?circle(details.level):undefined]])}
      {checks.some(([,value])=>value!==undefined)&&<SpellComponentGrid>{checks.filter(([,value])=>value!==undefined).map(([label,value])=><label key={label}><input type="checkbox" checked={value===true} disabled/>{label}</label>)}</SpellComponentGrid>}
      {rows([['Componentes',knownVsm?undefined:details.components],['Componente material',details.materials],['Suprimentos',details.materialSupply],['Classes',details.classes],['Método',item.spellHeader?.methodText??(item.spellHeader?.method==='pact'?'Magia de pacto':item.spellHeader?.method==='atwill'?'À vontade':item.spellHeader?.method==='limited'?'Usos limitados':item.spellHeader?.method==='spell'?'Espaços de magia':undefined)],['Origem',item.reference?.source],['Item de origem',item.spellHeader?.sourceItem],['Preparação',item.reference?.preparation],['Círculo do pacto',circle(item.spellHeader?.pactCircle)]])}
    </SpellDetailSection>
    {!!item.spellHeader?.castingProfiles?.length && <SpellDetailSection title="Fonte de conjuração">
      {item.spellHeader.castingProfiles.map((profile,index)=><div className="spell-detail-value" key={index}>
        <span>{profile.source}</span><div className="spell-detail-read-value">{ABILITY_LABEL[profile.ability].long} · CD {profile.saveDc} · Ataque {signed(profile.attackBonus)}</div>
      </div>)}
    </SpellDetailSection>}
    <SpellDetailSection title="Conjuração">
      {([['castingTime','Tempo de conjuração'],['range','Alcance'],['duration','Duração']] as const).flatMap(([key,label])=>{
        const original=details[key];
        return typeof original==='string'&&original ? [<SpellDetailValue key={key} label={label} original={original} value={spellCastingDisplay(key,original,{ritual:details.ritual===true,concentration:details.concentration===true})}/>] : [];
      })}
    </SpellDetailSection>
    {(item.spellTargetParts?.length||details.target)&&<SpellDetailSection title="Alvos">
      {item.spellTargetParts?.length?item.spellTargetParts.map((part,index)=><SpellDetailValue key={index} label={part.label??spellActivityLabel(part.kind)} value={spellTargetText(part.mode,part.base)+(part.perSlot?' · +'+String(part.perSlot)+' por círculo acima':'')+(part.effective!==undefined&&part.effective!==part.base?' · Efetivo: '+spellTargetText(part.mode,part.effective):'')}/>):rows([['Alvo',details.target]])}
    </SpellDetailSection>}
    {details.area&&<SpellDetailSection title="Área de efeito">{rows([['Área',details.area]])}</SpellDetailSection>}
    {!!item.spellHeader?.resourceRows?.length ? <SpellDetailSection title="Usos e recuperação">
      {item.spellHeader.resourceRows.map((row,index)=><SpellDetailValue key={index} label={row.label} value={[row.max!==undefined?(row.available??'—')+'/'+row.max:undefined,row.recovery,row.note].filter(Boolean).join(' · ')}/>)}
    </SpellDetailSection> : (item.spellHeader?.uses||item.spellHeader?.sharedUses)&&<SpellDetailSection title="Usos">{[item.spellHeader.uses,item.spellHeader.sharedUses].map((use,index)=>use&&<SpellDetailValue key={index} label={index===0?'Usos disponíveis':'Reserva compartilhada'} value={(use.available??'—')+'/'+use.max+' · '+use.recovery}/>)}</SpellDetailSection>}
  </div>;
}
