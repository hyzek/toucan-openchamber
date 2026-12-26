import {
  Archive,
  CalendarClock,
  Construction,
  GitPullRequest,
  Plug,
  type LucideIcon,
} from 'lucide-react';
import { useRef } from 'react';
import { ScrollOverlay } from '../OverlayScroll';

export type ConstructionView = 'issues' | 'schedules' | 'archive' | 'integrations';

interface UnderConstructionPageProps {
  view: ConstructionView;
}

const PAGES: Record<
  ConstructionView,
  { title: string; description: string; note: string; icon: LucideIcon }
> = {
  issues: {
    title: 'Issues & PRs',
    description: 'Start a session from an issue or review a pull request.',
    note: 'GitHub issues and pull requests will be wired after the live session path.',
    icon: GitPullRequest,
  },
  schedules: {
    title: 'Scheduled tasks',
    description: 'Prompts that run on a schedule.',
    note: 'Scheduled runs arrive with OpenCode automations in a later milestone.',
    icon: CalendarClock,
  },
  archive: {
    title: 'Archive',
    description: 'Finished work that is out of the way but still searchable.',
    note: 'Archiving lands with live session management.',
    icon: Archive,
  },
  integrations: {
    title: 'Integrations',
    description: 'Connected tools and the integration catalog.',
    note: 'MCP servers are managed live in the Summary panel. Cloud integrations arrive with a later Toucan pass.',
    icon: Plug,
  },
};

export function UnderConstructionPage({ view }: UnderConstructionPageProps) {
  const page = PAGES[view];
  const Icon = page.icon;
  const pageRef = useRef<HTMLDivElement>(null);

  return (
    <>
      <div ref={pageRef} className="page page--narrow">
      <header className="page-head">
        <div>
          <h1>
            {page.title} <span className="demo-tag">Under construction</span>
          </h1>
          <p>{page.description}</p>
        </div>
      </header>

      <div className="construction" role="status">
        <span className="construction__icon" aria-hidden="true">
          <Icon size={20} strokeWidth={1.8} />
        </span>
        <span className="construction__kicker">
          <Construction size={14} strokeWidth={1.9} />
          Under construction
        </span>
        <h2>We are rebuilding this surface</h2>
        <p>{page.note}</p>
      </div>

      <p className="page-footnote">Planned for a later milestone</p>
      </div>
      <ScrollOverlay targetRef={pageRef} />
    </>
  );
}
