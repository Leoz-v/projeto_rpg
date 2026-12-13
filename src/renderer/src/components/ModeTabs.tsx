import type { ReactNode } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

interface ModeTabsProps<T extends string> {
  label: string;
  className: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  children: ReactNode;
}

/** Trocar de modo pode descartar um rascunho. As setas só movem o foco. */
export function ModeTabs<T extends string>({ label, className, options, value, onChange, children }: ModeTabsProps<T>) {
  return (
    <Tabs className="mode-tabs" selectedKey={value} keyboardActivation="manual" onSelectionChange={key => {
      const next = options.find(option => option.value === key);
      if (next && next.value !== value) onChange(next.value);
    }}>
      <TabList className={className} aria-label={label}>
        {options.map(option => (
          <Tab key={option.value} id={option.value}>{option.label}</Tab>
        ))}
      </TabList>
      <TabPanel key={value} id={value} className="mode-panel">{children}</TabPanel>
    </Tabs>
  );
}
