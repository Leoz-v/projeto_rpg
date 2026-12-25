import type { TidyItemSheetData } from '../../host-api';
import { ABILITY_LABEL, damageLabel, humanizeId } from '../../labels';
import { ITEM_SUBTYPE_FIELDS } from './ItemSubtypeDetails';

const SCHOOLS = {
  abjuration:'Abjuração', conjuration:'Conjuração', divination:'Adivinhação', enchantment:'Encantamento',
  evocation:'Evocação', illusion:'Ilusão', necromancy:'Necromancia', transmutation:'Transmutação',
} as const;
const SCHOOL_CODES:Readonly<Record<string,keyof typeof SCHOOLS>>={abj:'abjuration',con:'conjuration',div:'divination',enc:'enchantment',evo:'evocation',ill:'illusion',nec:'necromancy',trs:'transmutation'};
export function itemSchool(value:unknown): {key:keyof typeof SCHOOLS;label:string}|undefined {
  if(typeof value!=='string') return undefined;
  const normalized=value.trim().toLowerCase();
  const key=Object.hasOwn(SCHOOL_CODES,normalized)?SCHOOL_CODES[normalized]:Object.hasOwn(SCHOOLS,normalized)?normalized as keyof typeof SCHOOLS:undefined;
  return key?{key,label:SCHOOLS[key]}:undefined;
}
const RARITIES:Readonly<Record<string,string>>={common:'Comum',uncommon:'Incomum',rare:'Raro',very_rare:'Muito raro','very-rare':'Muito raro',legendary:'Lendário',artifact:'Artefato'};
export function itemRarityLabel(rarity:string):string {return RARITIES[rarity]??humanizeId(rarity);}
const PROPERTIES:Readonly<Record<string,{label:string;hint:string}>>={
  ammunition:{label:'Munição',hint:'Requer munição para atacar.'}, finesse:{label:'Acuidade',hint:'Permite usar Força ou Destreza.'},
  heavy:{label:'Pesada',hint:'Aplica os requisitos de atributo da propriedade.'}, light:{label:'Leve',hint:'Interage com ataques adicionais de armas leves.'},
  loading:{label:'Recarga',hint:'Limita o disparo desta arma.'}, range:{label:'Alcance',hint:'Possui alcance normal e longo.'},
  reach:{label:'Extensão',hint:'Aumenta o alcance corpo a corpo.'}, thrown:{label:'Arremesso',hint:'Pode ser arremessada.'},
  two_handed:{label:'Duas mãos',hint:'Requer duas mãos ao atacar.'}, versatile:{label:'Versátil',hint:'Possui dano alternativo com duas mãos.'},
};
export function itemProperty(value:string){return PROPERTIES[value]??{label:humanizeId(value),hint:humanizeId(value)};}
type Detail=string|number|boolean|undefined;
const raw=(item:TidyItemSheetData,key:string)=>item.details?.[key];
const present=(value:Detail):value is string|number|boolean=>value!==undefined&&value!=='';
export function itemDetailText(subtype:TidyItemSheetData['subtype'],key:string,value:Detail):string|undefined {
  if(!present(value))return undefined;
  if(typeof value==='boolean')return value?'Sim':'Não';
  if(typeof value==='number')return String(value);
  const spec=ITEM_SUBTYPE_FIELDS[subtype].find(field=>field.key===key);
  const option=spec?.options?.find(option=>option.value===value);
  if(key==='facilitySize') return ({cramped:'Apertada',roomy:'Espaçosa',vast:'Vasta'} as Record<string,string>)[value] ?? value;
  if(option)return option.label;
  if(key==='school')return itemSchool(value)?.label??value;
  if(key==='damageType')return damageLabel(value);
  if((key==='ability'||key==='spellcastingAbility'||key==='primaryAbility')&&Object.hasOwn(ABILITY_LABEL,value))return ABILITY_LABEL[value as keyof typeof ABILITY_LABEL].long;
  if(key==='rarity')return itemRarityLabel(value);
  return value;
}
function detail(item:TidyItemSheetData,key:string){return itemDetailText(item.subtype,key,raw(item,key));}
const magicCategory:Readonly<Record<string,string>>={armor:'Armadura mágica',weapon:'Arma mágica',wondrous:'Item maravilhoso',potion:'Poção',ring:'Anel',rod:'Bastão',scroll:'Pergaminho',staff:'Cajado',wand:'Varinha'};
export function itemSubtitle(item:TidyItemSheetData, fallback:string):string {
  if(item.subtype==='spell'&&!item.customKind) {
    const actual=raw(item,'level'), base=raw(item,'baseLevel');
    const level=typeof base==='number'?base:actual;
    const school=itemSchool(raw(item,'school'));
    const identity=[typeof level==='number'?(level===0?'Truque':String(level)+'º círculo'):undefined,school?.label].filter(Boolean).join(' · ');
    const cast=typeof base==='number'&&typeof actual==='number'&&actual>base?' (conjurada no '+String(actual)+'º círculo)':'';
    const pact = item.spellHeader?.pactCircle;
    return identity?identity+cast+(pact !== undefined ? ' (Pacto: '+String(pact)+'º círculo)' : ''):item.subtitle??fallback;
  }
  if(item.subtitle)return item.subtitle;
  if(item.customKind)return fallback;
  switch(item.subtype){
    case 'weapon':return detail(item,'weaponType')??(magicCategory[String(raw(item,'magicCategory')??'')]??fallback);
    case 'equipment':return detail(item,'armorType')??(magicCategory[String(raw(item,'magicCategory')??'')]??fallback);
    case 'consumable':return detail(item,'consumableType')??(magicCategory[String(raw(item,'magicCategory')??'')]??fallback);
    case 'tool':return detail(item,'toolType')??fallback;
    case 'feat':return detail(item,'featType')??fallback;
    case 'subclass':{const cls=detail(item,'classIdentifier');return cls?'Subclasse · '+cls:fallback;}
    case 'loot':return detail(item,'lootType')??fallback;
    default:return fallback;
  }
}
export function itemArtworkIcon(item:TidyItemSheetData):string|undefined {
  if(item.customKind)return undefined;
  switch(item.subtype){
    case 'spell':return itemSchool(raw(item,'school'))?.key??'spell';
    case 'class':case 'subclass':case 'species':case 'background':case 'weapon':case 'tool':return item.subtype;
    case 'equipment':return raw(item,'armorType')?'armor':raw(item,'magicCategory')?'magic_item':'gear';
    case 'consumable':return raw(item,'magicCategory')?'magic_item':'gear';
    case 'feat':return 'feature';
    case 'loot':return 'coin';
    default:return undefined;
  }
}
export interface ItemFact {label:string;value:string;hint:string}
export interface ItemFactGroup {title:string;rows:ItemFact[]}
function fact(item:TidyItemSheetData,key:string,label:string,hint:string,unit=''):ItemFact[] {
  const text=detail(item,key);
  return text===undefined?[]:[{label,value:text+unit,hint}];
}
const group=(title:string,...rows:ItemFact[][]):ItemFactGroup=>({title,rows:rows.flat()});
export function itemSidebarFacts(item:TidyItemSheetData):ItemFactGroup[] {
  if(item.reference||item.customKind)return [];
  const f=(key:string,label:string,hint:string,unit='')=>fact(item,key,label,hint,unit);
  const groups:ItemFactGroup[]=[];
  switch(item.subtype){
    case 'weapon':groups.push(group('Ofensiva',f('damage','Dano base','Fórmula publicada da arma; não inclui bônus de um personagem.'),f('damageType','Tipo','Tipo de dano da arma.'),f('versatile','Versátil','Dados de dano usando duas mãos.'),f('rangeNormal','Alcance normal','Alcance normal da arma.',' ft'),f('rangeLong','Alcance longo','Alcance longo da arma.',' ft'),f('rangeReach','Alcance corpo a corpo','Distância máxima de um ataque corpo a corpo.',' ft'),f('mastery','Maestria','Propriedade de maestria da arma.'),f('magicalBonus','Bônus mágico','Bônus declarado do item.')));break;
    case 'equipment':groups.push(group('Armadura',f('baseAc','CA base','Classe de Armadura base declarada, antes dos ajustes da ficha.'),f('shieldBonus','Bônus de CA','Bônus declarado do escudo; não é a CA total.'),f('maxDex','Limite DES','Limite do modificador de Destreza nesta armadura.'),f('strengthReq','FOR mínima','Força mínima declarada.'),f('stealthDisadvantage','Furtividade: desvantagem','Desvantagem em testes de Furtividade.'),f('magicalBonus','Bônus mágico','Bônus declarado do item.')));break;
    case 'consumable':groups.push(group('Consumível',f('consumableType','Tipo','Tipo conhecido de consumível.'),f('consumableSubtype','Subtipo','Subtipo declarado do consumível.'),f('scrollLevel','Círculo','Círculo declarado do pergaminho.'),f('saveDc','CD','CD declarada do item.'),f('attackBonus','Ataque','Bônus de ataque declarado do item.')));break;
    case 'class':case 'subclass':groups.push(group(item.subtype==='class'?'Classe':'Subclasse',
      f('hitDie','Dado de Vida','Dado de Vida da classe.'),f('primaryAbility','Atributo principal','Atributos primários declarados, inclusive requisito de multiclasse.'),
      f('spellcastingAbility','Conjuração','Atributo de conjuração declarado.'),f('spellcastingProgression','Progressão','Progressão de espaços declarada pela classe.')));break;
    case 'species':groups.push(group('Tipo de criatura',f('creatureType','Tipo','Tipo de criatura declarado.'),f('size','Tamanho','Tamanhos permitidos pela espécie.')),
      group('Deslocamento',f('speed','Caminhada','Deslocamento base.',' ft'),f('movement','Outros deslocamentos','Deslocamentos especiais declarados pela espécie.')),group('Sentidos',f('darkvision','Visão no escuro','Alcance da visão no escuro concedida.',' ft'),f('senses','Outros sentidos','Sentidos declarados pela espécie.')));break;
    case 'background':groups.push(group('Antecedente',f('abilityScores','Atributos','Opções de atributos do antecedente.'),f('originFeat','Talento','Talento de origem concedido.'),f('skills','Perícias','Proficiências concedidas, sem presumir escolhas.'),f('tool','Ferramenta','Ferramenta concedida.')));break;
    case 'feat':groups.push(group('Talento',f('prerequisites','Pré-requisitos','Requisitos declarados.'),f('repeatable','Repetível','Permite escolher o talento mais de uma vez.')));break;
    case 'tool':groups.push(group('Ferramenta',f('ability','Atributo','Atributo padrão de testes com esta ferramenta.'),f('bonus','Bônus próprio','Bônus adicional somente nos testes desta ferramenta.')));break;
    case 'facility':groups.push(group('Instalação',f('facilityType','Tipo','Tipo da instalação.'),f('facilitySize','Tamanho','Tamanho declarado da instalação.'),f('minLevel','Nível mínimo','Requisito do modelo.'),f('hirelings','Ajudantes','Quantidade declarada, não personagens individuais.'),f('defenders','Defensores','Quantidade registrada na instalação.'),f('disabled','Desativada','Estado operacional registrado.'),f('Dias restantes','Obra (dias)','Dias restantes registrados pelo Host.'),f('order','Ordem','Ordem declarada pelo Host ou pelo modelo.')));break;
    case 'renown':groups.push(group('Renome',f('organization','Facção','Facção cadastrada.'),f('renownLevel','Pontuação','Renome registrado para este personagem.'),f('rank','Patente','Patente registrada para este personagem.')));break;
    case 'loot':groups.push(group('Saque',f('lootSubtype','Subtipo','Subtipo declarado do saque.'),f('magicalLoot','Mágico','Vem do tipo real da definição.'),f('origin','Origem','Procedência declarada.')));break;
  }
  return groups.filter(entry=>entry.rows.length);
}
export function itemHeaderFacts(item:TidyItemSheetData):ItemFact[] {
  const rows:ItemFact[]=[];
  const add=(label:string,value:Detail,hint:string)=>{if(present(value))rows.push({label,value:String(value),hint});};
  const max=raw(item,'usesMax'),remaining=raw(item,'usesValue');
  if(present(max))add('Cargas',typeof remaining==='number'?String(remaining)+'/'+String(max):'Máx. '+String(max),'Cargas ou usos declarados. Uma definição não possui saldo de usos.');
  else add('Usos',remaining,'Usos restantes da instância.');
  add('Recuperação',raw(item,'recovery'),'Recuperação declarada de usos.');
  return rows;
}
