import { confirmThen } from '../store/confirm';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet, TidySettingsScope, type TidyItemDefinitionSaveRequest, type TidyItemDefinitionSaveResult } from '../tidy';
import type { TableView } from '../../../shared/ipc';
import { MAX_ITEM_DEFINITION_DRAFTS, MAX_PUBLISHED_ITEM_DEFINITIONS, PublishedItemDefinitionSchema, HomebrewRestoreConditionSchema, HomebrewSummonCreatureSchema, itemDrafts, publishedItems, type HomebrewRestoration, type Intent } from '../../../shared/protocol';
import { SidebarSection } from './SidebarSection';
import { ITEM_EDITOR } from './content/content-kinds';
import { ContentSheet, useContentRefs } from './content/ContentWorkspace';
import { publishedDefinitionSaveIntent, definitionSaveIntent, ammunitionOptions, magicBaseOptions, newHomebrewDefinition, toTidyDefinition, type HomebrewItemKind } from './tidy-definition';

async function submit(intent: Intent): Promise<TidyItemDefinitionSaveResult> {
  try {
    const result = await window.vtt.sendIntent(intent);
    if (!result.ok) return { ok: false, message: result.error.message };
    if (result.value.status === 'rejected') return { ok: false, message: result.value.message };
    if (result.value.status !== 'applied') return { ok: false, message: 'Aguardando confirmação do Host.' };
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Falha ao enviar alteração.' };
  }
}

export function HomebrewItemCatalog({ view }: { view: TableView }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HomebrewItemKind>('gear');
  const [baseItemId, setBaseItemId] = useState('');
  const [scrollLevel, setScrollLevel] = useState(1);
  const [recoveryMaxLevel, setRecoveryMaxLevel] = useState(3);
  const [weaponOilBonus, setWeaponOilBonus] = useState(1);
  const [restoreConditions, setRestoreConditions] = useState<HomebrewRestoration['conditions']>(['poisoned']);
  const [restoreExhaustion, setRestoreExhaustion] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rulesId, setRulesId] = useState<string | null>(null);
  const refs = useContentRefs(view.state.content, view.info.role === 'gm', (view.state.compendiumPackages ?? []).map(pkg => pkg.revision).join(','));
  const [editPublished, setEditPublished] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  if (view.info.role !== 'gm') return null;
  const drafts = itemDrafts(view.state);
  const published = Object.fromEntries(Object.entries(publishedItems(view.state)).filter(([id])=>!view.state.content?.[id]?.origin));
  const draft = selectedId ? drafts[selectedId] : undefined;
  const record = draft ?? (selectedId ? published[selectedId] : undefined);
  const rules = rulesId ? view.state.content?.[rulesId] : undefined;
  const blocked = busy || record !== undefined || rules !== undefined;
  const atDraftLimit = Object.keys(drafts).length >= MAX_ITEM_DEFINITION_DRAFTS;
  const atPublishLimit = Object.keys(published).length >= MAX_PUBLISHED_ITEM_DEFINITIONS;
  const baseOptions = kind === 'summon' ? HomebrewSummonCreatureSchema.options : kind === 'ranged-weapon' ? ammunitionOptions() : magicBaseOptions(kind);
  const selectedBase = baseOptions.includes(baseItemId) ? baseItemId : baseOptions[0];

  async function run(intent: Intent, done?: () => void) {
    if (pending.current || blocked) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const result = await submit(intent);
      if (!result.ok) setError(result.message);
      else done?.();
    } finally { pending.current = false; setBusy(false); }
  }

  async function save(request: TidyItemDefinitionSaveRequest): Promise<TidyItemDefinitionSaveResult> {
    if (!record || (!draft && !editPublished) || pending.current) return { ok: false, message: 'Definição indisponível.' };
    const translated = draft ? definitionSaveIntent(draft, request) : publishedDefinitionSaveIntent(record, request);
    if (!translated.ok) return translated;
    pending.current = true;
    try { return await submit(translated.intent); }
    finally { pending.current = false; }
  }

  return <>
    <SidebarSection id="homebrew-items" title="Itens homebrew" className="panel" defaultOpen>
      <p className="hint">Rascunhos privados do mestre. Itens publicados entram no compêndio da campanha. Nos publicados, revise o texto ou edite as regras: as cópias nos inventários se ajustam à versão nova. Para mudar o tipo do item, crie uma cópia.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        if (blocked || atDraftLimit || !name.trim()) return;
        try {
          const definition = newHomebrewDefinition('homebrew_' + crypto.randomUUID().replaceAll('-', ''), name, kind, selectedBase, scrollLevel, { kind: 'restore', conditions: restoreConditions, ...(restoreExhaustion ? { exhaustion: true } : {}) }, recoveryMaxLevel, weaponOilBonus);
          void run({ kind: 'item_definition.create', data: { definition } }, () => { setName(''); });
        } catch { setError('Definição inicial inválida.'); }
      }}>
        <fieldset className="stack" disabled={blocked || atDraftLimit}>
          <label>Nome do novo item<input value={name} maxLength={200} required onChange={event => { setName(event.target.value); }} /></label>
          <label>Tipo inicial<select value={kind} onChange={event => { const value = event.target.value; setKind(value === 'weapon' || value === 'healing' || value === 'protection' || value === 'casting' || value === 'damage' || value === 'save' || value === 'attack' || value === 'passive' || value === 'buff' || value === 'composite' || value === 'advancement' || value === 'armor-light' || value === 'armor-medium' || value === 'armor-heavy' || value === 'shield' || value === 'tool' || value === 'magic-weapon' || value === 'magic-armor' || value === 'scroll' || value === 'ranged-weapon' || value === 'restoration' || value === 'slot-recovery' || value === 'weapon-oil' || value === 'summon' ? value : 'gear'); }}>
            <option value="gear">Equipamento simples</option>
            <option value="weapon">Arma simples corpo a corpo</option>
            <option value="ranged-weapon">Arma à distância com munição</option>
            <option value="magic-weapon">Arma mágica (bônus fixo)</option>
            <option value="magic-armor">Armadura ou escudo mágico (bônus fixo)</option>
            <option value="armor-light">Armadura leve</option>
            <option value="armor-medium">Armadura média</option>
            <option value="armor-heavy">Armadura pesada</option>
            <option value="shield">Escudo</option>
            <option value="tool">Ferramenta mundana</option>
            <option value="healing">Poção mágica de cura</option>
            <option value="restoration">Poção de restauração</option>
            <option value="slot-recovery">Poção de recuperação de espaço de magia</option>
            <option value="weapon-oil">Óleo temporário de arma</option>
            <option value="summon">Consumível de invocação fixa</option>
            <option value="protection">Anel mágico de proteção</option>
            <option value="passive">Item maravilhoso com efeitos passivos</option>
            <option value="buff">Poção de efeito temporário</option>
            <option value="composite">Poção de cura e efeito temporário</option>
            <option value="advancement">Manual de treinamento permanente</option>
            <option value="casting">Varinha de conjuração com cargas</option>
            <option value="scroll">Pergaminho de magia (círculo fixo)</option>
            <option value="damage">Consumível de dano direto</option>
            <option value="save">Consumível com salvaguarda</option>
            <option value="attack">Consumível com ataque</option>
          </select></label>
          {baseOptions.length > 0 && <>
            <label>{kind === 'summon' ? 'Criatura do SRD' : kind === 'ranged-weapon' ? 'Munição do SRD' : 'Item base do SRD'}<select value={selectedBase ?? ''} onChange={event => { setBaseItemId(event.target.value); }}>
              {baseOptions.map(id => <option key={id} value={id}>{id.replaceAll('_', ' ')}</option>)}
            </select></label>
            <p className="hint">{kind === 'summon' ? 'Uma criatura por uso, no máximo uma ativa desta definição; duração acompanhada pelo mestre.' : kind === 'ranged-weapon' ? 'Munição fixa; edite dano, alcance e categoria à distância. A mesa controla o gasto da munição, como no SRD.' : 'A base fica fixa. Na ficha, edite Bônus Mágico (1–3); os demais valores vêm do item base.'}</p>
          </>}
          {kind === 'scroll' && <>
            <label>Círculo do pergaminho<select value={scrollLevel} onChange={event => { setScrollLevel(Number(event.target.value)); }}>
              {Array.from({ length: 10 }, (_, level) => <option key={level} value={level}>{level === 0 ? 'Truque' : `${level}º círculo`}</option>)}
            </select></label>
            <p className="hint">Círculo, raridade, CD e bônus fixos pela tabela SRD. Escolha a magia ao adicionar ao inventário.</p>
          </>}
          {kind === 'weapon-oil' && <>
            <label>Bônus de ataque e dano<select value={weaponOilBonus} onChange={event => { setWeaponOilBonus(Number(event.target.value)); }}>
              {[1, 2, 3].map(bonus => <option key={bonus} value={bonus}>+{bonus}</option>)}
            </select></label>
            <p className="hint">Arma própria corpo a corpo não mágica, cortante ou perfurante, em combate; expira no início do próximo turno. Bônus fixo.</p>
          </>}
          {kind === 'slot-recovery' && <>
            <label>Círculo máximo recuperado<select value={recoveryMaxLevel} onChange={event => { setRecoveryMaxLevel(Number(event.target.value)); }}>
              {[1, 2, 3].map(level => <option key={level} value={level}>{level}º círculo</option>)}
            </select></label>
            <p className="hint">Recupera um espaço gasto de quem usa, o maior até o círculo escolhido. Sem espaço elegível, não consome a poção.</p>
          </>}
          {kind === 'restoration' && <>
            <p className="hint">Remova condições de um alvo, sem efeitos adicionais. Escolha pelo menos uma opção; a configuração fica fixa.</p>
            {HomebrewRestoreConditionSchema.options.map(condition => <label key={condition}>
              <input type="checkbox" checked={restoreConditions.includes(condition)} onChange={event => {
                setRestoreConditions(previous => event.target.checked ? [...previous, condition] : previous.filter(value => value !== condition));
              }} /> {condition}
            </label>)}
            <label><input type="checkbox" checked={restoreExhaustion} onChange={event => { setRestoreExhaustion(event.target.checked); }} /> Remover toda Exaustão</label>
          </>}
          {kind === 'weapon' && <p className="hint">Modelo inicial: 1d6 contundente, maestria Sap, sem propriedades especiais.</p>}
          {(kind === 'armor-light' || kind === 'armor-medium' || kind === 'armor-heavy' || kind === 'shield') && <p className="hint">Modelo de armadura mundana: edite CA base (bônus para escudo), limite de DES na média, FOR mínima na pesada e desvantagem em Furtividade na armadura. Categoria fixa.</p>}
          {kind === 'tool' && <p className="hint">Modelo: ferramenta de artesão, DES. Edite categoria, atributo (str, dex, con, int, wis, cha) e descrição; o mestre resolve o uso.</p>}
          {kind === 'healing' && <p className="hint">Modelo: cura 2d4+2, um alvo, consome uma unidade.</p>}
          {kind === 'protection' && <p className="hint">Modelo: +1 CA, exige sintonização.</p>}
          {kind === 'casting' && <p className="hint">Modelo: magic_missile, 5 cargas, custo 1, recuperação 1d4+1 ao amanhecer, exige sintonização.</p>}
          {(kind === 'damage' || kind === 'save' || kind === 'attack') && <p className="hint">Modelo: 2d6 ácido, um alvo no mapa, uma unidade consumida. Dano sujeito à aprovação do mestre.</p>}
          {kind === 'passive' && <p className="hint">Modelo: resistência a fogo e +1 CA sem armadura, exige sintonização.</p>}
          {kind === 'buff' && <p className="hint">Modelo: +1 CA até o início do próximo turno, somente quem usa em combate.</p>}
          {kind === 'composite' && <p className="hint">Modelo: cura 2d4+2 e +1 CA até o próximo turno, uma unidade, somente quem usa em combate.</p>}
          {kind === 'advancement' && <p className="hint">Modelo: +1 FOR (máximo 20) e proficiência Arcana. Somente o mestre pode aplicar; consome uma unidade.</p>}
          <button type="submit" disabled={!name.trim() || (kind === 'restoration' && restoreConditions.length === 0 && !restoreExhaustion)}>Criar rascunho</button>
        </fieldset>
      </form>
      <h3>Rascunhos ({Object.keys(drafts).length}/{MAX_ITEM_DEFINITION_DRAFTS})</h3>
      {Object.values(drafts).map(entry => {
        const valid = PublishedItemDefinitionSchema.safeParse(entry.definition).success;
        return <div key={entry.id} className="stack">
          <strong>{entry.definition.name}</strong>
          <span className="hint">Revisão {entry.revision}{!valid ? ' · publicação indisponível para esta definição' : ''}</span>
          <div className="row">
            <button type="button" disabled={blocked} onClick={() => { setEditPublished(false); setSelectedId(entry.id); }}>Editar ficha</button>
            <button type="button" disabled={blocked || !valid || atPublishLimit} onClick={() => {
              confirmThen({ title: 'Publicar esta revisão?', detail: 'O item entra no compêndio da campanha e fica visível para os jogadores.', action: 'Publicar' }, () => void run({ kind: 'item_definition.publish', data: { draftId: entry.id, expectedRevision: entry.revision } }));
            }}>Publicar</button>
            <button type="button" className="danger" disabled={blocked} onClick={() => {
              confirmThen({ title: 'Excluir este rascunho?', action: 'Excluir', danger: true }, () => void run({ kind: 'item_definition.remove', data: { draftId: entry.id, expectedRevision: entry.revision } }));
            }}>Excluir</button>
          </div>
        </div>;
      })}
      <h3>Publicados ({Object.keys(published).length}/{MAX_PUBLISHED_ITEM_DEFINITIONS})</h3>
      {Object.values(published).map(entry => <div className="row" key={entry.id}>
        <span>{entry.definition.name} · revisão {entry.revision}</span>
        <button type="button" disabled={blocked} onClick={() => { setEditPublished(false); setSelectedId(entry.id); }}>Ver ficha</button>
        <button type="button" disabled={blocked} onClick={() => { setEditPublished(true); setSelectedId(entry.id); }}>Revisar texto</button>
        <button type="button" disabled={blocked} aria-label={`Editar regras: ${entry.definition.name}`} onClick={() => { setRulesId(entry.id); }}>Editar regras</button>
        <button type="button" disabled={blocked || atDraftLimit} onClick={() => {
          confirmThen({ title: 'Copiar para um rascunho?', detail: 'A cópia é privada e ganha novo identificador. O item original e as cópias nos inventários não mudam.', action: 'Copiar' }, () => void run({ kind: 'item_definition.fork', data: { publishedId: entry.id, expectedRevision: entry.revision } }));
        }}>Copiar para rascunho</button>
      </div>)}
    </SidebarSection>
    {record && createPortal(
      <TidySettingsScope scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}>
        <TidyItemSheet key={record.id} item={toTidyDefinition(record)} canEdit={draft !== undefined || editPublished}
          {...(draft || editPublished ? { definitionCommit: { revision: record.revision, save } } : {})}
          instancePanel={draft ? <p className="hint">Edite nome, descrição, detalhes nativos de arma, fórmula/tipo da atividade Cura ou valor (1–3) do efeito Bônus de CA, conforme o modelo. Na atividade Conjuração: magic_missile, hold_person ou fireball; custo e máximo de 1–10, recuperação 1d4/1d6/1d8 (+1 a +3 opcional). Nos consumíveis ofensivos, edite 1–3 partes de dano e os campos da rolagem (CD fixa 1–40, bônus fixo de ataque −5 a +20). Efeitos passivos: até 6 modificações no mesmo efeito, flat_bonus (ac, initiative, save.all; valor 1–3), resistance/immunity (chave damage.fire etc., valor true), immunity (condition.poisoned etc., valor true). Somente CA aceita condição JSON wearingArmor ou wieldingShield. Poção composta: edite também a fórmula e o tipo de cura. Poção temporária: mantenha o vínculo Efeitos passivos e alvo próprio; duração especial: Até o início do próximo turno ou Até o fim do próximo turno. Manual: na aba Progressão, mantenha nível 0, pontos 0, limite 2, máximo 20; edite os aumentos fixos (até 2 pontos no total) e até duas perícias (IDs nativos, modo padrão). Aplicação exclusiva do mestre. Armadura: CA base leve 11–14, média 12–16, pesada 14–18; escudo bônus 1–3. Limite de DES na média 0–3, FOR na pesada 1–20; Furtividade opcional. Categoria fixa. Ferramenta: categoria e atributo nativo (str, dex, con, int, wis, cha); sem bônus arbitrários. Arma, armadura ou escudo mágico: edite somente Bônus Mágico (1–3); a base SRD é fixa. Pergaminho: círculo fixo e magia escolhida no inventário; edite somente os dados descritivos. Arma à distância: munição fixa, gasto manual; edite dano, alcance e categoria à distância. Poção de restauração: condições fixadas na criação, exibidas para consulta; edite somente dados descritivos. Poção de recuperação: círculo máximo fixo de 1–3, somente quem usa. Óleo de arma: bônus fixo 1–3, arma própria em combate, até o início do próximo turno. Invocação: criatura fixa escolhida na criação; uma ativa por definição, 30 ft, duração manual. Mantenha as demais configurações. Salve e feche a ficha antes de publicar.</p> : <p className="hint">{editPublished ? 'Revise apenas nome e descrição. Alterações mecânicas exigem uma cópia como rascunho.' : 'Definição publicada; somente leitura.'}</p>}
          onClose={() => { if (!pending.current) { setSelectedId(null); setEditPublished(false); } }} />
      </TidySettingsScope>, document.body)}
    {rules?.kind === 'item' && rules.status === 'published' && createPortal(
      <TidySettingsScope scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}>
        <ContentSheet key={rules.id} view={view} record={rules} editor={ITEM_EDITOR} refs={refs} onClose={() => { setRulesId(null); }} />
      </TidySettingsScope>, document.body)}
  </>;
}
