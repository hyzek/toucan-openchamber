import { describe, expect, it } from 'vitest';
import type { Project, Worktree } from '../../types';
import { mergeDiscoveredProjects } from './discover';
import type { WireDiscoveredProject } from './wire';

function discovered(overrides: Partial<WireDiscoveredProject> = {}): WireDiscoveredProject {
  return {
    directory: 'C:\\work\\alpha',
    project: { id: 'alpha1234567890', canonical: 'C:\\work\\alpha', vcs: 'git' },
    vcs: { provider: 'git', branch: { current: 'dev', default: 'main' } },
    worktrees: [
      { directory: 'C:\\work\\alpha' },
      { directory: 'C:\\work\\alpha-wt', branch: 'feature/search', strategy: 'git' },
    ],
    ...overrides,
  };
}

describe('mergeDiscoveredProjects', () => {
  it('adds discovered workspaces with stable ids, branches and real worktrees', () => {
    const result = mergeDiscoveredProjects({
      projects: [],
      worktrees: {},
      selectedProjectId: '',
      discovered: [discovered()],
    });

    expect(result.changed).toBe(true);
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]).toMatchObject({
      id: 'oc-alpha12345',
      name: 'alpha',
      glyph: 'A',
      branch: 'dev',
      path: 'C:\\work\\alpha',
      live: { projectId: 'alpha1234567890', canonical: 'C:\\work\\alpha', vcs: 'git' },
    });
    expect(result.worktrees['oc-alpha12345']).toEqual([
      { id: 'oc-alpha12345-main', branch: 'dev', path: 'C:\\work\\alpha', strategy: 'main' },
      {
        id: 'oc-alpha12345-C:\\work\\alpha-wt',
        branch: 'feature/search',
        path: 'C:\\work\\alpha-wt',
        strategy: 'git',
      },
    ]);
    expect(result.selectedProjectId).toBe('oc-alpha12345');
  });

  it('merges by canonical path, keeps the existing Toucan identity and updates live metadata', () => {
    const existing: Project[] = [
      {
        id: 'my-alpha',
        name: 'Alpha Workspace',
        glyph: 'A',
        branch: 'main',
        path: 'C:/work/alpha/',
      },
    ];
    const existingWorktrees: Record<string, Worktree[]> = {
      'my-alpha': [{ id: 'old', branch: 'main', path: 'C:/work/alpha' }],
    };

    const result = mergeDiscoveredProjects({
      projects: existing,
      worktrees: existingWorktrees,
      selectedProjectId: 'my-alpha',
      discovered: [discovered({ directory: 'C:/work/alpha' })],
    });

    expect(result.projects).toHaveLength(1);
    expect(result.projects[0]).toMatchObject({
      id: 'my-alpha',
      name: 'Alpha Workspace',
      glyph: 'A',
      branch: 'dev',
      path: 'C:\\work\\alpha',
      live: { projectId: 'alpha1234567890', canonical: 'C:\\work\\alpha', vcs: 'git' },
    });
    expect(result.worktrees['my-alpha']).toHaveLength(2);
    expect(result.worktrees['my-alpha'][1]).toMatchObject({
      branch: 'feature/search',
      path: 'C:\\work\\alpha-wt',
      strategy: 'git',
    });
    expect(result.selectedProjectId).toBe('my-alpha');
  });

  it('prefers OpenChamber\'s active workspace only when no valid Toucan project is selected', () => {
    const beta = discovered({
      directory: 'C:\\work\\beta',
      project: { id: 'beta1234567890', canonical: 'C:\\work\\beta', vcs: 'git' },
      vcs: { provider: 'git', branch: { current: 'main' } },
      worktrees: [{ directory: 'C:\\work\\beta' }],
    });
    const result = mergeDiscoveredProjects({
      projects: [],
      worktrees: {},
      selectedProjectId: '',
      discovered: [discovered(), beta],
      activePath: 'C:\\work\\beta',
    });

    expect(result.projects.map((project) => project.name)).toEqual(['alpha', 'beta']);
    expect(result.selectedProjectId).toBe('oc-beta123456');

    const preserved = mergeDiscoveredProjects({
      projects: result.projects,
      worktrees: result.worktrees,
      selectedProjectId: 'oc-alpha12345',
      discovered: [discovered(), beta],
      activePath: 'C:\\work\\beta',
    });
    expect(preserved.changed).toBe(false);
    expect(preserved.selectedProjectId).toBe('oc-alpha12345');
  });

  it('avoids id collisions and is idempotent across reconnects', () => {
    const clash: Project[] = [
      {
        id: 'oc-alpha12345',
        name: 'Manual project',
        glyph: 'M',
        branch: 'main',
        path: 'C:\\other\\manual',
      },
    ];
    const first = mergeDiscoveredProjects({
      projects: clash,
      worktrees: {},
      selectedProjectId: 'oc-alpha12345',
      discovered: [discovered()],
    });
    expect(first.projects.map((project) => project.id)).toEqual([
      'oc-alpha12345',
      'oc-alpha12345-2',
    ]);

    const second = mergeDiscoveredProjects({
      projects: first.projects,
      worktrees: first.worktrees,
      selectedProjectId: first.selectedProjectId,
      discovered: [discovered()],
    });
    expect(second.changed).toBe(false);
    expect(second.projects).toHaveLength(2);
  });

  it('uses the configured label as the name for newly discovered workspaces', () => {
    const result = mergeDiscoveredProjects({
      projects: [],
      worktrees: {},
      selectedProjectId: '',
      discovered: [
        discovered({
          project: { id: 'alpha1234567890', canonical: 'C:\\work\\alpha', name: 'Alpha Studio' },
        }),
      ],
    });
    expect(result.projects[0]).toMatchObject({ name: 'Alpha Studio', glyph: 'A' });
  });
});
