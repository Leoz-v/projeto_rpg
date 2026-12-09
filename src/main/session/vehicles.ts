import { chargedItem, storedUnitWeight, InventorySchema, type Inventory } from 'rules-engine';
import { MAX_REGISTERED_VEHICLES, MAX_COINS, MAX_INVENTORY_ITEMS, toPointer, type Intent, type PatchOp, type RegisteredVehicle, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type VehicleIntent = Extract<Intent, { kind: 'vehicle.create' | 'vehicle.update' | 'vehicle.remove' | 'vehicle.hp' | 'vehicle.transfer' | 'vehicle.coins' }>;

function cargoLoad(ctx: SessionContext, cargo: Inventory): { cargoWeight: number; cargoUnknown: number } {
  let cargoWeight = Object.values(cargo.currency).reduce((sum, n) => sum + n, 0) / 50;
  let cargoUnknown = 0;
  for (const entry of cargo.items) {
    const weight = storedUnitWeight(entry, (id) => ctx.deps.item(id));
    if (weight === undefined) cargoUnknown++;
    else cargoWeight += weight * entry.quantity;
  }
  return { cargoWeight, cargoUnknown };
}
function crewCount(vehicle: RegisteredVehicle) {
  return vehicle.hiredCrew + vehicle.occupants.filter((o) => o.role === 'crew').length;
}
export function requireReadyVehicle(ctx: SessionContext, id: string, travelers: readonly string[]): RegisteredVehicle {
  const vehicle = ctx.current.vehicles?.[id];
  if (!vehicle) throw violation('Veículo não encontrado');
  if (vehicle.hp === 0) throw violation('Veículo destruído');
  if (crewCount(vehicle) < vehicle.crewRequired) throw violation('Tripulação insuficiente');
  if (vehicle.occupants.filter((o) => o.role === 'passenger').length > vehicle.passengerCapacity) throw violation('Passageiros acima da capacidade');
  const assigned = new Set(vehicle.occupants.map((o) => o.characterId));
  if (travelers.some((traveler) => !assigned.has(traveler))) throw violation('Todos os viajantes precisam estar a bordo');
  if (vehicle.occupants.some((o) => !travelers.includes(o.characterId))) throw violation('Inclua todos os personagens a bordo na viagem');
  const load = cargoLoad(ctx, vehicle.cargo);
  if (load.cargoUnknown || load.cargoWeight > vehicle.cargoTons * 2000) throw violation('Peso desconhecido ou carga acima da capacidade');
  return vehicle;
}

export function mutateVehicle(ctx: SessionContext, role: Role, intent: VehicleIntent): PatchOp[] {
  ctx.requireGm(role);
  const vehicles = ctx.current.vehicles ?? {};
  if (intent.kind === 'vehicle.create') {
    if (Object.keys(vehicles).length >= MAX_REGISTERED_VEHICLES) throw violation('Limite de veículos atingido');
    const item = ctx.deps.item(intent.data.itemId);
    if (item?.kind !== 'gear' || !item.vehicle) throw violation('Modelo de veículo inválido');
    const stats = item.vehicle;
    const vehicle: RegisteredVehicle = {
      id: ctx.deps.newId(), revision: 1, itemId: item.id, typeName: item.name.slice(0, 100),
      name: intent.data.name, description: '', occupants: [], hiredCrew: 0,
      speedMph: stats.speedMph, crewRequired: stats.crew, passengerCapacity: stats.passengers,
      cargoTons: stats.cargoTons, ac: stats.ac, hp: stats.hp, hpMax: stats.hp,
      ...(stats.damageThreshold === undefined ? {} : { damageThreshold: stats.damageThreshold }),
      cargo: { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } }, cargoWeight: 0, cargoUnknown: 0,
    };
    return [{ op: 'add', path: '/vehicles', value: { ...vehicles, [vehicle.id]: vehicle } }];
  }
  const current = vehicles[intent.data.vehicleId];
  if (!current) throw violation('Veículo não encontrado');
  if (current.revision !== intent.data.expectedRevision) throw violation('Veículo alterado; revise a versão atual');
  const path = toPointer('vehicles', current.id);
  const replace = (changes: Partial<RegisteredVehicle>): PatchOp => ({
    op: 'replace', path, value: { ...current, ...changes, revision: current.revision + 1 },
  });
  if (intent.kind === 'vehicle.remove') {
    if (ctx.current.travel?.vehicleId === current.id) throw violation('Encerre a viagem antes de remover o veículo');
    if (current.occupants.length || current.hiredCrew || current.cargo.items.length || Object.values(current.cargo.currency).some((n) => n > 0)) throw violation('Esvazie o veículo e libere os ocupantes primeiro');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'vehicle.update') {
    const { name, description, occupants, hiredCrew } = intent.data;
    if (occupants.some((o) => !ctx.current.characters[o.characterId])) throw violation('Personagem não encontrado');
    if (occupants.some((o) => Object.values(vehicles).some((v) => v.id !== current.id && v.occupants.some((p) => p.characterId === o.characterId)))) throw violation('Personagem já está em outro veículo');
    if (occupants.filter((o) => o.role === 'passenger').length > current.passengerCapacity) throw violation('Limite de passageiros excedido');
    if (ctx.current.travel?.vehicleId === current.id) {
      const travelers = ctx.current.travel.characterIds;
      if (travelers.length !== occupants.length || occupants.some((o) => !travelers.includes(o.characterId))) throw violation('Encerre a viagem antes de mudar os ocupantes');
    }
    return [replace({ name, description, occupants, hiredCrew })];
  }
  if (intent.kind === 'vehicle.hp') {
    const { kind, amount } = intent.data;
    if (kind === 'damage' && amount < (current.damageThreshold ?? 0)) throw violation('Dano abaixo do limiar do veículo');
    const hp = kind === 'damage' ? Math.max(0, current.hp - amount) : Math.min(current.hpMax, current.hp + amount);
    return [replace({ hp })];
  }
  const data = intent.data;
  const character = ctx.current.characters[data.characterId];
  if (!character || !current.occupants.some((o) => o.characterId === character.id)) throw violation('Personagem não está a bordo');
  if (ctx.current.combat || character.form) throw violation('Organize a carga fora de combate e transformação');
  const cargo = structuredClone(current.cargo);
  const personal = structuredClone(character.inventory);
  const source = data.direction === 'load' ? personal : cargo;
  const target = data.direction === 'load' ? cargo : personal;
  if (intent.kind === 'vehicle.transfer') {
    const { instanceId, quantity, expectedQuantity } = intent.data;
    const index = source.items.findIndex((e) => e.instanceId === instanceId);
    const entry = source.items[index];
    if (!entry || entry.quantity !== expectedQuantity || quantity > entry.quantity) throw violation('Quantidade alterada');
    if (entry.equipped || entry.attuned || entry.pact) throw violation('Desequipe e desvincule o item antes de transferir');
    if (quantity !== entry.quantity && (entry.chargesSpent !== undefined || chargedItem(ctx.deps.item(entry.itemId)))) throw violation('Transfira a entrada com cargas inteira');
    const moved = { ...entry, quantity };
    if (quantity === entry.quantity) source.items.splice(index, 1);
    else { entry.quantity -= quantity; moved.instanceId = ctx.deps.newId(); }
    target.items.push(moved);
  } else {
    const { coin, quantity, expectedQuantity } = intent.data;
    if (source.currency[coin] !== expectedQuantity || source.currency[coin] < quantity || target.currency[coin] + quantity > MAX_COINS) throw violation('Saldo alterado ou inválido');
    source.currency[coin] -= quantity; target.currency[coin] += quantity;
  }
  for (const inventory of [cargo, personal]) {
    const count = inventory.items.length + (inventory.containers ?? []).reduce((sum, c) => sum + 1 + c.items.length, 0);
    if (count > MAX_INVENTORY_ITEMS || !InventorySchema.safeParse(inventory).success) throw violation('Limite ou identidade de inventário inválida');
  }
  const load = cargoLoad(ctx, cargo);
  if (data.direction === 'load' && (load.cargoUnknown || load.cargoWeight > current.cargoTons * 2000)) throw violation('Peso desconhecido ou carga acima da capacidade');
  return [replace({ cargo, ...load }), { op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: personal }];
}
