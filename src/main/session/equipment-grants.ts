import { isDeepStrictEqual } from 'node:util';
import { chargedItem, hasActivityUses, type InventoryEntry } from 'rules-engine';
import { MAX_COINS, MAX_INVENTORY_ITEMS, type IntentData, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

/** O rascunho é editável; só o mestre pode entregar uma concessão física. */
export function claimEquipment(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'character.equipment_claim'>): PatchOp[] {
  ctx.requireGm(role);
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  if (ctx.current.combat || character.form) throw violation('Entregue o equipamento fora de combate e transformação');
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet?.complete) throw violation('Complete a construção do personagem primeiro');
  const offer = sheet.equipmentGrants?.find(row => row.key === data.key);
  if (!offer || !isDeepStrictEqual(offer.grant, data.expected) || !isDeepStrictEqual(offer.choices, data.choices)) throw violation('Concessão alterada; revise a ficha');
  const claims = character.equipmentClaims ?? [];
  if (claims.some(row => row.key === offer.key)) throw violation('Equipamento já entregue');
  if (claims.length >= 200) throw violation('Limite de concessões entregues atingido');
  if (offer.choices.some(choice => claims.some(claim => claim.choices.some(previous => previous.key === choice.key && !isDeepStrictEqual(previous.picks, choice.picks))))) throw violation('Uma alternativa incompatível já foi entregue');
  const inventory = structuredClone(character.inventory);
  const items: InventoryEntry[] = [];
  for (const declared of offer.grant.items) {
    const problem = ctx.deps.itemProblems(declared)[0];
    if (problem) throw violation(problem);
    const definition = ctx.deps.item(declared.itemId);
    if (!definition) throw violation('Item concedido não encontrado');
    const separate = !!chargedItem(definition) || hasActivityUses(definition, declared.variantId);
    for (let index = 0; index < (separate ? declared.quantity : 1); index++) items.push({ ...declared, instanceId: ctx.deps.newId(), quantity: separate ? 1 : declared.quantity, equipped: false, attuned: false });
  }
  const count = inventory.items.length + (inventory.containers ?? []).reduce((sum, container) => sum + 1 + container.items.length, 0);
  if (count + items.length > MAX_INVENTORY_ITEMS) throw violation('Sem espaço no inventário para a concessão');
  inventory.items.push(...items);
  const coins = offer.grant.currency;
  for (const coin of ['cp', 'sp', 'ep', 'gp', 'pp'] as const) {
    const total = inventory.currency[coin] + (coins?.[coin] ?? 0);
    if (total > MAX_COINS) throw violation('Limite de moedas atingido');
    inventory.currency[coin] = total;
  }
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: inventory },
    { op: character.equipmentClaims === undefined ? 'add' : 'replace', path: toPointer('characters', character.id, 'equipmentClaims'), value: [...claims, { key: offer.key, sourceName: offer.source.name.slice(0, 100), grant: offer.grant, choices: offer.choices, at: ctx.deps.now() }] },
  ];
}
