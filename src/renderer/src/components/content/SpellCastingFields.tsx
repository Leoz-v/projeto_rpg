import { useState } from 'react';
import { castingAmountText, castingOptions, spellCastingDisplay, changeCastingAmount, changeCastingCondition, changeCastingUnit, changeDurationLimit, parseCastingField, type CastingField } from '../../spell-casting-fields';

interface Props {
  field: CastingField; label: string; value: string; change: (value:string)=>void;
  id: string; issues?: readonly string[] | undefined; disabled: boolean; preview: boolean;
  concentration: boolean;
}

function conditionLabel(field:CastingField,unit:string):string {
  return field==='range'?'Condição de alcance':field==='duration'?'Condição de duração':unit==='reaction'?'Gatilho da reação':'Condição de conjuração';
}

/** Compact editor for the existing spell strings; unrecognized values remain editable verbatim. */
export function SpellCastingField({field,label,value,change,id,issues,disabled,preview,concentration}:Props) {
  const [raw,setRaw]=useState(false);
  const [quantityDraft,setQuantityDraft]=useState<string>();
  const parsed=parseCastingField(field,value);
  const custom=raw||!parsed;
  const options=castingOptions[field];
  const choice=custom?'custom':parsed.unit;
  const invalid=!!issues?.length;
  const errorId=invalid?id+'-error':undefined;
  const hasAmount=!custom&&parsed.amount!==undefined;
  const hasCondition=!custom&&(field!=='duration'||parsed.unit==='special'||parsed.condition!==undefined);
  const pick=(unit:string)=>{
    setRaw(unit==='custom');
    setQuantityDraft(undefined);
    if(unit!=='custom') {
      const next=changeCastingUnit(field,value,unit,concentration);
      if(next!==value)change(next);
    }
  };
  return <div className="spell-schema-row spell-casting-row" data-item-field={field}>
    <div className="schema-field">
      <label htmlFor={id}>{label}</label>
      {preview?<div className="spell-detail-read-value" title={value}>{spellCastingDisplay(field,value,{concentration})}</div>:
        <div className="spell-casting-controls">
          <div className={'spell-casting-unit'+(hasAmount?' has-amount':'')}>
            {hasAmount&&<div className="spell-casting-amount"><span aria-hidden="true">Qtd.</span><input type="number" min={Number.MIN_VALUE} max={Number.MAX_SAFE_INTEGER} step="any" inputMode="decimal" aria-label={label+' — quantidade'} value={quantityDraft??castingAmountText(parsed)} title={castingAmountText(parsed)} disabled={disabled} aria-invalid={invalid||undefined} aria-describedby={errorId} onBlur={()=>{setQuantityDraft(undefined);}} onChange={e=> { setQuantityDraft(e.currentTarget.value); const next=changeCastingAmount(field,value,e.currentTarget.valueAsNumber); if(next!==value)change(next); }}/></div>}
            <div className="spell-casting-choice"><span aria-hidden="true">{field==='castingTime'?'Tipo':'Unidade'}</span><select id={id} aria-describedby={errorId} aria-invalid={invalid||undefined} disabled={disabled} value={choice} onChange={e=> { pick(e.currentTarget.value); }}>
              {options.map(option=><option value={option.unit} key={option.unit}>{option.label}</option>)}
              <option value="custom">Texto personalizado</option>
            </select></div>
          </div>
          {custom&&<input type="text" aria-label={label+' — texto original'} value={value} disabled={disabled} aria-invalid={invalid||undefined} aria-describedby={errorId} onChange={e=> { change(e.currentTarget.value); }}/>}
          {hasCondition&&<label className="spell-casting-condition"><span className="sr-only">{conditionLabel(field,parsed.unit)}</span><input type="text" value={parsed.condition??''} disabled={disabled} placeholder={conditionLabel(field,parsed.unit)} title={conditionLabel(field,parsed.unit)} onChange={e=> { change(changeCastingCondition(value,e.currentTarget.value,field)); }}/></label>}
          {field==='duration'&&hasAmount&&<label className="spell-casting-limit"><input type="checkbox" checked={/up to/i.test(parsed.prefix??'')} disabled={disabled} onChange={e=> { change(changeDurationLimit(value,e.currentTarget.checked)); }}/> Até</label>}
        </div>}
      {invalid&&<p className="schema-error error" id={errorId}>{issues.join(' · ')}</p>}
    </div>
  </div>;
}
