/** A lossless editing projection of the native, English rules strings. Never
 * normalize the saved value on render; only explicit user edits write strings. */
export type CastingField = 'castingTime' | 'range' | 'duration';
export interface CastingOption { unit: string; label: string; amount?: true; text?: string }
const timed = (unit: string, label: string): CastingOption => ({unit,label,amount:true});
const fixed = (unit: string, label: string, text: string): CastingOption => ({unit,label,text});
const seconds=timed('second','Segundos');
const minutes=timed('minute','Minutos');
const hours=timed('hour','Horas');
const days=timed('day','Dias');
export const castingOptions: Record<CastingField, readonly CastingOption[]> = {
  castingTime: [
    fixed('action','Ação','Action'),fixed('bonus','Ação bônus','Bonus Action'),fixed('reaction','Reação','Reaction'),
    timed('round','Rodadas'),seconds,minutes,hours,days,fixed('special','Especial','Special'),
  ],
  range: [
    fixed('self','Pessoal','Self'),fixed('touch','Toque','Touch'),timed('feet','Pés'),timed('mile','Milhas'),
    fixed('sight','À vista','Sight'),fixed('unlimited','Ilimitado','Unlimited'),fixed('special','Especial','Special'),
  ],
  duration: [
    fixed('instant','Instantânea','Instantaneous'),timed('round','Rodadas'),seconds,minutes,hours,days,
    timed('week','Semanas'),timed('month','Meses'),timed('year','Anos'),
    fixed('dispelled','Até ser dissipada','Until dispelled'),
    fixed('dispelledTriggered','Até ser dissipada ou ativada','Until dispelled or triggered'),
    fixed('permanent','Permanente','Permanent'),fixed('special','Especial','Special'),
  ],
};
interface CastingValue {
  unit: string; amount?: number; prefix?: string; spelling?: string;
  condition?: string; activation?: string; separator?: string; end?: string;
}

function positiveAmount(value: string): number | undefined {
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>0?n:undefined;
}

/** Reject non-representable text rather than approximating or swallowing it. */
export function parseCastingField(field: CastingField, value: string): CastingValue | undefined {
  if(field==='castingTime') {
    const m=/^((?:1 )?(?:bonus action|action|reaction))(?:(, )(.*)|(\s+\()([^()]*)\))?$/i.exec(value);
    if(m?.[1]) {
      const activation=m[1];
      const unit=/bonus/i.test(activation)?'bonus':/reaction/i.test(activation)?'reaction':'action';
      return {unit,activation,condition:m[3]??m[5]??'',separator:m[2]??m[4]??', ',end:m[4]?')':''};
    }
  }
  const exact=castingOptions[field].find(option=>option.text===value);
  if(exact)return {unit:exact.unit};
  const m=field==='range'?/^(\d+) (feet|foot|ft|miles?)$/i.exec(value):
    field==='duration'?/^(Concentration(?:,)? (?:up to )?|Up to )?(\d+) (rounds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)$/i.exec(value):
      /^(\d+) (rounds?|seconds?|minutes?|hours?|days?)$/i.exec(value);
  if(!m)return;
  const prefix=field==='duration'?m[1]??'':'';
  const amount=positiveAmount((field==='duration'?m[2]:m[1])??'');
  const spelling=field==='duration'?m[3]:m[2];
  if(!amount||!spelling)return;
  const lower=spelling.toLowerCase();
  const unit=/^(feet|foot|ft)$/.test(lower)?'feet':lower.replace(/s$/,'');
  if(!castingOptions[field].some(option=>option.unit===unit&&option.amount))return;
  return {unit,amount,prefix,spelling};
}

function quantityText(unit:string,amount:number,spelling?:string):string {
  const word=unit==='feet'?(spelling?.toLowerCase()==='ft'?'ft':amount===1?'foot':'feet'):
    amount===1?unit:unit+'s';
  return String(amount)+' '+word;
}
export function changeCastingAmount(field:CastingField,value:string,amount:number):string {
  const parsed=parseCastingField(field,value);
  if(parsed?.amount===undefined||!Number.isSafeInteger(amount)||amount<1||amount===parsed.amount)return value;
  return (parsed.prefix??'')+quantityText(parsed.unit,amount,parsed.spelling);
}
export function changeCastingUnit(field:CastingField,value:string,unit:string,concentration=false):string {
  const parsed=parseCastingField(field,value);
  const option=castingOptions[field].find(row=>row.unit===unit);
  if(!option||parsed?.unit===unit)return value;
  if(option.amount) {
    const prefix=field==='duration'?(parsed?.prefix??(concentration?'Concentration, up to ':'')):'';
    return prefix+quantityText(unit,parsed?.amount??1);
  }
  if(option.text&&parsed?.condition&&['action','bonus','reaction'].includes(unit)) {
    return option.text+', '+parsed.condition;
  }
  return option.text??value;
}

export function changeCastingCondition(value:string,condition:string):string {
  const parsed=parseCastingField('castingTime',value);
  if(!parsed?.activation||condition===parsed.condition)return value;
  if(!condition)return parsed.activation;
  // A comma-delimited condition can contain any parentheses; the original
  // parenthetical style is retained for simple imported trigger text.
  if(parsed.end&&/[()]/.test(condition))return parsed.activation+', '+condition;
  return parsed.activation+(parsed.separator??', ')+condition+(parsed.end??'');
}
export function changeDurationLimit(value:string,limited:boolean):string {
  const parsed=parseCastingField('duration',value);
  if(parsed?.amount===undefined||limited===/up to/i.test(parsed.prefix??''))return value;
  const concentration=/^Concentration/i.test(parsed.prefix??'');
  const prefix=concentration?(limited?'Concentration, up to ':'Concentration, '):(limited?'Up to ':'');
  return prefix+quantityText(parsed.unit,parsed.amount,parsed.spelling);
}
