import { type RandomTable, type RolledRandomTable, type RolledTableResult, completeRolledItems, itemRefName, rolledCreatures, rolledTreasure, rollRandomTable } from 'rules-engine';
import { type Intent, MAX_COINS, MAX_ITEM_QUANTITY, MAX_TABLE_CREATURES, MAX_TREASURE_ITEMS, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { MAX_ROLL_TABLES, MAX_ROLL_TABLES_SIZE, remapTableRefs, type RollTableRecord, tableRefs } from '../../shared/roll-tables';
import { type SessionContext, violation } from './context';
import { recordedDiceTerms } from './damage-playback';

type RollTableIntent = Extract<Intent, { kind: 'roll_table.create' | 'roll_table.update' | 'roll_table.remove' | 'roll_table.import' | 'roll_table.roll' }>;

const COIN_LABEL = { cp: 'PC', sp: 'PP', ep: 'PE', gp: 'PO', pp: 'PL' } as const;
const MAX_RESULT_TEXT = 2000;

/** Tabelas aleatórias da campanha (nota 0324): só o mestre as vê, edita e rola. */
export function mutateRollTables(ctx: SessionContext, playerId: string, role: Role, intent: RollTableIntent): PatchOp[] {
  ctx.requireGm(role);
  const current = ctx.current.rollTables ?? {};
  const existing = (id: string, revision?: number): RollTableRecord => {
    const record = current[id];
    if (!record) throw violation('Tabela não encontrada');
    if (revision !== undefined && record.revision !== revision) throw violation('Tabela alterada; revise a versão atual');
    return record;
  };
  const put = (records: RollTableRecord[]): PatchOp[] => {
    const next = { ...current, ...Object.fromEntries(records.map((record) => [record.id, record])) };
    if (Object.keys(next).length > MAX_ROLL_TABLES) throw violation(`No máximo ${MAX_ROLL_TABLES} tabelas por campanha`);
    if (JSON.stringify(next).length > MAX_ROLL_TABLES_SIZE) throw violation('As tabelas da campanha ocupam espaço demais; exclua alguma');
    for (const { table } of records) if (tableRefs(table).some((id) => !next[id])) throw violation(`${table.name} cita uma tabela que não existe`);
    if (ctx.current.rollTables === undefined) return [{ op: 'add', path: '/rollTables', value: next }];
    return records.map((record) => ({ op: 'add', path: toPointer('rollTables', record.id), value: record }));
  };
  const nameTaken = (name: string, id?: string): boolean => Object.values(current).some((each) => each.id !== id && each.table.name === name);

  switch (intent.kind) {
    case 'roll_table.create': {
      const { table } = intent.data;
      if (nameTaken(table.name)) throw violation(`Já existe uma tabela chamada ${table.name}`);
      return put([{ id: ctx.deps.newId(), revision: 1, table }]);
    }
    case 'roll_table.update': {
      const { id, expectedRevision, table } = intent.data;
      const record = existing(id, expectedRevision);
      if (nameTaken(table.name, id)) throw violation(`Já existe uma tabela chamada ${table.name}`);
      return put([{ id, revision: record.revision + 1, table }]);
    }
    case 'roll_table.remove': {
      const { id, expectedRevision } = intent.data;
      existing(id, expectedRevision);
      const user = Object.values(current).find((each) => each.id !== id && tableRefs(each.table).includes(id));
      if (user) throw violation(`A tabela ${user.table.name} usa esta tabela`);
      return [{ op: 'remove', path: toPointer('rollTables', id) }];
    }
    case 'roll_table.import': {
      const ids = new Map(intent.data.tables.map(({ ref }) => [ref, ctx.deps.newId()]));
      const names = new Set(Object.values(current).map((each) => each.table.name));
      return put(intent.data.tables.map(({ ref, table }) => {
        if (tableRefs(table).some((id) => !ids.has(id))) throw violation(`${table.name} cita uma tabela que não veio junto`);
        let name = table.name;
        for (let n = 2; names.has(name); n += 1) name = `${table.name.slice(0, 94)} (${n})`;
        names.add(name);
        return { id: ids.get(ref) ?? ref, revision: 1, table: { ...remapTableRefs(table, (id) => ids.get(id), ''), name } };
      }));
    }
    case 'roll_table.roll': {
      const { table } = existing(intent.data.id);
      const compendium = ctx.deps.compendium?.(ctx.current);
      const dice = rollRandomTable(table, (id): RandomTable | undefined => current[id]?.table, ctx.deps.rng);
      const rolled = compendium ? completeRolledItems(dice, compendium, ctx.deps.rng) : dice;
      const treasure = tableTreasure(rolled);
      const text = resultText(ctx, rolled);
      return [ctx.appendChat({
        kind: 'roll', ...ctx.entryBase(playerId), formula: table.dice, label: table.name, visibility: intent.data.visibility,
        rolls: rolled.roll.rolls.map(({ sides, value }) => ({ sides, value })), ...recordedDiceTerms(table.dice, rolled.roll.rolls), total: rolled.roll.total,
        tableOutcome: { tableId: intent.data.id, creatures: rolledCreatures(rolled).filter(({ monsterId }) => ctx.deps.monsterExists(monsterId)).slice(0, MAX_TABLE_CREATURES), ...treasure },
        tableResult: text.length > MAX_RESULT_TEXT ? `${text.slice(0, MAX_RESULT_TEXT - 1)}…` : text,
      })];
    }
  }
}

/** O que dá para guardar, dentro dos limites de um inventário; sem moedas nem itens, nada. */
function tableTreasure(rolled: RolledRandomTable) {
  const { coins, items } = rolledTreasure(rolled);
  if (items.length === 0 && Object.values(coins).every((amount) => amount === 0)) return {};
  const cap = (amount: number): number => Math.min(amount, MAX_COINS);
  return {
    items: items.slice(0, MAX_TREASURE_ITEMS).map((item) => ({ ...item, quantity: Math.min(item.quantity, MAX_ITEM_QUANTITY) })),
    coins: { cp: cap(coins.cp), sp: cap(coins.sp), ep: cap(coins.ep), gp: cap(coins.gp), pp: cap(coins.pp) },
  };
}

/** Uma linha por resultado; o que vem de outra tabela leva o nome dela e o que saiu no dado. */
function resultText(ctx: SessionContext, rolled: RolledRandomTable): string {
  if (!rolled.row) return 'Nenhum resultado para esta faixa.';
  return rolled.results.flatMap((result) => lines(ctx, result)).join('\n') || 'Nada.';
}

function lines(ctx: SessionContext, result: RolledTableResult): string[] {
  switch (result.kind) {
    case 'text': return [result.text];
    // O nome atual do compêndio; se a criatura ou o item não está nele, o que foi escrito na tabela.
    case 'creature': return [`${result.count} × ${(result.monsterId && ctx.deps.creature(result.monsterId)?.name) ?? result.name}`];
    case 'item': {
      if (result.ref) return [`${result.count} × ${itemRefName(result.ref, (id) => ctx.deps.item(id), (id) => ctx.deps.spell(id)?.name)}`];
      const item = result.itemId ? ctx.deps.item(result.itemId) : undefined;
      const variant = item?.kind === 'magic_item' ? item.variants.find((each) => each.id === result.variantId) : undefined;
      return [`${result.count} × ${variant?.name ?? item?.name ?? result.name}`];
    }
    case 'coins': return [`${result.amount.toLocaleString('pt-BR')} ${COIN_LABEL[result.coin]}`];
    case 'table': return [`${result.roll.name} (${result.roll.roll.total}): ${resultText(ctx, result.roll).replaceAll('\n', '; ')}`];
    case 'unrolled': return [result.reason === 'missing' ? 'Outra tabela, que não existe mais.' : `Role de novo em ${result.name ?? 'outra tabela'}: muitas rolagens encadeadas.`];
  }
}
