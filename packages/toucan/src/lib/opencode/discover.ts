import type { Project, Worktree } from '../../types';
import type { WireDiscoveredProject } from './wire';

function normalizePath(value: string): string {
  return value.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function nameFromPath(value: string): string {
  const segments = value.trim().replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] || 'Project';
}

function glyphFromName(name: string): string {
  const cleaned = name.trim().replace(/^[^A-Za-z0-9]+/, '');
  return cleaned ? cleaned.charAt(0).toUpperCase() : 'P';
}

function branchOf(discovered: WireDiscoveredProject, fallback: string): string {
  return (
    discovered.vcs.branch?.current ||
    discovered.vcs.branch?.default ||
    fallback ||
    'main'
  );
}

function worktreesFor(
  projectId: string,
  mainPath: string,
  branch: string,
  discovered: WireDiscoveredProject,
): Worktree[] {
  const main = normalizePath(mainPath);
  const list: Worktree[] = [
    { id: `${projectId}-main`, branch, path: mainPath, strategy: 'main' },
  ];
  for (const entry of discovered.worktrees) {
    if (!entry.directory) continue;
    if (normalizePath(entry.directory) === main) continue;
    const fallback = nameFromPath(entry.directory);
    list.push({
      id: `${projectId}-${entry.directory}`,
      branch: entry.branch || fallback,
      path: entry.directory,
      strategy: entry.strategy ?? undefined,
    });
  }
  return list;
}

export interface MergeDiscoveredInput {
  projects: Project[];
  worktrees: Record<string, Worktree[]>;
  selectedProjectId: string;
  discovered: WireDiscoveredProject[];
  /** Canonical path of OpenChamber's active workspace, when one is configured. */
  activePath?: string;
}

export interface MergeDiscoveredResult {
  projects: Project[];
  worktrees: Record<string, Worktree[]>;
  selectedProjectId: string;
  changed: boolean;
}

/**
 * Merge workspaces already known to OpenChamber/OpenCode into Toucan's local
 * project list. Existing Toucan projects keep their names/ids; new workspaces
 * get stable ids derived from the OpenCode project id.
 */
export function mergeDiscoveredProjects(input: MergeDiscoveredInput): MergeDiscoveredResult {
  const projects = [...input.projects];
  const worktrees = { ...input.worktrees };
  let changed = false;
  let selectedProjectId = input.selectedProjectId;

  const indexByPath = new Map<string, number>();
  const rebuildIndex = () => {
    indexByPath.clear();
    projects.forEach((project, index) => {
      indexByPath.set(normalizePath(project.live?.canonical || project.path), index);
    });
  };
  rebuildIndex();

  const usedIds = new Set(projects.map((project) => project.id));

  for (const discovered of input.discovered) {
    const canonical = discovered.project.canonical || discovered.directory;
    if (!canonical || !discovered.project.id) continue;
    const key = normalizePath(canonical);
    const existingIndex = indexByPath.get(key);
    if (existingIndex !== undefined) {
      const existing = projects[existingIndex];
      const branch = branchOf(discovered, existing.branch);
      const nextWorktrees = worktreesFor(existing.id, canonical, branch, discovered);
      if (
        existing.path !== canonical ||
        existing.branch !== branch ||
        existing.live?.projectId !== discovered.project.id ||
        existing.live?.canonical !== canonical ||
        existing.live?.vcs !== discovered.vcs.provider
      ) {
        projects[existingIndex] = {
          ...existing,
          path: canonical,
          branch,
          live: {
            projectId: discovered.project.id,
            canonical,
            vcs: discovered.vcs.provider,
          },
        };
        changed = true;
      }
      const previous = worktrees[existing.id] ?? [];
      if (JSON.stringify(previous) !== JSON.stringify(nextWorktrees)) {
        worktrees[existing.id] = nextWorktrees;
        changed = true;
      }
      continue;
    }
    let id = `oc-${discovered.project.id.slice(0, 10)}`;
    let suffix = 2;
    while (usedIds.has(id)) id = `oc-${discovered.project.id.slice(0, 10)}-${suffix++}`;
    usedIds.add(id);
    const name = discovered.project.name?.trim() || nameFromPath(canonical);
    const branch = branchOf(discovered, 'main');
    const project: Project = {
      id,
      name,
      glyph: glyphFromName(name),
      branch,
      path: canonical,
      live: {
        projectId: discovered.project.id,
        canonical,
        vcs: discovered.vcs.provider,
      },
    };
    projects.push(project);
    indexByPath.set(key, projects.length - 1);
    worktrees[id] = worktreesFor(id, canonical, branch, discovered);
    changed = true;
  }

  if (projects.length > 0 && !projects.some((project) => project.id === selectedProjectId)) {
    const active = input.activePath
      ? projects.find(
          (project) =>
            normalizePath(project.live?.canonical || project.path) ===
            normalizePath(input.activePath ?? ''),
        )
      : undefined;
    const preferred =
      active ?? projects.find((project) => Boolean(project.live?.vcs)) ?? projects[0];
    selectedProjectId = preferred.id;
    changed = true;
  }

  return { projects, worktrees, selectedProjectId, changed };
}
