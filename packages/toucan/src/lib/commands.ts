export type PaletteIcon =
  | 'session'
  | 'project'
  | 'plus'
  | 'mode'
  | 'sidebar'
  | 'summary'
  | 'changes'
  | 'stats'
  | 'calendar'
  | 'archive'
  | 'issues'
  | 'integrations'
  | 'refresh'
  | 'settings'
  | 'theme';

export type PaletteGroup = 'Sessions' | 'Actions' | 'Pages' | 'Projects';

export type PaletteTab = 'All' | PaletteGroup;

export const PALETTE_GROUP_ORDER: PaletteGroup[] = [
  'Sessions',
  'Actions',
  'Pages',
  'Projects',
];

export const PALETTE_TABS: PaletteTab[] = [
  'All',
  'Sessions',
  'Actions',
  'Pages',
  'Projects',
];

export interface PaletteCommand {
  id: string;
  group: PaletteGroup;
  label: string;
  detail?: string;
  hint?: string;
  icon: PaletteIcon;
  keywords?: string[];
  run: () => void;
}

/**
 * Rank commands for the palette. Group order is preserved; within a group,
 * label-prefix matches sort ahead of other matches. An empty query lists all.
 * Passing a tab restricts results to that group; `All` searches every group.
 */
export function filterCommands(
  commands: PaletteCommand[],
  query: string,
  tab: PaletteTab = 'All',
): PaletteCommand[] {
  const needle = query.trim().toLowerCase();
  const matched = commands
    .map((command, index) => {
      if (tab !== 'All' && command.group !== tab) return null;
      if (!needle) return { command, index, rank: 1 };
      const label = command.label.toLowerCase();
      const detail = (command.detail ?? '').toLowerCase();
      const haystack = [
        label,
        detail,
        command.group.toLowerCase(),
        ...(command.keywords ?? []),
      ]
        .join(' ')
        .toLowerCase();
      const tokens = needle.split(/\s+/).filter(Boolean);
      if (!tokens.every((token) => haystack.includes(token))) return null;
      const rank = label.startsWith(needle) ? 0 : label.includes(needle) ? 1 : 2;
      return { command, index, rank };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => {
      const groupDelta =
        PALETTE_GROUP_ORDER.indexOf(a.command.group) -
        PALETTE_GROUP_ORDER.indexOf(b.command.group);
      if (groupDelta !== 0) return groupDelta;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.index - b.index;
    });

  return matched.map((entry) => entry.command);
}
