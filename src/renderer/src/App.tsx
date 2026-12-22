import { ConfirmDialog } from './components/ConfirmDialog';
import { Lobby } from './components/Lobby';
import { TableScreen } from './components/TableScreen';
import { useTable } from './store/table';

export function App() {
  const table = useTable();
  // A chave desfaz a pergunta aberta quando a mesa abre ou fecha.
  return <><Screen table={table} /><ConfirmDialog key={table.status} /></>;
}

function Screen({ table }: { table: ReturnType<typeof useTable> }) {
  switch (table.status) {
    case 'loading':
      return <main className="startup" aria-busy role="status">Abrindo a mesa…</main>;
    case 'lobby':
      return <Lobby notice={table.notice} />;
    case 'table':
      return <TableScreen view={table.view} />;
  }
}
