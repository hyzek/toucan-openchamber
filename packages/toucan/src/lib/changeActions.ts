export const CHANGE_ACTIONS = [
  {
    id: 'review',
    label: 'Review',
    prompt: 'Review these changes and flag anything that looks risky or incomplete.',
  },
  {
    id: 'explain',
    label: 'Explain',
    prompt: 'Explain what these changes do, file by file.',
  },
  {
    id: 'commit',
    label: 'Commit',
    prompt: 'Commit these changes with a clear conventional commit message.',
  },
  {
    id: 'pr',
    label: 'Open PR',
    prompt: 'Open a pull request for these changes and write the description.',
  },
] as const;
