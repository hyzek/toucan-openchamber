import { describe, expect, it } from 'vitest';
import { filterCommands, type PaletteCommand } from './commands';

const run = () => undefined;

const commands: PaletteCommand[] = [
  {
    id: 'session-studio',
    group: 'Sessions',
    label: 'Redesign the studio shell',
    detail: 'Build · 2m · feat/studio-redesign',
    icon: 'session',
    keywords: ['open', 'switch'],
    run,
  },
  {
    id: 'session-discovery',
    group: 'Sessions',
    label: 'Refactor server discovery',
    detail: 'Build · 42m · feat/host-discovery',
    icon: 'session',
    run,
  },
  {
    id: 'action-mode',
    group: 'Actions',
    label: 'Switch to Chat mode',
    detail: 'Compact composer for quick questions',
    icon: 'mode',
    keywords: ['composer', 'zen'],
    run,
  },
  {
    id: 'action-theme',
    group: 'Actions',
    label: 'Switch to Light theme',
    detail: 'Appearance · saved on this device',
    icon: 'theme',
    keywords: ['dark', 'light', 'appearance'],
    run,
  },
  {
    id: 'action-settings',
    group: 'Actions',
    label: 'Open settings',
    detail: 'Appearance, motion, shortcuts and build info',
    icon: 'settings',
    keywords: ['preferences'],
    run,
  },
  {
    id: 'page-stats',
    group: 'Pages',
    label: 'Open Statistics',
    detail: 'Usage, activity, models and token composition',
    icon: 'stats',
    keywords: ['demo', 'tokens'],
    run,
  },
];

describe('filterCommands', () => {
  it('returns every command in group order for an empty query', () => {
    expect(filterCommands(commands, '   ').map((command) => command.id)).toEqual([
      'session-studio',
      'session-discovery',
      'action-mode',
      'action-theme',
      'action-settings',
      'page-stats',
    ]);
  });

  it('matches across label, detail and keywords case-insensitively', () => {
    expect(filterCommands(commands, 'HOST').map((command) => command.id)).toEqual([
      'session-discovery',
    ]);
    expect(filterCommands(commands, 'zen').map((command) => command.id)).toEqual([
      'action-mode',
    ]);
    expect(filterCommands(commands, 'activity').map((command) => command.id)).toEqual([
      'page-stats',
    ]);
    expect(filterCommands(commands, 'redesign shell').map((command) => command.id)).toEqual([
      'session-studio',
    ]);
  });

  it('keeps group order even when a keyword match appears in an earlier group', () => {
    expect(filterCommands(commands, 'switch').map((command) => command.id)).toEqual([
      'session-studio',
      'action-mode',
      'action-theme',
    ]);
  });

  it('ranks label-prefix matches ahead of other matches within a group', () => {
    const sameGroup: PaletteCommand[] = [
      {
        id: 'detail-only',
        group: 'Actions',
        label: 'Appearance',
        detail: 'Open theme controls',
        icon: 'theme',
        run,
      },
      {
        id: 'prefix',
        group: 'Actions',
        label: 'Open settings',
        detail: 'Preferences',
        icon: 'settings',
        run,
      },
    ];
    expect(filterCommands(sameGroup, 'open').map((command) => command.id)).toEqual([
      'prefix',
      'detail-only',
    ]);
  });

  it('requires every token to match', () => {
    expect(filterCommands(commands, 'studio zzz')).toHaveLength(0);
    expect(filterCommands(commands, 'studio shell').map((command) => command.id)).toEqual([
      'session-studio',
    ]);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterCommands(commands, 'zzzzz')).toEqual([]);
  });

  it('filters by tab and keeps Projects last in the All tab', () => {
    const withProject: PaletteCommand[] = [
      ...commands,
      {
        id: 'project-app',
        group: 'Projects',
        label: 'toucan-desktop',
        detail: 'main · 1 finished',
        icon: 'project',
        keywords: ['start chat', 'workspace'],
        run,
      },
    ];

    expect(filterCommands(withProject, '', 'All').map((command) => command.id)).toEqual([
      'session-studio',
      'session-discovery',
      'action-mode',
      'action-theme',
      'action-settings',
      'page-stats',
      'project-app',
    ]);
    expect(filterCommands(withProject, '', 'Projects').map((command) => command.id)).toEqual([
      'project-app',
    ]);
    expect(
      filterCommands(withProject, 'workspace', 'Projects').map((command) => command.id),
    ).toEqual(['project-app']);
    expect(filterCommands(withProject, 'switch', 'Actions').map((command) => command.id)).toEqual([
      'action-mode',
      'action-theme',
    ]);
    expect(filterCommands(withProject, 'theme', 'Sessions')).toEqual([]);
    expect(filterCommands(withProject, 'redesign', 'Pages')).toEqual([]);
  });
});
