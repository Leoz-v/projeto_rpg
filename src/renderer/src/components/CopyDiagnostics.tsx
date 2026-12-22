import { useState } from 'react';

/** Copia o registro local de erros (nota 0272). Nada é enviado: a pessoa cola onde quiser. */
export function CopyDiagnostics() {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const copy = async (): Promise<void> => {
    setResult(null);
    const outcome = await window.vtt.copyDiagnostics();
    setResult(outcome.ok ? 'copied' : 'failed');
  };
  return (
    <>
      <button type="button" className="secondary" onClick={() => void copy()}>Copiar diagnóstico</button>
      <p className="hint" role="status">
        {result === 'copied' && 'Diagnóstico copiado. Cole na conversa com quem vai ajudar e confira o texto antes de enviar.'}
        {result === 'failed' && 'Não foi possível copiar o diagnóstico.'}
      </p>
    </>
  );
}
