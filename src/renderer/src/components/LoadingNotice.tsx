import { useAssetProgress } from '../store/loading';

/**
 * Aviso de espera (nota 0271). Surge depois de 0,3 s, para não piscar no que é
 * rápido, e não recebe cliques. Com `asset`, mostra quanto do arquivo já chegou
 * do Host. A porcentagem fica fora do `status`, para o leitor de tela não a repetir.
 */
export function LoadingNotice({ label, asset, className }: { label: string; asset?: string | null; className?: string }) {
  const progress = useAssetProgress(asset);
  const percent = progress === undefined ? undefined : Math.floor(progress * 100);
  return (
    <div className={className ? `loading-notice ${className}` : 'loading-notice'}>
      <span className="loading-spinner" aria-hidden="true" />
      <span role="status">{label}</span>
      {percent !== undefined && <>
        <progress max={100} value={percent} aria-label={label} />
        <span className="loading-percent" aria-hidden="true">{percent}%</span>
      </>}
    </div>
  );
}
