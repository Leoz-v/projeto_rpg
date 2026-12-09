import { payCoins } from 'rules-engine';
import { MAX_BASTION_FACILITIES, MAX_COINS, toPointer, type Intent, type PatchOp, type RegisteredBastion, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type BastionIntent = Extract<Intent, { kind: 'bastion.create' | 'bastion.update' | 'bastion.remove' | 'bastion.build' | 'bastion.facility.update' | 'bastion.facility.remove' | 'bastion.order' | 'bastion.turn' }>;

/** Persistência e relógio de campanha. Efeitos específicos de instalações são arbitrados pelo mestre. */
export function mutateBastion(ctx: SessionContext, playerId: string, role: Role, intent: BastionIntent): PatchOp[] {
  if (intent.kind !== 'bastion.order') ctx.requireGm(role);
  const bastions = ctx.current.bastions ?? {};
  if (intent.kind === 'bastion.create') {
    const { characterId, name } = intent.data;
    ctx.ownCharacter(playerId, role, characterId);
    if (Object.values(bastions).some((entry) => entry.characterId === characterId)) throw violation('Personagem já possui um bastião');
    if (Object.keys(bastions).length >= 30) throw violation('Limite de bastiões atingido');
    const bastion: RegisteredBastion = { id: ctx.deps.newId(), characterId, name, description: '', revision: 1, turn: 0, days: 0, facilities: [], history: [] };
    return [{ op: 'add', path: '/bastions', value: { ...bastions, [bastion.id]: bastion } }];
  }
  const current = bastions[intent.data.bastionId];
  if (!current) throw violation('Bastião não encontrado');
  const owner = ctx.ownCharacter(playerId, role, current.characterId);
  if (current.revision !== intent.data.expectedRevision) throw violation('Bastião alterado; revise a versão atual');
  const path = toPointer('bastions', current.id);
  const replace = (changes: Partial<RegisteredBastion>): PatchOp => ({
    op: 'replace', path, value: { ...current, ...changes, revision: current.revision + 1 },
  });
  if (intent.kind === 'bastion.update') return [replace({ name: intent.data.name, description: intent.data.description })];
  if (intent.kind === 'bastion.remove') {
    if (current.facilities.length) throw violation('Remova as instalações antes de excluir o bastião');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'bastion.build') {
    if (ctx.current.combat) throw violation('Construção fora de combate');
    if (current.facilities.length >= MAX_BASTION_FACILITIES) throw violation('Limite de instalações atingido');
    const { name, kind, size, hirelings, defenders, disabled, notes, costGp, days } = intent.data;
    if (days > 0 && (hirelings > 0 || defenders > 0)) throw violation('Instalação em construção não pode ter pessoal ativo');
    const after = payCoins(owner.inventory.currency, costGp * 100);
    if (after === null || Object.values(after).some((n) => n > MAX_COINS)) throw violation('Saldo insuficiente ou troco acima do limite');
    return [
      replace({ facilities: [...current.facilities, { id: ctx.deps.newId(), name, kind, size, hirelings, defenders, disabled, notes, costGp, daysRemaining: days, order: null }] }),
      ...(costGp === 0 ? [] : [{ op: 'replace' as const, path: toPointer('characters', owner.id, 'inventory', 'currency'), value: after }]),
    ];
  }
  if (intent.kind === 'bastion.turn') {
    if (ctx.current.combat) throw violation('Resolva o turno do bastião fora de combate');
    if (current.turn >= 1000000) throw violation('Limite de turnos atingido');
    const active = current.facilities.filter((facility) => facility.order !== null && !facility.disabled && facility.daysRemaining === 0);
    const outcomes = new Map(intent.data.results.map((entry) => [entry.facilityId, entry.outcome]));
    if (outcomes.size !== active.length || active.some((facility) => !outcomes.has(facility.id))) throw violation('Informe exatamente um resultado para cada ordem pendente');
    const results = active.flatMap((facility) => {
      const outcome = outcomes.get(facility.id);
      return facility.order !== null && outcome !== undefined ? [{ facilityId: facility.id, facilityName: facility.name, order: facility.order, outcome }] : [];
    });
    const completed = current.facilities.filter((facility) => facility.daysRemaining > 0 && facility.daysRemaining <= 7).map((facility) => facility.name);
    const turn = current.turn + 1;
    return [replace({
      turn, days: current.days + 7,
      facilities: current.facilities.map((facility) => ({ ...facility, daysRemaining: Math.max(0, facility.daysRemaining - 7), order: null })),
      history: [...current.history, { turn, at: ctx.deps.now(), notes: intent.data.notes, results, completed }].slice(-12),
    })];
  }
  const id = intent.data.facilityId;
  const facility = current.facilities.find((entry) => entry.id === id);
  if (!facility) throw violation('Instalação não encontrada');
  if (intent.kind === 'bastion.facility.remove') {
    if (facility.order !== null) throw violation('Cancele a ordem antes de remover a instalação');
    return [replace({ facilities: current.facilities.filter((entry) => entry.id !== id) })];
  }
  if (intent.kind === 'bastion.facility.update') {
    const { name, hirelings, defenders, disabled, notes } = intent.data;
    // Tamanho e tipo de construção não são editáveis gratuitamente.
    if (intent.data.kind !== facility.kind || intent.data.size !== facility.size) throw violation('Tipo e tamanho são definidos na construção');
    if (facility.daysRemaining > 0 && (hirelings > 0 || defenders > 0)) throw violation('Instalação em construção não pode ter pessoal ativo');
    if (disabled && facility.order !== null) throw violation('Cancele a ordem antes de desativar a instalação');
    return [replace({ facilities: current.facilities.map((entry) => entry.id === id ? { ...entry, name, hirelings, defenders, disabled, notes } : entry) })];
  }
  const order = intent.data.order;
  if (order !== null && (facility.disabled || facility.daysRemaining > 0 || facility.kind !== 'special' || facility.hirelings === 0)) throw violation('Ordem exige instalação especial operacional com ajudantes');
  return [replace({ facilities: current.facilities.map((entry) => entry.id === id ? { ...entry, order } : entry) })];
}
