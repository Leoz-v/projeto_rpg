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
    ("monsters", "Regra do d20 do monstro: Vantagem ou Desvantagem conforme o estado dele ou do alvo.", [
        "monster_trait:pack_tactics", "monster_trait:blood_frenzy", "monster_trait:bloodied_frenzy",
        "monster_trait:bloodied_fury", "monster_trait:blurred_form", "monster_trait:reflective_carapace",
        "monster_trait:greater_magic_resistance#spell_attacks_miss",
    ]),
    ("monsters", "Reação ao dano sofrido: absorver, cair a 1 PV, penalidade ou dano em quem acertou.", [
        "monster_trait:acid_absorption", "monster_trait:fire_absorption", "monster_trait:lightning_absorption",
        "monster_trait:undead_fortitude", "monster_trait:aversion_to_fire", "monster_trait:freeze",
        "monster_trait:corrosive_form", "monster_trait:swarm",
    ]),
    ("monsters", "No início ou no fim do turno do monstro: recuperar PV, rolar o Berserk, dano em quem agarra.", [
        "monster_trait:regeneration", "monster_trait:berserk", "monster_trait:barbed_hide",
    ]),
    ("monsters", "Reação do monstro a um ataque ou rolagem: CA a mais, Shield, somar na rolagem.", [
        "monster_action:parry", "monster_action:riposte", "monster_action:protection", "monster_action:whirlwind_of_sand",
        "monster_action:protective_magic", "monster_action:burst_of_ingenuity", "monster_action:reflexive_antennae",
    ]),
    ("monsters", "Ação que conjura uma magia do compêndio pelo bloco (a conjuração de monstro, nota 0067).", [
        "monster_action:beguile", "monster_action:charm", "monster_action:divine_aid", "monster_action:dread_command",
        "monster_action:etherealness", "monster_action:frightening_gaze", "monster_action:frightful_presence",
        "monster_action:invisibility", "monster_action:illusory_appearance", "monster_action:magic_of_the_spider_queen",
        "monster_action:misty_step", "monster_action:phantasms", "monster_action:read_thoughts", "monster_action:sleep",
        "monster_action:slow", "monster_action:spiritual_weapon", "monster_action:unicorns_blessing",
        "monster_action:hellfire_spellcasting", "monster_action:ice_wall", "monster_action:fog_cloud",
    ]),
    ("monsters", "Ação com efeito direto: PV temporários, condição, cura ou uma ação encadeada depois de um gatilho.", [
        "monster_action:shimmering_shield", "monster_action:war_cry", "monster_action:psychic_drain",
        "monster_action:swallow", "monster_action:vanish", "monster_action:rampage",
    ]),
    # --- Áreas ------------------------------------------------------------------------------------
    ("areas", "Área de efeito (cone, emanação, cilindro): depende do gabarito no mapa e dos alvos propostos pelo Host.", [
        "monster_action:create_whirlwind", "monster_action:darkness_aura", "monster_action:deathly_teleport",
        "monster_action:ink_cloud", "monster_action:paralyzing_breath", "monster_action:petrifying_breath",
        "monster_action:petrifying_gaze", "monster_action:world_shaking_movement", "monster_action:roar",
        "monster_trait:death_burst", "monster_trait:death_throes", "monster_trait:mucus_cloud",
        "monster_trait:aura_of_authority", "monster_trait:aberrant_ground",
        "item:horn_of_blasting", "item:mace_of_terror", "item:necklace_of_fireballs", "item:pipes_of_haunting",
        "item:robe_of_scintillating_colors", "item:rod_of_rulership", "item:wind_fan", "item:javelin_of_lightning",
        "item:ring_of_shooting_stars#spheres", "item:eversmoking_bottle", "item:gem_of_brightness",
        "feature:subclass:evoker/sculpt_spells", "feature:subclass:circle_of_the_land/lands_aid",
        "feature:subclass:circle_of_the_land/natures_sanctuary", "feature:subclass:oath_of_devotion/holy_nimbus",
        "feature:class:paladin/aura_expansion",
    ]),
    ("areas", "Aura no início do turno de quem está perto: depende da distância no mapa e dos alvos propostos pelo Host.", [
        "monster_trait:fear_aura", "monster_trait:fire_aura", "monster_trait:heat_aura", "monster_trait:gibbering",
        "monster_trait:stench", "monster_trait:vile_appearance",
    ]),
    # --- Invocações e formas ----------------------------------------------------------------------
    ("summons", "Cria criaturas a partir de um bloco do compêndio (tokens novos controlados por alguém).", [
        "monster_action:animate_trees", "monster_action:create_specter", "monster_action:split",
        "monster_trait:loathsome_limbs",
        "item:bag_of_tricks", "item:bowl_of_commanding_water_elementals", "item:brazier_of_commanding_fire_elementals",
        "item:censer_of_controlling_air_elementals", "item:stone_of_controlling_earth_elementals", "item:elemental_gem",
        "item:figurine_of_wondrous_power", "item:horn_of_valhalla", "item:ring_of_djinni_summoning",
        "item:efreeti_bottle", "item:staff_of_the_python",
        "feature:class:druid/wild_companion",
    ]),
    ("summons", "Troca o bloco de estatísticas (Wild Shape, formas): a ficha passa a usar outro bloco.", [
        "feature:class:druid/wild_shape#use", "monster_action:shape_shift",
        "monster_trait:incubus_form", "monster_trait:succubus_form", "monster_trait:misty_escape",
    ]),
    # --- Características --------------------------------------------------------------------------
    ("features", "Metamagic e os Pontos de Feitiçaria: muda a magia ao conjurar e converte espaços em pontos.", [
        "feature:class:sorcerer/careful_spell", "feature:class:sorcerer/distant_spell", "feature:class:sorcerer/empowered_spell",
        "feature:class:sorcerer/extended_spell", "feature:class:sorcerer/heightened_spell", "feature:class:sorcerer/quickened_spell",
        "feature:class:sorcerer/seeking_spell", "feature:class:sorcerer/subtle_spell", "feature:class:sorcerer/transmuted_spell",
        "feature:class:sorcerer/twinned_spell", "feature:class:sorcerer/font_of_magic#use",
        "feature:class:sorcerer/sorcerous_restoration#use", "feature:class:sorcerer/sorcery_incarnate",
        "feature:class:sorcerer/arcane_apotheosis",
    ]),
    ("features", "Eldritch Invocations e o Pacto da Lâmina: dano a mais nos truques e ataques, cura e reações.", [
        "feature:class:warlock/agonizing_blast", "feature:class:warlock/repelling_blast", "feature:class:warlock/eldritch_spear",
        "feature:class:warlock/pact_of_the_blade", "feature:class:warlock/thirsting_blade", "feature:class:warlock/devouring_blade",
        "feature:class:warlock/lifedrinker#heal", "feature:class:warlock/gift_of_the_protectors",
        "feature:class:warlock/eldritch_master", "feature:class:warlock/magical_cunning#use",
    ]),
    ("features", "Dano e cura de magia a mais (Evoker, Potent Spellcasting, Life Domain).", [
        "feature:subclass:evoker/potent_cantrip", "feature:subclass:evoker/empowered_evocation", "feature:subclass:evoker/overchannel",
        "feature:class:cleric/improved_potent_spellcasting", "feature:class:druid/improved_potent_spellcasting",
        "feature:subclass:life_domain/disciple_of_life", "feature:subclass:life_domain/blessed_healer",
        "feature:subclass:life_domain/preserve_life", "feature:subclass:life_domain/supreme_healing",
    ]),
    ("features", "Ataques no turno: Extra Attack, Action Surge, Two-Weapon Fighting e o que muda um ataque.", [
        "feature:class:barbarian/extra_attack", "feature:class:fighter/extra_attack", "feature:class:fighter/two_extra_attacks",
        "feature:class:fighter/three_extra_attacks", "feature:class:monk/extra_attack", "feature:class:paladin/extra_attack",
        "feature:class:ranger/extra_attack", "feature:class:fighter/action_surge#use", "feature:feat:two_weapon_fighting/two_weapon_fighting",
        "feature:class:barbarian/reckless_attack#advantage", "feature:class:barbarian/brutal_strike#effects",
        "feature:class:barbarian/improved_brutal_strike", "feature:class:fighter/studied_attacks", "feature:class:fighter/tactical_master",
        "feature:class:fighter/tactical_mind", "feature:class:monk/empowered_strikes", "feature:class:monk/heightened_focus",
        "feature:class:monk/monks_focus#use", "feature:class:rogue/steady_aim", "feature:class:ranger/foe_slayer",
        "feature:class:ranger/precise_hunter", "feature:subclass:hunter/horde_breaker", "feature:subclass:hunter/multiattack_defense",
        "feature:subclass:hunter/superior_hunters_prey", "feature:feat:boon_of_combat_prowess/peerless_aim",
        "feature:feat:boon_of_irresistible_offense/overcome_defenses", "feature:feat:boon_of_irresistible_offense/overwhelming_strike",
        "feature:feat:grappler/attack_advantage", "feature:feat:grappler/punch_and_grab", "feature:species:goliath/hills_tumble",
        "feature:species:goliath/storms_thunder", "feature:species:goliath/giant_ancestry_trait#use",
        "feature:subclass:berserker/retaliation", "feature:subclass:berserker/mindless_rage#immunity",
        "feature:subclass:oath_of_devotion/smite_of_protection", "feature:class:monk/slow_fall",
    ]),
    ("features", "Recursos convertidos ou recuperados (espaços de magia, usos, Inspiração Heroica).", [
        "feature:class:bard/font_of_inspiration#use", "feature:class:paladin/channel_divinity#use",
        "feature:class:druid/wild_resurgence", "feature:class:druid/archdruid#nature_magician",
        "feature:class:wizard/arcane_recovery#use", "feature:subclass:circle_of_the_land/natural_recovery#use",
        "feature:class:wizard/memorize_spell", "feature:class:wizard/ritual_adept", "feature:feat:boon_of_spell_recall/free_casting",
        "feature:species:human/resourceful", "feature:class:ranger/tireless#exhaustion",
    ]),
    # --- Itens ------------------------------------------------------------------------------------
    ("items", "Conjura uma magia do compêndio (com cargas ou uma vez por amanhecer).", [
        "item:boots_of_levitation", "item:cape_of_the_mountebank", "item:chime_of_opening", "item:circlet_of_blasting",
        "item:crystal_ball", "item:crystal_ball_of_mind_reading", "item:crystal_ball_of_telepathy", "item:crystal_ball_of_true_seeing",
        "item:eyes_of_charming", "item:hat_of_disguise", "item:helm_of_comprehending_languages", "item:ring_of_jumping",
        "item:ring_of_telekinesis", "item:ring_of_water_walking", "item:rod_of_resurrection", "item:necklace_of_prayer_beads",
        "item:potion_of_animal_friendship", "item:potion_of_clairvoyance", "item:potion_of_gaseous_form", "item:potion_of_mind_reading",
        "item:cube_of_force",
    ]),
    ("items", "Efeito na ficha, no ataque ou numa reação (CA, crítico, Resistência, dano, condição, recurso).", [
        "item:adamantine_armor", "item:ammunition_plus", "item:ammunition_of_slaying", "item:arrow_catching_shield",
        "item:shield_of_missile_attraction", "item:gloves_of_missile_snaring", "item:ring_of_evasion", "item:staff_of_charming#enchantment",
        "item:cloak_of_invisibility", "item:ring_of_invisibility", "item:pearl_of_power", "item:periapt_of_health",
        "item:periapt_of_wound_closure", "item:potion_of_vitality#hit_dice", "item:ring_of_the_ram", "item:wand_of_paralysis",
        "item:rope_of_entanglement", "item:iron_bands", "item:dancing_sword", "item:animated_shield", "item:oil_of_sharpness",
        "item:sword_of_wounding#save", "item:staff_of_withering#save", "item:mace_of_disruption#destroy", "item:oathbow#sworn_enemy",
        "item:rod_of_absorption",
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
        "feature:feat:boon_of_the_night_spirit/merge_with_shadows", "feature:species:goliath/clouds_jaunt",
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
        "item:wand_of_enemy_detection", "item:wand_of_secrets", "item:wand_of_wonder",
    ]),
    # --- Já resolvido -----------------------------------------------------------------------------
    ("structural", "Já resolvido por outro mecanismo: a Resistência Lendária oferecida ao mestre (nota 0069) e o Multiattack (nota 0066; a Hydra ataca conforme as cabeças e fica como texto).", [
        "monster_trait:legendary_resistance", "monster_action:multiattack",
    ]),
]

CHAINED_REASON = "Encadeia outra ação ou magia pelo campo `multiattack` (notas 0066 e 0069); o movimento que vier junto fica com a mesa."
