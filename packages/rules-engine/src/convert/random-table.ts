import { diceBounds, randomTableCoverage } from '../engine/random-tables';
import type { Coin } from '../schemas/item';
import { MAX_RANDOM_TABLE_RESULTS, MAX_RANDOM_TABLE_ROWS, type RandomTable, RandomTableDiceSchema, type RandomTableResult, RandomTableSchema } from '../schemas/random-table';

/**
 * "Colar e converter" das tabelas aleatórias (nota 0324): o texto de uma
 * tabela vira faixas e resultados. Quantidades, moedas e nomes do compêndio são
 * sugestões para o mestre revisar; o que não se reconhece continua como texto.
 */
export interface TableNames { id: string; name: string }
export interface RandomTableLookups {
  creatures: readonly TableNames[];
  items: readonly TableNames[];
  tables: readonly TableNames[];
}
export interface RandomTableConversion { table: RandomTable | undefined; problems: string[] }

const COINS: Record<string, Coin> = { cp: 'cp', pc: 'cp', sp: 'sp', pp: 'pp', ep: 'ep', pe: 'ep', gp: 'gp', po: 'gp', pl: 'pp' };
/** `PP` é platina em inglês e prata em português; um texto com PO, PC ou PL está em português. */
const coinOf = (code: string, portuguese: boolean): Coin | undefined => (portuguese && code === 'pp' ? 'sp' : COINS[code]);

const key = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();

function plurals(word: string): string[] {
  if (/man$/.test(word)) return [word.replace(/man$/, 'men')];
  if (/fe?$/.test(word)) return [word.replace(/fe?$/, 'ves'), `${word}s`];
  if (/[^aeiou]y$/.test(word)) return [word.replace(/y$/, 'ies')];
  if (/(?:s|x|z|ch|sh)$/.test(word)) return [`${word}es`];
  return [`${word}s`];
}

type Entry = TableNames & { kind: 'creature' | 'item' | 'table' };

function nameIndex(lookups: RandomTableLookups): Map<string, Entry> {
  const index = new Map<string, Entry>();
  const add = (kind: Entry['kind'], entries: readonly TableNames[]): void => {
    for (const { id, name } of entries) {
      const words = key(name).split(' ');
      const forms = [words.join(' ')];
      // O compêndio também tem nomes já no plural ("Potions of Healing").
      if (words.length > 1) forms.push([(words[0] ?? '').replace(/s$/, ''), ...words.slice(1)].join(' '));
      // "Goblin Warriors" e "Potions of Healing": o plural fica no fim ou na primeira palavra.
      for (const at of new Set([0, words.length - 1])) {
        for (const plural of plurals(words[at] ?? '')) forms.push(words.map((word, i) => (i === at ? plural : word)).join(' '));
      }
      for (const form of forms) if (form && !index.has(form)) index.set(form, { kind, id, name });
    }
  };
  add('creature', lookups.creatures);
  add('item', lookups.items);
  add('table', lookups.tables);
  return index;
}

const COUNT = String.raw`\d*d\d+(?:\s*[+\-−–]\s*\d+)?|\d[\d.,]*`;
const COINS_RE = new RegExp(String.raw`^(${COUNT})\s*(?:[x×*]\s*(\d[\d.,]*)\s*)?(cp|sp|ep|gp|pp|pc|pe|po|pl)$`, 'i');
const NAMED_RE = new RegExp(String.raw`^(?:(${COUNT}|an?|uma?)\s+)?(.+)$`, 'i');

/** `d6 − 1` → `1d6-1`; `1,000` → `1000`. */
function diceText(raw: string | undefined): string {
  if (raw === undefined || /^(?:an?|uma?)$/i.test(raw)) return '1';
  const text = raw.toLowerCase().replace(/\s+/g, '').replace(/[−–]/g, '-');
  return text.includes('d') ? text.replace(/^d/, '1d') : text.replace(/[.,]/g, '');
}

function structured(piece: string, index: Map<string, Entry>, portuguese: boolean): RandomTableResult | undefined {
  const text = piece.trim().replace(/[.;]$/, '');
  const coins = COINS_RE.exec(text);
  const coin = coins && coinOf((coins[3] ?? '').toLowerCase(), portuguese);
  if (coins && coin) {
    const times = Number(diceText(coins[2] ?? '1'));
    const amount = RandomTableDiceSchema.safeParse(diceText(coins[1]));
    if (amount.success && times <= 10_000) return { kind: 'coins', coin, amount: amount.data, ...(times > 1 ? { times } : {}) };
    // "5.000 PO" passa do maior número fixo: vira 5 × 1.000.
    const flat = Number(diceText(coins[1]));
    if (coins[2] === undefined && flat % 1000 === 0 && flat <= 1_000_000) return { kind: 'coins', coin, amount: String(flat / 1000), times: 1000 };
    return undefined;
  }
  const whole = index.get(key(text));
  const named = NAMED_RE.exec(text);
  const entry = whole ?? index.get(key(named?.[2] ?? ''));
  const count = RandomTableDiceSchema.safeParse(whole ? '1' : diceText(named?.[1]));
  if (!entry || !count.success) return undefined;
  if (entry.kind === 'creature') return { kind: 'creature', name: entry.name, monsterId: entry.id, count: count.data };
  if (entry.kind === 'item') return { kind: 'item', name: entry.name, itemId: entry.id, count: count.data };
  return { kind: 'table', tableId: entry.id, count: count.data };
}

/** Só vira estrutura quando todas as partes são reconhecidas; senão o texto fica inteiro, sem perder nada. */
function resultsOf(text: string, index: Map<string, Entry>, portuguese: boolean): RandomTableResult[] {
  const whole = structured(text, index, portuguese);
  if (whole) return [whole];
  const parts = text.split(/\s*[,;]\s+(?:(?:and|e)\s+)?|\s+(?:and|e)\s+/i).filter((part) => part.trim());
  if (parts.length > 1 && parts.length <= MAX_RANDOM_TABLE_RESULTS) {
    const all = parts.flatMap((part) => structured(part, index, portuguese) ?? []);
    if (all.length === parts.length) return all;
  }
  return [{ kind: 'text', text }];
}

/** O dado mais comum que vai de `min` a `max`, ou o menor que alcança o fim. */
function inferDice(min: number, max: number): string {
  const sides = [4, 6, 8, 10, 12, 20, 100];
  if (min >= 2 && max % min === 0 && [...sides, 3].includes(max / min) && min <= 4) return `${min}d${max / min}`;
  return `1d${sides.find((n) => n >= max) ?? 100}`;
}

const ROW = /^(\d{1,3})(?:\s*[-–—−]\s*(\d{1,3}))?(?:\s*[|:.)]\s*|\s+|$)(.*)$/;
const HEADER_DICE = /(?:^|[\s(|])(\d*d(?:3|4|6|8|10|12|20|100|%)(?:\s*\+\s*\d*d?\d+)*)(?=$|[\s)|:])/i;
const HEADER_DICE_END = /(?:^|[\s(])\d*d(?:\d+|%)\)?$/i;

export function convertRandomTable(source: string, lookups: RandomTableLookups): RandomTableConversion {
  const problems: string[] = [];
  const lines = source.replace(/\r/g, '').split('\n').map((line) => line.replace(/\t/g, ' ').replace(/^\s*\|/, '').replace(/\|\s*$/, '').replace(/\s+/g, ' ').trim())
    .filter((line) => line && !/^[-|: ]+$/.test(line));
  const head: string[] = [];
  const rows: { min: number; max: number; text: string }[] = [];
  for (const line of lines) {
    const match = ROW.exec(line);
    const number = (raw: string): number => (/^0+$/.test(raw) ? 100 : Number(raw));
    const min = match ? number(match[1] ?? '') : 0;
    const max = match?.[2] === undefined ? min : number(match[2]);
    const last = rows.at(-1);
    // A linha quebrada de um texto pode começar com um número ("3 wolves"): só a sequência abre uma faixa.
    if (match && min <= max && (last ? min === last.max + 1 : min <= 20)) rows.push({ min, max, text: match[3] ?? '' });
    else if (last) {
      if (match?.[2] !== undefined) problems.push(`A faixa ${match[1]}–${match[2]} está fora da sequência e ficou no texto da faixa anterior.`);
      last.text = `${last.text} ${line}`.trim();
    } else head.push(line);
  }

  // Sem números, "2d4 lobos" também tem dado: aí só vale o que fecha a linha, como "Clima (d6)".
  const diceLine = head.findIndex((line) => (rows.length > 0 ? HEADER_DICE.test(line) : HEADER_DICE_END.test(line)));
  const diceHead = head[diceLine] ?? '';
  let dice = HEADER_DICE.exec(diceHead)?.[1]?.toLowerCase().replace(/\s+/g, '').replace('d%', 'd100').replace(/(^|\+)d/g, (_, sign: string) => `${sign}1d`);
  const inDiceLine = diceHead.replace(HEADER_DICE, ' ').replace(/[|()]/g, ' ').replace(/\s+/g, ' ').trim();
  const title = rows.length > 0 ? (head.find((_, i) => i !== diceLine) ?? inDiceLine) : diceLine > 0 ? (head[0] ?? '') : inDiceLine;
  // Uma lista sem números: cada linha é um resultado.
  if (rows.length === 0 && head.length > 1) {
    rows.push(...head.slice(diceLine + 1).map((line, i) => ({ min: i + 1, max: i + 1, text: line.replace(/^[-•*]\s*/, '') })));
    problems.push('O texto não tem números: cada linha virou uma faixa. Confira se o título não entrou como resultado.');
  }
  if (rows.length === 0) return { table: undefined, problems: ['Nenhuma faixa encontrada. Cole uma linha por resultado, como "1–5 2d4 lobos".'] };
  if (rows.length > MAX_RANDOM_TABLE_ROWS) return { table: undefined, problems: [`A tabela tem ${rows.length} faixas; o máximo é ${MAX_RANDOM_TABLE_ROWS}.`] };

  const from = rows[0]?.min ?? 1;
  const to = rows.at(-1)?.max ?? 1;
  if (dice === undefined || !RandomTableDiceSchema.safeParse(dice).success) {
    dice = inferDice(from, to);
    problems.push(`O dado não estava no texto; usei ${dice}.`);
  }
  const { gaps } = randomTableCoverage(dice, rows);
  if (gaps.length > 0 || to > diceBounds(dice).max) problems.push('As faixas não batem com o dado. Confira as linhas.');

  const index = nameIndex(lookups);
  const portuguese = /\d\s*(?:PO|PC|PL)\b/i.test(source);
  const parsed = RandomTableSchema.safeParse({
    name: title.slice(0, 100).trim() || 'Tabela colada', dice,
    rows: rows.map(({ min, max, text }) => {
      if (!text) problems.push(`A faixa ${min}${max > min ? `–${max}` : ''} está sem texto.`);
      if (text.length > 1000) problems.push(`O texto da faixa ${min} foi cortado em 1.000 caracteres.`);
      return { min, max, results: text ? resultsOf(text.slice(0, 1000).trim(), index, portuguese) : [{ kind: 'text', text: 'Sem resultado' }] };
    }),
  });
  if (!parsed.success) return { table: undefined, problems: [...problems, parsed.error.issues[0]?.message ?? 'Não foi possível montar a tabela.'] };
  return { table: parsed.data, problems };
}
