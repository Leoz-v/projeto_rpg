import { type SyntheticEvent, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { answerConfirmation, currentConfirmation, subscribeConfirmation } from '../store/confirm';

/** O mapa e as janelas atrás não recebem as teclas nem os cliques da pergunta. */
const contain = (event: SyntheticEvent) => { event.stopPropagation(); };

/**
 * A pergunta aberta por `confirmAction`. É um `<dialog>` modal do navegador, e não
 * o `ModalDialog`, para ficar acima dos outros `<dialog>` do app (nota 0270).
 */
export function ConfirmDialog() {
  const request = useSyncExternalStore(subscribeConfirmation, currentConfirmation);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const accept = useRef<HTMLButtonElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!request || !element) return;
    element.showModal();
    (request.danger ? cancel : accept).current?.focus();
    // Fechar devolve o foco a quem abriu a pergunta.
    return () => { element.close(); };
  }, [request]);

  // Sair da mesa com a pergunta aberta cancela a ação.
  useEffect(() => () => { answerConfirmation(currentConfirmation(), false); }, []);

  const dismiss = () => { answerConfirmation(request, false); };
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      className="confirm-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={request?.detail ? `${id}-detail` : undefined}
      // O React Aria não esconde nem disputa o foco com o que está marcado assim.
      data-react-aria-top-layer="true"
      onPointerDown={contain}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== 'Escape') return;
        event.preventDefault();
        dismiss();
      }}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClose={(event) => { if (!event.currentTarget.open) dismiss(); }}
    >
      {request && <>
        <h2 id={`${id}-title`}>{request.title}</h2>
        {request.detail && <p id={`${id}-detail`}>{request.detail}</p>}
        <div className="confirm-actions">
          <button ref={cancel} type="button" className="secondary" onClick={dismiss}>Cancelar</button>
          <button ref={accept} type="button" className={request.danger ? 'danger-fill' : undefined}
            onClick={() => { answerConfirmation(request, true); }}>{request.action}</button>
        </div>
      </>}
    </dialog>
  );
}
