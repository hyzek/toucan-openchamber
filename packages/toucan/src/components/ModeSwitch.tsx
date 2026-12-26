import { CodeXml, MessageSquare } from 'lucide-react';
import type { ComposerMode } from '../types';
import { Segmented } from './Segmented';

interface ModeSwitchProps {
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
}

/** Compact icon-only Chat/Code switch using the shared borderless segmented control. */
export function ModeSwitch({ mode, onModeChange }: ModeSwitchProps) {
  return (
    <Segmented
      className="mode-switch"
      label="Composer mode"
      value={mode}
      onChange={onModeChange}
      options={[
        {
          id: 'chat',
          icon: <MessageSquare size={15} strokeWidth={1.9} />,
          ariaLabel: 'Chat mode',
          title: 'Chat mode',
        },
        {
          id: 'code',
          icon: <CodeXml size={16} strokeWidth={1.9} />,
          ariaLabel: 'Code mode',
          title: 'Code mode',
        },
      ]}
    />
  );
}
