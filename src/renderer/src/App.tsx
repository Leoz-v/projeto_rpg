import { ConfirmDialog } from './components/ConfirmDialog';
import { Lobby } from './components/Lobby';
import { useTableScreen } from './startup/table-screen';
import { useTable } from './store/table';

export function App() {
  const table = useTable();
  // A chave desfaz a pergunta aberta quando a mesa abre ou fecha.
  return <><Screen table={table} /><ConfirmDialog key={table.status} /></>;
}

function Screen({ table }: { table: ReturnType<typeof useTable> }) {
  const renderTable = useTableScreen(table.status === 'table');
  switch (table.status) {
    case 'loading':
      // O aviso de abertura do `index.html` ainda está na tela (nota 0318).
      return null;
    case 'lobby':
      return <Lobby notice={table.notice} />;
    case 'table':
      return renderTable ? renderTable(table.view) : null;
  }
}
