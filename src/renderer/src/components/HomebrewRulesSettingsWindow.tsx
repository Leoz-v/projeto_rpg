import { useId, useRef, useState } from 'react';
import {
  activeHomebrewRuleCount,
  type CriticalHitRule,
  DEFAULT_HOMEBREW_RULES,
  type FlankingRule,
  type HealingPotionRule,
  type HomebrewRules,
  resolveHomebrewRules,
  type SpellMaterialsRule,
  type ZeroHpExhaustionRule,
} from 'rules-engine/schemas';
import { sendIntent } from '../store/table';
import { SettingsWindow } from './SettingsWindow';

const homebrewSections = {
  crit: 'Acertos críticos',
  flanking: 'Flanqueamento',
  zeroHp: 'Queda a 0 PV',
  materials: 'Componentes materiais',
  potions: 'Poções de cura',
} as const;

const homebrewIcons = {
  crit: 'dice-d20',
  flanking: 'users',
  zeroHp: 'shield-halved',
  materials: 'hat-wizard',
  potions: 'sparkles',
} as const;

const homebrewGroups = [
  { name: 'Combate', items: ['crit', 'flanking', 'zeroHp'] },
  { name: 'Magia e itens', items: ['materials', 'potions'] },
] as const;

type HomebrewSection = keyof typeof homebrewSections;

const CRIT_PREVIEW: Record<CriticalHitRule, { formula: string; summary: string }> = {
  srd: {
    formula: '4d6 + 3',
    summary: 'Padrão do SRD 5.2.1: dobra a quantidade de dados rolados; o modificador fixo não dobra.',
  },
  max_plus_roll: {
    formula: '12 (máx.) + 2d6 + 3',
    summary: 'Crítico brutal (Perkins): garante um conjunto de dados no máximo somado a uma rolagem normal.',
  },
  double_rolled_dice: {
    formula: '(2d6) × 2 + 3',
    summary: 'Rola os dados normais uma única vez e dobra o valor dos dados; o modificador fixo soma depois.',
  },
  double_total: {
    formula: '(2d6 + 3) × 2',
    summary: 'Rola o dano normal e dobra o resultado completo, incluindo modificadores fixos.',
  },
  max_all: {
    formula: '24 (máx.) + 3',
    summary: 'Dano máximo dobrado: todos os dados do crítico entram no valor máximo sem rolar.',
  },
};

interface Props {
  open: boolean;
  onClose: () => void;
  rules: HomebrewRules | undefined;
  gm: boolean;
}

export function HomebrewRulesSettingsWindow({ open, onClose, rules, gm }: Props) {
  const [section, setSection] = useState<HomebrewSection>('crit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const pending = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const current = resolveHomebrewRules(rules);
  const activeCount = activeHomebrewRuleCount(current);
  const disabled = !gm || busy;

  async function save(patch: Partial<HomebrewRules>): Promise<void> {
    if (!gm || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const next: HomebrewRules = { ...current, ...patch };
      setError(await sendIntent({ kind: 'homebrew_rules.configure', data: next }));
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const close = () => {
    setConfirmReset(false);
    setError(null);
    onClose();
  };

  const headerActions = gm ? (
    <button
      type="button"
      className="secondary"
      disabled={busy || activeCount === 0}
      onClick={() => {
        contentRef.current?.scrollTo(0, 0);
        setConfirmReset(true);
      }}
    >
      Restaurar padrões SRD
    </button>
  ) : undefined;

  const notice = confirmReset ? (
    <div className="vtt-settings-notice" role="status">
      <p>Restaurar todas as regras homebrew da campanha para os padrões do SRD 5.2.1?</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setConfirmReset(false);
          void save(DEFAULT_HOMEBREW_RULES);
        }}
      >
        Confirmar restauração
      </button>{' '}
      <button type="button" className="secondary" onClick={() => { setConfirmReset(false); }}>
        Cancelar
      </button>
    </div>
  ) : undefined;

  const critPreview = CRIT_PREVIEW[current.criticalHit];

  return (
    <SettingsWindow
      title="Regras homebrew"
      icon="feather-pointed"
      navigationLabel="Configurações de regras homebrew"
      open={open}
      onClose={close}
      sections={homebrewSections}
      icons={homebrewIcons}
      groups={homebrewGroups}
      section={section}
      onSection={setSection}
      scope={gm ? 'Campanha · Mestre' : 'Campanha · Somente leitura'}
      headerActions={headerActions}
      notice={notice}
      contentRef={contentRef}
    >
      {open && (
        <div className="window-settings">
          <p className="hint">
            {gm
              ? 'Regras opcionais salvas na campanha e aplicadas automaticamente pelo Host nas rolagens, combates e conjurações.'
              : 'Regras opcionais ativas nesta campanha. Apenas o mestre pode alterá-las.'}
          </p>

          {section === 'crit' && (
            <>
              <fieldset className="window-settings-group" disabled={disabled}>
                <legend>Cálculo do dano crítico</legend>
                <label className="window-setting-row window-setting-select">
                  <span className="window-setting-copy">
                    <strong>Regra de dano em acerto crítico</strong>
                    <span className="hint" id={`${id}-crit-mode`}>
                      Define como o Host calcula o dano em críticos de ataques de arma, magia, item e monstro.
                    </span>
                  </span>
                  <select
                    aria-label="Regra de dano em acerto crítico"
                    aria-describedby={`${id}-crit-mode`}
                    value={current.criticalHit}
                    onChange={(event) => { void save({ criticalHit: event.currentTarget.value as CriticalHitRule }); }}
                  >
                    <option value="srd">Padrão SRD (dobrar dados)</option>
                    <option value="max_plus_roll">Crítico brutal (máximo + rolagem)</option>
                    <option value="double_rolled_dice">Dobrar soma dos dados rolados</option>
                    <option value="double_total">Dobrar dano total (com bônus)</option>
                    <option value="max_all">Dano máximo dobrado</option>
                  </select>
                </label>
                <label className="window-setting-row">
                  <span className="window-setting-copy">
                    <strong>Aplicar também a monstros e NPCs</strong>
                    <span className="hint" id={`${id}-crit-monsters`}>
                      Desative para manter o padrão SRD (dados dobrados) nos acertos críticos de monstros e NPCs.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    aria-label="Aplicar regra de crítico também a monstros e NPCs"
                    aria-describedby={`${id}-crit-monsters`}
                    checked={current.criticalHitAppliesToMonsters}
                    disabled={disabled || current.criticalHit === 'srd'}
                    onChange={(event) => { void save({ criticalHitAppliesToMonsters: event.currentTarget.checked }); }}
                  />
                </label>
              </fieldset>
              <fieldset className="window-settings-group">
                <legend>Exemplo (ataque de 2d6 + 3)</legend>
                <div className="window-setting-row">
                  <span className="window-setting-copy">
                    <strong>Resultado do crítico</strong>
                    <span className="hint">{critPreview.summary}</span>
                  </span>
                  <strong>{critPreview.formula}</strong>
                </div>
              </fieldset>
            </>
          )}

          {section === 'flanking' && (
            <fieldset className="window-settings-group" disabled={disabled}>
              <legend>Flanqueamento em combate corpo a corpo</legend>
              <label className="window-setting-row window-setting-select">
                <span className="window-setting-copy">
                  <strong>Bônus ao flanquear</strong>
                  <span className="hint" id={`${id}-flank-mode`}>
                    Aplicado automaticamente em ataques corpo a corpo (armas e magias) quando um aliado apto flanqueia o alvo no mapa.
                  </span>
                </span>
                <select
                  aria-label="Bônus ao flanquear"
                  aria-describedby={`${id}-flank-mode`}
                  value={current.flanking}
                  onChange={(event) => { void save({ flanking: event.currentTarget.value as FlankingRule }); }}
                >
                  <option value="off">Desativado (padrão SRD 2024)</option>
                  <option value="bonus_2">+2 na jogada de ataque</option>
                  <option value="bonus_1">+1 na jogada de ataque</option>
                  <option value="advantage">Vantagem (DMG 2014)</option>
                </select>
              </label>
              <label className="window-setting-row">
                <span className="window-setting-copy">
                  <strong>Exigir lados ou cantos opostos</strong>
                  <span className="hint" id={`${id}-flank-opposite`}>
                    Quando marcado, segue a geometria de lados/cantos opostos do grid. Desmarque para permitir flanqueamento com qualquer aliado adjacente ao alvo.
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label="Exigir lados ou cantos opostos para flanquear"
                  aria-describedby={`${id}-flank-opposite`}
                  checked={current.flankingRequiresOppositeSides}
                  disabled={disabled || current.flanking === 'off'}
                  onChange={(event) => { void save({ flankingRequiresOppositeSides: event.currentTarget.checked }); }}
                />
              </label>
              <label className="window-setting-row">
                <span className="window-setting-copy">
                  <strong>Monstros e NPCs também flanqueiam</strong>
                  <span className="hint" id={`${id}-flank-monsters`}>
                    Desative para conceder o bônus de flanqueamento apenas aos tokens do lado dos jogadores.
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label="Monstros e NPCs também flanqueiam"
                  aria-describedby={`${id}-flank-monsters`}
                  checked={current.flankingAppliesToMonsters}
                  disabled={disabled || current.flanking === 'off'}
                  onChange={(event) => { void save({ flankingAppliesToMonsters: event.currentTarget.checked }); }}
                />
              </label>
              <label className="window-setting-row">
                <span className="window-setting-copy">
                  <strong>Sem flanqueamento mútuo (evitar fila indiana)</strong>
                  <span className="hint" id={`${id}-flank-conga`}>
                    Uma criatura que já está sendo flanqueada por inimigos não recebe bônus de flanqueamento nos próprios ataques.
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label="Impedir flanqueamento enquanto estiver flanqueado"
                  aria-describedby={`${id}-flank-conga`}
                  checked={current.flankingBlockedWhenFlanked}
                  disabled={disabled || current.flanking === 'off'}
                  onChange={(event) => { void save({ flankingBlockedWhenFlanked: event.currentTarget.checked }); }}
                />
              </label>
            </fieldset>
          )}

          {section === 'zeroHp' && (
            <fieldset className="window-settings-group" disabled={disabled}>
              <legend>Exaustão ao cair a 0 PV (anti-ioiô)</legend>
              <label className="window-setting-row window-setting-select">
                <span className="window-setting-copy">
                  <strong>Ganhar +1 nível de Exaustão ao cair a 0 PV</strong>
                  <span className="hint" id={`${id}-zero-mode`}>
                    Aplica +1 Exaustão quando o personagem cai de PV positivos para 0 (respeitando imunidade a Exaustão, Death Ward e características como Relentless Endurance). Chegar a Exaustão 6 mata conforme o SRD.
                  </span>
                </span>
                <select
                  aria-label="Exaustão ao cair a 0 PV"
                  aria-describedby={`${id}-zero-mode`}
                  value={current.zeroHpExhaustion}
                  onChange={(event) => { void save({ zeroHpExhaustion: event.currentTarget.value as ZeroHpExhaustionRule }); }}
                >
                  <option value="off">Desativado (padrão SRD)</option>
                  <option value="always">Sempre ao cair a 0 PV</option>
                  <option value="combat_only">Apenas durante combate ativo</option>
                </select>
              </label>
              <label className="window-setting-row">
                <span className="window-setting-copy">
                  <strong>Aplicar também a PdMs com Salvaguardas contra a Morte</strong>
                  <span className="hint" id={`${id}-zero-npcs`}>
                    Quando ativo, tokens de PdMs importantes com Salvaguardas contra a Morte também ganham +1 Exaustão ao cair a 0 PV.
                  </span>
                </span>
                <input
                  type="checkbox"
                  aria-label="Aplicar Exaustão a 0 PV também a PdMs com Salvaguardas contra a Morte"
                  aria-describedby={`${id}-zero-npcs`}
                  checked={current.zeroHpExhaustionAppliesToNpcs}
                  disabled={disabled || current.zeroHpExhaustion === 'off'}
                  onChange={(event) => { void save({ zeroHpExhaustionAppliesToNpcs: event.currentTarget.checked }); }}
                />
              </label>
            </fieldset>
          )}

          {section === 'materials' && (
            <fieldset className="window-settings-group" disabled={disabled}>
              <legend>Componentes materiais de magias</legend>
              <label className="window-setting-row window-setting-select">
                <span className="window-setting-copy">
                  <strong>Exigência de componentes materiais</strong>
                  <span className="hint" id={`${id}-materials-mode`}>
                    Controla quais componentes materiais declarados nas magias precisam estar no inventário e são consumidos ao conjurar.
                  </span>
                </span>
                <select
                  aria-label="Exigência de componentes materiais"
                  aria-describedby={`${id}-materials-mode`}
                  value={current.spellMaterials}
                  onChange={(event) => { void save({ spellMaterials: event.currentTarget.value as SpellMaterialsRule }); }}
                >
                  <option value="srd">Padrão SRD (todos os declarados)</option>
                  <option value="priced_only">Apenas materiais com preço em PO (ex.: diamante)</option>
                  <option value="priced_consumed_only">Apenas com preço em PO e consumidos</option>
                  <option value="none">Não exigir componentes materiais</option>
                </select>
              </label>
            </fieldset>
          )}

          {section === 'potions' && (
            <>
              <fieldset className="window-settings-group" disabled={disabled}>
                <legend>Poções de cura</legend>
                <label className="window-setting-row window-setting-select">
                  <span className="window-setting-copy">
                    <strong>Regra de uso de poções de cura</strong>
                    <span className="hint" id={`${id}-potion-mode`}>
                      Vale para todas as variantes de Potion of Healing e poções de cura homebrew.
                    </span>
                  </span>
                  <select
                    aria-label="Regra de uso de poções de cura"
                    aria-describedby={`${id}-potion-mode`}
                    value={current.healingPotions}
                    onChange={(event) => { void save({ healingPotions: event.currentTarget.value as HealingPotionRule }); }}
                  >
                    <option value="srd">Padrão SRD (sempre rolar dados)</option>
                    <option value="bonus_roll_action_max">Ação bônus rola · Ação completa cura o máximo</option>
                    <option value="always_max">Sempre curar o valor máximo</option>
                  </select>
                </label>
              </fieldset>
              <fieldset className="window-settings-group">
                <legend>Referência rápida (Potion of Healing)</legend>
                <div className="window-setting-row">
                  <span className="window-setting-copy">
                    <strong>Comum · Maior · Superior · Suprema</strong>
                    <span className="hint">Rolagem normal: 2d4+2 · 4d4+4 · 8d4+8 · 10d4+20</span>
                  </span>
                  <strong>Máx.: 10 · 20 · 40 · 60 PV</strong>
                </div>
              </fieldset>
            </>
          )}

          {error && <p role="alert" className="error">{error}</p>}
        </div>
      )}
    </SettingsWindow>
  );
}
