export * from './math';
export * from './types';
export { pruneSelections, resolveBuild, type ResolvedBuild, type SourcedEffect } from './build';
export { deriveSheet, evaluatePredicate, type PredicateContext, type RollContext, type SheetInput, TABLE_CONDITION_SOURCE, type TableConditions, UNARMED_INSTANCE_ID } from './sheet';
export { applyDamage, damageNotes, type AppliedDamage, type DamageInstance, type DamageResult, type DamageStep } from './damage';
export { type DiceRoll, type ScoredDie, InvalidCampaignDice, maximumDiceRng, MAX_RNG, type Rng, type RollDiceOptions, rollDice, seededRng } from './dice';
export { diceBounds, MAX_RANDOM_TABLE_DEPTH, MAX_RANDOM_TABLE_ROLLS, randomTableCoverage, type RandomTableRange, type RolledRandomTable, type RolledTableResult, rolledCreatures, rollRandomTable } from './random-tables';
export { CREATURES_PER_CHARACTER, defaultMaxCr, type EncounterCandidate, type GeneratedEncounter, generateEncounter } from './encounter-generator';
export { completeItem, completeRolledItems, generateTreasure, type ItemRef, itemRefName, rolledTreasure, type Treasure, type TreasureItem, TREASURE_SIZES, type TreasureSize } from './treasure';
export { SUGGESTED_ENVIRONMENTS } from './monster-environments';
export { type D20RollInput, type D20RollResult, type D20Step, rollD20 } from './d20';
export { cellDistanceFeet, distanceFeet, FEET_PER_SQUARE, type Footprint, type GridCell, sizeAtMost, SPACE_FEET, spaceSquares } from './space';
export * from './item-activity-costs';
export * from './spell-materials';
export { npcActivityFeatures, planNpcActivityCosts, npcActivityUnsupported } from './npc-activity-costs';
export { activityUsesAvailable, activityUsesAfterRecovery, hasActivityUses, isConsumed, itemActivities, itemActivityProblem, itemSaveApplies, itemSaveDc, itemUse, itemUseDamages, itemUseOptions, usedItemName } from './item-use';
export { availableCharges, type ChargedItem, chargedItem, type ItemCaster, itemCaster, itemMagicProblems, itemSpellCosts, itemSpellLevel, lastChargeOutcome } from './item-charges';
export { type Scroll, scrollOf, type ScrollReading, scrollReading, scrollSpells } from './scrolls';
export { type AppliedRider, type AttackRider, type ChosenRider, chosenRiderProblems, ridersOnHit, type RiderTarget, type SheetRiderOption, sneakAttackAllowed } from './attack-riders';
export { applyDamageReaction, type DamagePart, damagePartsOf, damageReactionProblem, type DamageReactionResult, interceptDamage, interceptionChoices, reduceDamage, resistibleTypes, type SheetDamageReaction, type SheetRollReaction } from './damage-reactions';
export { addInspirationDie, applyOwnUse, HEROIC_INSPIRATION, HEROIC_INSPIRATION_ID, type InspirationRoll, inspirationRollOf, inspirationUseless, type OwnRoll, type OwnRollResult, type SelfUse, selfUseLabel, type SheetSelfInspiration } from './inspiration';
export { featureEnded, isMonkWeapon, isPoolUse, poolConditions, type ResolvedFeaturePart, type SheetFeatureUse, wearsHeavyArmor } from './feature-uses';
export { baseItemOptions, inventoryEntryProblems, resolveInventory } from './items';
export { publishedItemChangeProblem, reconcileInventoryEntry, type ReconciledEntry } from './item-reconcile';
export { inventoryUnitWeight } from './carrying';
export { ABILITY_ROLL_DICE, ABILITY_ROLL_SIDES, type AbilityRollSet, rollAbilityScores, usesRolledValues } from './ability-scores';
export { applyHitPointChange, clampHitPoints, currentHitPoints, instanceBaseMaximum, withInstanceMaximum, type InstanceHitPoints, type HitPointChange, isBloodied, type HitPointResult, type HitPointState } from './hit-points';
export { DEATH_SAVE_DC, type DeathDamageEvent, deathAfterDamage, deathAfterHealing, type DeathSaveOutcome, type DeathSaveState, isDying, NO_DEATH_SAVES, resolveDeathSave, revivedHp, reviveProblem, stabilized, wanedPenalty, zeroHpDc } from './death';
export { concentrationDc } from './concentration';
export { addDice, addFlat, applySpellBoosts, cantripTier, maxDice, multiplyDice, type ResolvedSpellDamage, type ResolvedSpellPart, resolveSpellParts, type SpellBoostCast, type SpellCastOptions, spellDamageWith, spellMatches } from './spells';
export { availableHitDice, npcHitDice, MAX_NPC_HIT_DICE, type NpcHitDie, exhaustionAfterLongRest, type HitDiceSpent, hitDieHealing, MIN_HP_TO_REST } from './rest';
export { availableSpellSlots, NO_SPELL_SLOTS_SPENT, recoverChosenSlots, recoverPactSlots, type SlotPool, type SpellSlotsSpent, spellSlotsAfterRest, withCreatedSlot, withSpentSlot } from './spell-slots';
export { availableUses, type ResourceRechargeRule, type ResourcesSpent, resourcesAfterRest, resourcesAtTurnStart } from './resources';
export {
  abilityCheckD20,
  d20StepNotes,
  type DamageGroup,
  type DamageOptions,
  type DeclaredRoll,
  d20Mode,
  matchesAgainst,
  type RollAgainst,
  rollReminders,
  rollWeaponDamage,
  type SheetD20,
  sheetD20,
  type SheetRollTarget,
  spellAttackD20,
  type WeaponDamageRoll,
} from './sheet-roll';
export {
  type AttackInput,
  type AttackResult,
  attacksPerAction,
  creatureDefenses,
  creatureSaveBonus,
  creatureSaveContributions,
  criticalDice,
  lightAttackDamageBonus,
  resolveAttack,
  resolveSave,
  saveDamage,
  rollActionDamage,
  type SaveInput,
  type SaveResult,
} from './attack';
export {
  cleaveDamageBonus,
  grazeDamage,
  MASTERY_ACTIONS,
  MASTERY_NAME,
  type MasteryAction,
  type MasteryContext,
  type MasteryOutcome,
  masteryOutcome,
  SLOW_SPEED_PENALTY,
  TIMED_MASTERIES,
  TIMED_MASTERY_UNTIL,
  type TimedMastery,
  timedMastery,
  timedMasteryNote,
  TOPPLE_DC_BASE,
  toppleDc,
} from './mastery';
export { expiresAt, type FollowerOrder, type InitiativeOrder, nextTurn, nextTurnRound, previousTurn, sortByInitiative, sortWithFollowers, type TurnEdge, type TurnExpiry, type TurnPosition, turnAfterRemoval } from './combat';
export {
  type AttackedConditionEffects,
  attackedConditions,
  CLOSE_RANGE_FT,
  type ConditionRoll,
  type ConditionRollEffects,
  conditionDefenses,
  conditionSource,
  creatureD20,
  type CreatureD20,
  effectiveConditions,
  ownRollConditions,
  SPEED_ZERO_CONDITIONS,
  withoutDependents,
} from './conditions';
export {
  attackedByEffects,
  creatureAc,
  creatureAcDetails,
  type CreatureAcContribution,
  creatureAttacksAgainst,
  creatureReminders,
  creatureRollEffects,
  creatureTraitAttacksAgainst,
  creatureTraitRoll,
  creatureTraits,
  type CreatureTraitRoll,
  hasUnsupportedCreatureEffect,
  type NamedEffects,
  withEffectDefenses,
} from './creature-effects';
export {
  absorbedHealing,
  aurasOf,
  type ContactDamageTrait,
  contactDamageOf,
  damageTakenEffects,
  monsterTurnStartHeal,
  noHealingTrait,
  suppressedHealing,
  type TurnStartHeal,
  turnStartRolls,
  type ZeroHpSaveCheck,
  zeroHpSaveOf,
} from './monster-reactions';
export { type TargetDamage, targetDamage } from './target-damage';
export { availableMonsterUses, LEGENDARY_ACTIONS_ID, LEGENDARY_RESISTANCE_ID, type LimitedFeature, monsterUsesAtTurnStart, monsterUsesAfterRest, monsterSpellUseId, monsterUseMax, type MonsterUseLimit, pendingRecharges, RECHARGE_DIE, withMonsterUse } from './monster-uses';
export { multiattackFits, type MultiattackSlot, multiattackSlots } from './multiattack';
export { type MonsterSpell, monsterSpells, spellcastingOf } from './monster-spells';
export { checkActionCasts, COUNTERSPELL, COUNTERSPELL_ID, counterable, counterRefundsSlot, counterspellCheckDc, spellReflected, spellReflectionOf, type SpellReflectionTrait } from './counterspell';
export { CONDITION_NAME, DAMAGE_NAME } from './names';
export {
  ambientLightLevel,
  classifyPerception,
  creatureVisionProfile,
  type DarknessContribution,
  DEFAULT_VISION_PROFILE,
  deriveVisionProfile,
  type IlluminationContribution,
  isPerceived,
  type LightContribution,
  type LightLevel,
  type LightPreset,
  lightPresetForItem,
  lightPresetForSpell,
  type MapEnvironment,
  maxVisionRangeFeet,
  type PerceptionInput,
  type PerceptionKind,
  resolveEffectiveLight,
  SRD_LIGHT_GEAR_PRESETS,
  SRD_LIGHT_SPELL_PRESETS,
  type TimeOfDay,
  type VisionProfile,
} from './vision';
export { areaCells, type AreaTemplate, cellInArea, CONE_HALF_ANGLE, footprintCells, footprintInArea, type GridPoint, placeArea } from './areas';
export {
  type AfterRollContext,
  type AfterRollOption,
  type AfterRollResult,
  checkAfterRoll,
  checkMetamagic,
  checkOverchannel,
  type DiePick,
  durationMinutes,
  empoweredDice,
  METAMAGIC_AFTER_ROLL,
  type MetamagicContext,
  type MetamagicRequest,
  type MetamagicResult,
  OVERCHANNEL_COUNTER,
  overchannelBacklash,
  rerollDamageDice,
  type RerollResult,
  TRANSMUTABLE_DAMAGE,
  transmuteParts,
} from './metamagic';
export { checkSummonPicks, itemSummon, type SummonChoice, summonChoices, summonView, type SpellBlockView, type SummonView } from './summons';
export { parseSpellBlockId, resolveCreature, scaled, spellBlockCreature, spellBlockId, spellBlockOf, type SpellBlockParams } from './spell-blocks';
export { limbSevered, type SeveredLimbTrait, severedLimbOf, smallerSize, splitDamage, splitHalves, splitTriggered } from './monster-summons';
export { beastFormLimit, beastFormProblem, crLabel, type ShapeLimit, shapeProblem, type SheetForm, shapeShiftOf, shiftedCreature, shiftedVariant, WILD_SHAPE, wildShapeTempHp } from './forms';
export { timesDice, trapEffect, trapLevels } from './traps';
export { encounterBudget, type EncounterDifficulty, encounterDifficulty } from './encounters';
export { COIN_VALUE_CP, costInCp, payCoins, purseInCp, serviceOf, servicePrice } from './coins';
export { customBackground, trinketItemId } from './backgrounds';
export { clampExhaustionCauses, fallDice, hazardDc, lockedExhaustion, MAX_FALL_DICE } from './hazards';
export { afflictionRestRules, catchesAffliction, fightAffliction, halvedHitDieHealing, healingBlocked, laughterOver, symptomatic } from './afflictions';
export { exertionPerHour, extendedTravelDcs, MAX_TRAVEL_HOURS, maxTravelPace, PACE_NAME, TERRAIN_NAME, TRAVEL, TRAVEL_CHECK, TRAVEL_DAY_HOURS, type TravelCheck, travelMiles, travelPaceCheck, travelPaceOf, travelSetupProblem, travelTerrain } from './travel';
export { CRAFT_ARCANA_NAME, type CraftLookup, type CraftPlan, CRAFTING, craftPlan, craftProblems, craftProgress, MATERIALS_CHANCE, scribedScroll } from './crafting';
export { MOUNT_FALL_DC, mountMovementCost, mountProblem, type UnderwaterAttack, underwaterAttack, UNDERWATER_RESISTANCE } from './mounted-underwater';
export { drainedHealing, exhaustionAfterCure, mirrorImageDiverts, mirrorImageIgnored, splitHealingProblem } from './restoration';
export { type ConditionOrigin, conditionWard, damagePenaltyAmount, retaliationApplies, withoutRevealed } from './spell-modifiers';

export * from './containers';

export { bastionSpecialSlots } from './bastions';

export { validWizardPreparation, effectiveWizardPreparation } from './wizard-preparation';

export { npcHealingUse, npcAccessoryDefenses, npcAccessoryActive, npcInventoryDefenses, npcAccessorySaveEffects, npcInventorySaveEffects, npcAccessoryPassiveEffects, npcInventoryPassiveEffects } from './npc-items';

export { npcWeaponSupported, npcWeaponDefinition, npcWeaponAttack, type NpcWeaponAttack, type NpcWeaponDefinition } from './npc-weapons';

export { npcArmorDefinition, npcArmorActive, npcArmorDefense, type NpcArmorLoadout, type NpcArmorDefinition } from './npc-armor';

export { npcItemCastingSupported, npcItemCastingProblems, npcItemCaster, npcItemSpellChoices } from './npc-item-spells';

export { npcScrollReading, type NpcScrollPermission } from './npc-scrolls';

export { climbingDistance, creatureMovementSpeeds } from './movement';
export {
  criticalDamageBonus,
  type CriticalDiceRoll,
  criticalRuleNote,
  filterSpellMaterials,
  flankingOutcome,
  type FlankingOutcome,
  footprintsOnOppositeSides,
  type HealingPotionInfo,
  healingPotionInfo,
  healingPotionMaximized,
  isFlankedByPair,
  isHealingPotion,
  type PotionActionMode,
  rollCriticalDice,
  shouldApplyZeroHpExhaustion,
} from './homebrew-rules';
