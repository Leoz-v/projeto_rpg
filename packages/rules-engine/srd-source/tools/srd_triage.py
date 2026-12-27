"""Triagem da etapa "Completar o SRD" (nota 0092): a antiga fila `phase_4` dividida por frente.

Lido por `automation_backlog.py`. Cada grupo diz a categoria nova, o motivo e as chaves. Uma
entrada da antiga fila sem grupo, ou uma chave de grupo que não está mais na fila, é problema.

Categorias:
- monsters: traços e ações de monstro que o motor pode resolver (frente Monstros);
- features:  características de classe, subclasse, talento e espécie (frente Características);
- items:     itens mágicos ativados ou condicionais (frente Itens);
- areas:     dependem das áreas de efeito no mapa (gabarito e alvos propostos pelo Host);
- summons:   criam criaturas ou trocam o bloco (invocações, Wild Shape, formas);
- gm:        movimento, posição ou narrativa: o Host não controla, fica com o mestre;
- structural: já resolvido por outro mecanismo (as ações encadeadas pelo `multiattack` são
  detectadas sozinhas no script).
"""

GROUPS = [
    # --- Monstros ---------------------------------------------------------------------------------
    # --- Áreas ------------------------------------------------------------------------------------
    # A frente de áreas fechou (notas 0098 a 0102): o que sobra é cena, que o mestre marca com a Área livre do mapa.
    ("gm", "Efeito de cena (escuridão, fumaça, luz, terreno, teleporte): o mestre marca com a Área livre do mapa e aplica (nota 0102).", [
        "monster_action:create_whirlwind", "monster_action:darkness_aura", "monster_action:deathly_teleport",
        "monster_action:ink_cloud", "monster_action:world_shaking_movement", "monster_action:roar",
        "monster_trait:aberrant_ground",
        "item:robe_of_scintillating_colors", "item:ring_of_shooting_stars#spheres", "item:eversmoking_bottle", "item:gem_of_brightness",
    ]),
    # --- Mestre -----------------------------------------------------------------------------------
    ("gm", "Movimento, posição ou deslocamento: o Host não controla o movimento dos tokens (o mestre e a mesa conduzem).", [
        "monster_action:aquatic_charge", "monster_action:bubble_dash", "monster_action:charge", "monster_action:cunning_action",
        "monster_action:deathless_agility", "monster_action:hasten", "monster_action:leap", "monster_action:nimble_escape",
        "monster_action:prowl", "monster_action:shadow_stealth", "monster_action:ethereal_jaunt", "monster_action:ethereal_stride",
        "monster_action:tree_stride", "monster_action:teleport", "monster_action:swoop", "monster_action:reel",
        "monster_action:pursuit", "monster_action:redirect_attack", "monster_action:trampling_charge",
        "monster_trait:abduct", "monster_trait:agile", "monster_trait:air_form", "monster_trait:amorphous", "monster_trait:compression",
        "monster_trait:flyby", "monster_trait:incorporeal_movement", "monster_trait:jumper", "monster_trait:running_leap",
        "monster_trait:standing_leap", "monster_trait:water_form", "monster_trait:fire_form", "monster_trait:water_susceptibility",
        "monster_trait:reactive", "monster_trait:reactive_heads", "monster_trait:adhesive", "monster_trait:ooze_cube",
        "feature:class:barbarian/instinctive_pounce", "feature:class:fighter/tactical_shift", "feature:class:rogue/cunning_action",
        "feature:subclass:hunter/escape_the_horde", "feature:subclass:thief/fast_hands", "feature:subclass:thief/supreme_sneak",
        "feature:subclass:warrior_of_the_open_hand/fleet_step", "feature:feat:boon_of_dimensional_travel/blink_steps",
        "feature:feat:boon_of_the_night_spirit/merge_with_shadows",
        "item:boots_of_speed", "item:broom_of_flying", "item:carpet_of_flying", "item:horseshoes_of_a_zephyr",
        "item:horseshoes_of_speed", "item:winged_boots", "item:wings_of_flying", "item:oil_of_slipperiness",
    ]),
    ("gm", "Narrativo, exploração ou escolha livre do mestre: sem regra que o Host possa resolver sem distorcer.", [
        "monster_action:destroy_metal", "monster_action:nightmare_haunting", "monster_action:shriek",
        "monster_action:ignited_illumination",
        "monster_trait:bound", "monster_trait:confer_fire_resistance", "monster_trait:coven_magic", "monster_trait:draconic_origin",
        "monster_trait:ephemeral", "monster_trait:immutable_form", "monster_trait:magic_rope", "monster_trait:multiple_heads",
        "monster_trait:shielded_mind", "monster_trait:spell_storing", "monster_trait:stake_to_the_heart", "monster_trait:sunlight",
        "monster_trait:sunlight_weakness", "monster_trait:vampire_weakness", "monster_trait:vampiric_connection",
        "feature:class:cleric/divine_intervention#use", "feature:class:cleric/greater_divine_intervention",
        "item:amulet_of_the_planes", "item:bead_of_nourishment", "item:candle_of_invocation", "item:dimensional_shackles",
        "item:dust_of_dryness", "item:feather_token", "item:gem_of_seeing", "item:hat_of_many_spells", "item:iron_flask",
        "item:oil_of_etherealness", "item:philter_of_love", "item:plate_armor_of_etherealness", "item:potion_of_longevity",
        "item:potion_of_water_breathing", "item:ring_of_elemental_command#focus", "item:ring_of_regeneration",
        "item:ring_of_spell_storing", "item:ring_of_x_ray_vision", "item:rod_of_security", "item:rope_of_climbing",
        "item:wand_of_enemy_detection", "item:wand_of_secrets",
    ]),
    # --- Já resolvido -----------------------------------------------------------------------------
    ("structural", "Já resolvido por outro mecanismo: a Resistência Lendária oferecida ao mestre (nota 0069) e o Multiattack (nota 0066; a Hydra ataca conforme as cabeças e fica como texto).", [
        "monster_trait:legendary_resistance", "monster_action:multiattack",
    ]),
    # --- Saídas das frentes de características e de itens (notas 0112, 0116 e 0117) ---------------------------------
    ("structural", "Coberto pelo modelo atual: o grimório inteiro do Mago conta como preparado, então trocar uma preparada e conjurar ritual do livro já valem (nota 0112).", [
        "feature:class:wizard/memorize_spell", "feature:class:wizard/ritual_adept",
    ]),
    ("gm", "O tipo de criatura é escolhido pelo mestre; a salvaguarda de 6d10 fica com a mesa (nota 0117).", [
        "item:ammunition_of_slaying",
    ]),
    ("gm", "Narrativo: o escudo equipado já conta na CA; flutuar e deixar as mãos livres fica com a mesa (nota 0116).", [
        "item:animated_shield",
    ]),
    ("gm", "Refletir e resistir a magias de Encantamento ficam com a mesa (nota 0117).", [
        "item:staff_of_charming#enchantment",
    ]),
    ("gm", "A energia absorvida e os espaços criados com ela ficam com a mesa (nota 0117).", [
        "item:rod_of_absorption",
    ]),
    ("gm", "Narrativo: a espada voa e ataca com o seu bônus; os ataques dela ficam com a mesa (nota 0117).", [
        "item:dancing_sword",
    ]),
]

CHAINED_REASON = "Encadeia outra ação ou magia pelo campo `multiattack` (notas 0066 e 0069); o movimento que vier junto fica com a mesa."
