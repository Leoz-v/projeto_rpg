import { useEffect, useId, useRef } from 'react';
import type { NpcEffectiveDefenses } from './NpcTraits';

export function NpcArmorClassDetails({ base, effective, onClose }: { base: number; effective?: NpcEffectiveDefenses; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className="tidy-skill-config" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <h2 id={heading}>Classe de Armadura</h2>
    <p className="font-default-small">{effective ? 'Prévia da CA efetiva autorizada pelo Host. Modificadores situacionais dependem do ataque.' : 'CA publicada no bloco; a CA efetiva do token não está disponível.'}</p>
    <table className="breakdown"><tbody>
      {effective?.acBreakdown?.length ? effective.acBreakdown.map((part, index) => <tr key={index}><td>{part.label}</td><td>{part.kind === 'bonus' && part.value >= 0 ? '+' : ''}{part.value}</td></tr>)
        : <tr><td>CA do bloco</td><td>{effective?.baseAc ?? base}</td></tr>}
    </tbody><tfoot><tr><td>{effective ? 'CA efetiva' : 'CA do bloco'}</td><td>{effective?.ac ?? base}</td></tr></tfoot></table>
    <button type="button" className="button button-secondary" onClick={onClose}>Fechar</button>
  </dialog>;
}
