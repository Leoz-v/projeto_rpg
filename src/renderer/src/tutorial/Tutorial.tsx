import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { ModalDialog, ModalTitle } from '../components/ModalDialog';
import { guidesDone, markGuideDone, markTutorialSeen, TUTORIAL_PLACES, type TutorialPlace, tutorialSeen } from './progress';
import { TutorialOverlay } from './TutorialOverlay';
import { setGuideSection } from '../store/guide-focus';
import { GUIDE_AREAS, guidesFor } from './guides';
import type { TutorialNeeds, TutorialTopic } from './topic';
import { topicsFor } from './topics';
import './tutorial.css';

interface Props {
  place: TutorialPlace;
  /** Mostra o que o passo pede; `null` devolve a tela a como estava antes do tutorial. */
  prepare: (needs: TutorialNeeds | null) => void;
}

/** O botão de ajuda, a lista de tópicos e o tutorial, que abre sozinho na primeira visita (nota 0312). */
export function Tutorial({ place, prepare: prepareScreen }: Props) {
  const guides = useMemo(() => guidesFor(place), [place]);
  const [advanced, setAdvanced] = useState(false);
  const [done, setDone] = useState(guidesDone);
  // Sair da mesa no meio de um passo não pode deixar uma seção presa aberta.
  useEffect(() => () => { setGuideSection(undefined); }, []);
  const prepare = (needs: TutorialNeeds | null) => {
    setGuideSection(needs?.section);
    prepareScreen(needs);
  };
  const topics = useMemo(() => topicsFor(place), [place]);
  const [menu, setMenu] = useState(false);
  const [run, setRun] = useState<{ topics: readonly TutorialTopic[]; index: number } | null>(() => tutorialSeen(place) ? null : { topics, index: 0 });
  const steps = run ? run.topics.flatMap((topic) => topic.steps.map((step) => ({ topic, step }))) : [];
  const current = run ? steps[run.index] : undefined;
  const following = run ? steps.findIndex((s, i) => i > run.index && s.topic !== current?.topic) : -1;
  const full = run?.topics === topics;

  const start = (chosen: readonly TutorialTopic[]) => {
    setMenu(false);
    setRun({ topics: chosen, index: 0 });
    prepare(chosen[0]?.steps[0]?.needs ?? {});
  };
  const stop = (places: readonly TutorialPlace[]) => {
    markTutorialSeen(places);
    setRun(null);
    prepare(null);
  };

  return (
    <>
      <button type="button" className="secondary help-button" aria-haspopup="dialog" aria-label="Ajuda e tutorial" title="Ajuda e tutorial"
        onClick={() => { setMenu(true); }}>
        <Icon name="help" />
      </button>
      {menu && (
        <ModalDialog className="help-dialog" onClose={() => { setMenu(false); }}>
          <header className="modal-header">
            <ModalTitle>Ajuda e tutorial</ModalTitle>
            <button type="button" className="secondary" onClick={() => { setMenu(false); }}>Fechar</button>
          </header>
          <div className="help-body">
            <div className="help-levels" role="group" aria-label="Nível da ajuda">
              <button type="button" className="secondary" aria-pressed={!advanced} onClick={() => { setAdvanced(false); }}>Tutorial básico</button>
              <button type="button" className="secondary" aria-pressed={advanced} onClick={() => { setAdvanced(true); }}>Guias avançados</button>
            </div>
            {!advanced && <>
              <button type="button" className="help-full" onClick={() => { start(topics); }}>
                <Icon name="play" /> Ver o tutorial completo
              </button>
              <h3>Ou escolha um tópico</h3>
              <TopicList topics={topics} onPick={(topic) => { start([topic]); }} />
            </>}
            {advanced && <>
              <p className="hint">Cada guia mostra uma ferramenta a fundo, em poucos passos. Leia quando precisar dela.</p>
              {GUIDE_AREAS.map((area) => {
                const here = guides.filter((guide) => guide.area === area);
                return here.length > 0 && <section key={area} aria-label={area}>
                  <h3>{area}</h3>
                  <TopicList topics={here} done={done} onPick={(topic) => { start([topic]); }} />
                </section>;
              })}
            </>}
            {place === 'lobby' && <p className="hint">Dentro de uma mesa, este botão traz os tópicos de fichas, mapa, combate e chat.</p>}
          </div>
        </ModalDialog>
      )}
      {run && current && (
        <TutorialOverlay topic={current.topic} step={current.step} index={run.index} total={steps.length} full={full}
          nextTopic={following < 0 ? undefined : following}
          onGo={(index) => {
            setRun({ ...run, index });
            prepare(steps[index]?.step.needs ?? {});
          }}
          onTopics={() => {
            stop([place]);
            setMenu(true);
          }}
          // Quem pula não quer ser interrompido de novo ao entrar numa mesa.
          onClose={(reason) => {
            const guide = guides.find((each) => each.id === run.topics[0]?.id);
            if (reason === 'done' && guide) {
              markGuideDone(guide.id);
              setDone([...done, guide.id]);
            }
            stop(reason === 'skip' && full ? TUTORIAL_PLACES : [place]);
          }} />
      )}
    </>
  );
}

function TopicList({ topics, done, onPick }: { topics: readonly TutorialTopic[]; done?: readonly string[]; onPick: (topic: TutorialTopic) => void }) {
  return <ul className="unlist help-topics">
    {topics.map((topic) => (
      <li key={topic.id}>
        <button type="button" className="secondary" onClick={() => { onPick(topic); }}>
          <Icon name={topic.icon} />
          <span><strong>{topic.title}</strong><small>{topic.summary}</small></span>
          {done?.includes(topic.id) && <span className="help-done"><Icon name="check" /><small>Lido</small></span>}
        </button>
      </li>
    ))}
  </ul>;
}
