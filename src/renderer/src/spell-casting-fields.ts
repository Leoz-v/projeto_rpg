import { formatLength, formatTravelDistance, getMeasurements } from './store/measurements';

/** Lossless editing projection of the native English rules strings.
 * Reading or opening a field never normalizes the saved value. */
export type CastingField = 'castingTime' | 'range' | 'duration';
export interface CastingOption { unit: string; label: string; amount?: true; text?: string }
const timed = (unit: string, label: string): CastingOption => ({unit,label,amount:true});
const fixed = (unit: string, label: string, text: string): CastingOption => ({unit,label,text});
const times=[timed('round','Rodadas'),timed('second','Segundos'),timed('minute','Minutos'),timed('hour','Horas'),timed('day','Dias'),timed('week','Semanas'),timed('month','Meses'),timed('year','Anos')];
const special=fixed('special','Especial','Special');
export const castingOptions: Record<CastingField, readonly CastingOption[]> = {
  castingTime: [fixed('action','Ação','Action'),fixed('bonus','Ação bônus','Bonus Action'),fixed('reaction','Reação','Reaction'),...times,special],
  range: [
    fixed('self','Pessoal','Self'),fixed('touch','Toque','Touch'),timed('feet','Pés'),timed('mile','Milhas'),
    timed('meter','Metros'),timed('kilometer','Quilômetros'),
    fixed('sight','À vista','Sight'),fixed('unlimited','Ilimitado','Unlimited'),special,
  ],
  duration: [
    fixed('instant','Instantânea','Instantaneous'),...times,
    fixed('dispelled','Até ser dissipada','Until dispelled'),
    fixed('dispelledTriggered','Até ser dissipada ou ativada','Until dispelled or triggered'),
    fixed('permanent','Permanente','Permanent'),special,
  ],
};
interface CastingValue {
  unit: string; base: string; amount?: number; prefix?: string; spelling?: string;
  condition?: string; separator?: string; end?: string;
}

function validAmount(n:number):boolean {
  return Number.isFinite(n)&&n>0&&n<=Number.MAX_SAFE_INTEGER;
}

function baseValue(field:CastingField,value:string):CastingValue|undefined {
  if(field==='castingTime') {
    const m=/^(?:1 )?(bonus action|action|reaction)$/i.exec(value);
    if(m?.[1])return {unit:/bonus/i.test(m[1])?'bonus':/reaction/i.test(m[1])?'reaction':'action',base:value};
  }
  const exact=castingOptions[field].find(option=>option.text===value);
  if(exact)return {unit:exact.unit,base:value};
  const timeUnits='(rounds?|seconds?|minutes?|hours?|days?|weeks?|months?|years?)';
  const m=field==='range'?/^(\d+(?:\.\d+)?) (feet|foot|ft|miles?|mi|met(?:er|re)s?|m|kilomet(?:er|re)s?|km)$/i.exec(value):
    field==='duration'?new RegExp('^(Concentration(?:,)? (?:up to )?|Up to )?(\\d+(?:\\.\\d+)?) '+timeUnits+'$','i').exec(value):
      new RegExp('^(\\d+(?:\\.\\d+)?) '+timeUnits+'$','i').exec(value);
  if(!m)return;
  const prefix=field==='duration'?m[1]??'':'';
  const amount=Number(field==='duration'?m[2]:m[1]);
  const spelling=field==='duration'?m[3]:m[2];
  if(!validAmount(amount)||!spelling)return;
  const lower=spelling.toLowerCase();
  const unit=/^(feet|foot|ft)$/.test(lower)?'feet':/^(mi|miles?)$/.test(lower)?'mile':
    /^(m|met(?:er|re)s?)$/.test(lower)?'meter':/^(km|kilomet(?:er|re)s?)$/.test(lower)?'kilometer':lower.replace(/s$/,'');
  return {unit,base:value,amount,prefix,spelling};
}

/** Only split an outer parenthesis when its matching close ends the value.
 * This preserves nested text and rejects alternatives such as A (x) or B (y). */
function balanced(text:string):boolean {
  let depth=0;
  for(const c of text) {
    if(c==='(')depth++;
    else if(c===')'&&--depth<0)return false;
  }
  return depth===0;
}
function outerCondition(text:string):boolean {
  return text.endsWith(')')&&balanced(text.slice(0,-1));
}

/** Reject formulas and alternatives, rather than approximating them. */
export function parseCastingField(field:CastingField,value:string):CastingValue|undefined {
  const direct=baseValue(field,value);
  if(direct)return direct;
  // A concentration prefix may itself contain a comma; only accept a separator
  // following a complete, recognized base expression.
  for(const separator of value.matchAll(/, |\s+\(/g)) {
    const index=separator.index;
    if(index>400)break;
    const mark=separator[0];
    const base=baseValue(field,value.slice(0,index));
    if(!base)continue;
    const rest=value.slice(index+mark.length);
    if(field==='castingTime'&&/^or\s/i.test(rest))return;
    if(mark.endsWith('(')) {
      if(!outerCondition(rest))return;
      return {...base,condition:rest.slice(0,-1),separator:mark,end:')'};
    }
    return {...base,condition:rest,separator:mark,end:''};
  }
  return undefined;
}

type SpellActivation = 'action' | 'bonus' | 'reaction' | 'other';
const CAST_SECONDS: Readonly<Record<string, number>> = {
  second: 1, round: 6, minute: 60, hour: 3600, day: 86400, week: 604800,
};

/** Presentation only: distinguish known timing from mixed/special text without
 * rewriting the imported value or inferring mechanical costs. */
export function spellCastingTiming(time?:string): {
  activation: SpellActivation; known: boolean; long: boolean; conditionSuffix: string;
} {
  const text=time?.trim()??'';
  const parsed=parseCastingField('castingTime',text);
  const unit=parsed?.unit;
  const activation=unit==='action'||unit==='bonus'||unit==='reaction'?unit:'other';
  const amount=parsed?.amount;
  const long=amount!==undefined&&(unit==='month'||unit==='year'||
    amount*(CAST_SECONDS[unit??'']??0)>=60);
  return {activation,known:activation!=='other'||amount!==undefined,long,
    conditionSuffix:parsed?text.slice(parsed.base.length):''};
}

/** Keep the authored decimal representation, including trailing zeroes and
 * small quantities, in the number control and display. */
export function castingAmountText(parsed:CastingValue):string|undefined {
  return parsed.amount===undefined ? undefined : parsed.base.slice((parsed.prefix??'').length).split(' ')[0];
}

const DISPLAY_UNITS:Readonly<Record<string,readonly [string,string]>> = {
  second:['segundo','segundos'], round:['rodada','rodadas'], minute:['minuto','minutos'],
  hour:['hora','horas'], day:['dia','dias'], week:['semana','semanas'],
  month:['mês','meses'], year:['ano','anos'], feet:['ft','ft'], mile:['mi','mi'],
  meter:['m','m'], kilometer:['km','km'],
};

/** Localized read-only presentation. Only recognized grammar is projected;
 * arbitrary source prose and condition suffixes stay byte-for-byte intact. */
export function spellCastingDisplay(field:CastingField,value:string|undefined,flags?:{ritual?:boolean|undefined;concentration?:boolean|undefined}):string|undefined {
  if(value===undefined||value==='')return value;
  const parsed=parseCastingField(field,value);
  let display=value;
  if(parsed) {
    const units=DISPLAY_UNITS[parsed.unit];
    const quantity=castingAmountText(parsed);
    const prefix=parsed.prefix??'';
    const durationPrefix=/^Concentration/i.test(prefix)?(/up to/i.test(prefix)?'Concentração, até ':'Concentração, '):/up to/i.test(prefix)?'Até ':'';
    const measurements = field === 'range' ? getMeasurements() : undefined;
    const label=parsed.amount!==undefined&&field==='range'&&parsed.unit==='feet'&&measurements?.length==='m'
      ? formatLength(parsed.amount,'m')
      : parsed.amount!==undefined&&field==='range'&&parsed.unit==='mile'&&measurements?.travel==='km'
        ? formatTravelDistance(parsed.amount,'km')
        : parsed.amount!==undefined&&units&&quantity!==undefined
          ? (field==='duration'?durationPrefix:'')+quantity.replace('.',',')+' '+units[parsed.amount===1?0:1]
          : castingOptions[field].find(option=>option.unit===parsed.unit)?.label;
    if(label)display=label+value.slice(parsed.base.length);
  }
  if(field==='castingTime'&&flags?.ritual&&!/ritual/i.test(display))display+=', Ritual';
  if(field==='duration'&&flags?.concentration&&!/concentra/i.test(display))display+=' · Concentração';
  return display;
}

function decimalText(amount:number):string {
  const text=String(amount);
  const e=/^(\d)(?:\.(\d+))?e-(\d+)$/.exec(text);
  if(!e?.[1]||!e[3])return text;
  return '0.'+'0'.repeat(Number(e[3])-1)+e[1]+(e[2]??'');
}
function quantityText(unit:string,amount:number,spelling?:string):string {
  const lower=spelling?.toLowerCase();
  if(spelling&&['ft','mi','m','km'].includes(spelling.toLowerCase()))return decimalText(amount)+' '+spelling;
  const singular=unit==='feet'?(amount===1?'foot':'feet'):
    (unit==='meter'||unit==='kilometer')&&lower?.includes('metre')?unit.replace(/meter$/,'metre'):unit;
  return decimalText(amount)+' '+(unit==='feet'||amount===1?singular:singular+'s');
}
function appendCondition(base:string,parsed:CastingValue|undefined,condition=parsed?.condition):string {
  if(!condition)return base;
  // Commas support intermediate unmatched parentheses while the user types.
  const end=parsed?.end??')';
  if(end&&!balanced(condition))return base+', '+condition;
  return base+(parsed?.separator??' (')+condition+end;
}
export function changeCastingAmount(field:CastingField,value:string,amount:number):string {
  const parsed=parseCastingField(field,value);
  if(parsed?.amount===undefined||!validAmount(amount)||amount===parsed.amount)return value;
  return appendCondition((parsed.prefix??'')+quantityText(parsed.unit,amount,parsed.spelling),parsed);
}
export function changeCastingUnit(field:CastingField,value:string,unit:string,concentration=false):string {
  const parsed=parseCastingField(field,value);
  const option=castingOptions[field].find(row=>row.unit===unit);
  if(!option||parsed?.unit===unit)return value;
  if(option.amount) {
    const prefix=field==='duration'?(parsed?.prefix??(concentration?'Concentration, up to ':'')):'';
    return appendCondition(prefix+quantityText(unit,parsed?.amount??1),parsed);
  }
  return option.text?appendCondition(option.text,parsed):value;
}

export function changeCastingCondition(value:string,condition:string,field:CastingField='castingTime'):string {
  const parsed=parseCastingField(field,value);
  if(!parsed||condition===(parsed.condition??''))return value;
  // New reaction/action conditions use the SRD comma style. Other new
  // conditions use the imported parenthetical style.
  const fallback=field==='castingTime'&&['action','bonus','reaction'].includes(parsed.unit)?{...parsed,separator:', ',end:''}:parsed;
  return appendCondition(parsed.base,parsed.separator===undefined?fallback:parsed,condition);
}
export function changeDurationLimit(value:string,limited:boolean):string {
  const parsed=parseCastingField('duration',value);
  if(parsed?.amount===undefined||limited===/up to/i.test(parsed.prefix??''))return value;
  const concentration=/^Concentration/i.test(parsed.prefix??'');
  const prefix=concentration?(limited?'Concentration, up to ':'Concentration, '):(limited?'Up to ':'');
  return appendCondition(prefix+parsed.base.slice((parsed.prefix??'').length),parsed);
}
/** The mechanical flag is authoritative, and only an explicit flag edit may
 * synchronize recognizable text. No imported spell is rewritten on load. */
export function changeDurationConcentration(value:string,concentration:boolean):string {
  const parsed=parseCastingField('duration',value);
  if(parsed?.amount===undefined)return value;
  const oldPrefix=parsed.prefix??'';
  const hasConcentration=/^Concentration/i.test(oldPrefix);
  if(hasConcentration===concentration)return value;
  const prefix=concentration?'Concentration, up to ':/up to/i.test(oldPrefix)?'Up to ':'';
  return appendCondition(prefix+parsed.base.slice(oldPrefix.length),parsed);
}
