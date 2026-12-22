import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { ModalDialog, ModalTitle } from '../components/ModalDialog';
import { markTutorialSeen, TUTORIAL_PLACES, type TutorialPlace, tutorialSeen } from './progress';
import { TutorialOverlay } from './TutorialOverlay';
import { topicsFor, type TutorialNeeds, type TutorialTopic } from './topics';
import './tutorial.css';

interface Props {
  place: TutorialPlace;
  /** Mostra o que o passo pede; `null` devolve a tela a como estava antes do tutorial. */
  prepare: (needs: TutorialNeeds | null) => void;
}

/** O botão de ajuda, a lista de tópicos e o tutorial, que abre sozinho na primeira visita (nota 0312). */
export function Tutorial({ place, prepare }: Props) {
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
            <button type="button" className="help-full" onClick={() => { start(topics); }}>
              <Icon name="play" /> Ver o tutorial completo
            </button>
            <h3>Ou escolha um tópico</h3>
            <ul className="unlist help-topics">
              {topics.map((topic) => (
                <li key={topic.id}>
                  <button type="button" className="secondary" onClick={() => { start([topic]); }}>
                    <Icon name={topic.icon} />
                    <span><strong>{topic.title}</strong><small>{topic.summary}</small></span>
                  </button>
                </li>
              ))}
            </ul>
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
          onClose={(reason) => { stop(reason === 'skip' && full ? TUTORIAL_PLACES : [place]); }} />
      )}
    </>
  );
}
