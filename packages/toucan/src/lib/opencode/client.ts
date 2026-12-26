import { host } from '../bridge';
import type {
  ConnectionFrame,
  EventBatch,
  LiveCatalog,
  WireDiffEntry,
  WireDiscoveredProject,
  WireEvent,
  WireForm,
  WireInboxItem,
  WireMessage,
  WirePermission,
  WireProjectEnsure,
  WireSessionInfo,
  WireContextUsage,
  WireModelRef,
  LiveMcp,
  LiveStats,
  LiveUsageLimits,
} from './wire';

function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return host.call<T>(method, params);
}

function cleanOptional<const K extends string>(
  value: string | null | undefined,
  key: K,
): Partial<Record<K, string>> {
  return value ? ({ [key]: value } as Partial<Record<K, string>>) : {};
}

export const opencodeClient = {
  catalog(directory?: string | null): Promise<LiveCatalog> {
    return call<LiveCatalog>('opencode.catalog', {
      ...cleanOptional(directory, 'directory'),
    });
  },

  projectEnsure(directory: string): Promise<WireProjectEnsure> {
    return call<WireProjectEnsure>('opencode.project.ensure', { directory });
  },

  discoverProjects(): Promise<{ data: WireDiscoveredProject[]; activePath?: string }> {
    return call<{ data: WireDiscoveredProject[]; activePath?: string }>(
      'opencode.projects.discover',
    );
  },

  worktreeCreate(params: {
    projectID: string;
    branch?: string;
    name?: string;
    from?: string;
    directory?: string;
  }): Promise<{ directory?: string }> {
    return call('opencode.worktree.create', params);
  },

  sessionsList(params: {
    projectID?: string;
    directory?: string;
    archived?: boolean;
  }): Promise<{ data: WireSessionInfo[] }> {
    return call('opencode.sessions.list', params);
  },

  activeSessions(): Promise<{ data: Record<string, { type?: string }> }> {
    return call('opencode.sessions.active');
  },

  sessionGet(sessionID: string): Promise<{ data: WireSessionInfo | null }> {
    return call('opencode.session.get', { sessionID });
  },

  sessionCreate(params: {
    directory: string;
    title?: string;
    agent?: string;
    model?: WireModelRef;
    parentID?: string;
  }): Promise<{ data: WireSessionInfo }> {
    return call('opencode.session.create', params);
  },

  sessionUpdate(params: {
    sessionID: string;
    title?: string;
    archived?: boolean;
  }): Promise<unknown> {
    return call('opencode.session.update', params);
  },

  sessionDelete(sessionID: string): Promise<unknown> {
    return call('opencode.session.delete', { sessionID });
  },

  sessionAgent(sessionID: string, agent: string): Promise<unknown> {
    return call('opencode.session.agent', { sessionID, agent });
  },

  sessionModel(sessionID: string, model: WireModelRef): Promise<unknown> {
    return call('opencode.session.model', { sessionID, model });
  },

  sessionMove(sessionID: string, directory: string): Promise<unknown> {
    return call('opencode.session.move', { sessionID, directory });
  },

  sessionMessages(sessionID: string): Promise<{ data: WireMessage[] }> {
    return call('opencode.session.messages', { sessionID });
  },

  sessionPrompt(params: {
    sessionID: string;
    text: string;
    files?: Record<string, unknown>[];
    agents?: Record<string, unknown>[];
    skills?: Record<string, unknown>[];
    delivery?: 'steer' | 'queue';
    resume?: boolean;
    id?: string;
  }): Promise<{
    data?: { id?: string; sessionID?: string; delivery?: string; payload?: { text?: string } };
  }> {
    return call('opencode.session.prompt', params);
  },

  sessionCommand(params: {
    sessionID: string;
    name: string;
    text: string;
    files?: Record<string, unknown>[];
    delivery?: 'steer' | 'queue';
  }): Promise<unknown> {
    return call('opencode.session.command', params);
  },

  sessionShell(sessionID: string, command: string): Promise<unknown> {
    return call('opencode.session.shell', { sessionID, command });
  },

  sessionInterrupt(sessionID: string): Promise<{ interrupted?: boolean }> {
    return call('opencode.session.interrupt', { sessionID });
  },

  inboxList(sessionID: string): Promise<{ data: WireInboxItem[] }> {
    return call('opencode.session.inbox', { sessionID });
  },

  inboxCancel(sessionID: string, inboxID: string): Promise<unknown> {
    return call('opencode.session.inbox.cancel', { sessionID, inboxID });
  },

  inboxDelivery(
    sessionID: string,
    inboxID: string,
    delivery: 'steer' | 'queue',
  ): Promise<unknown> {
    return call('opencode.session.inbox.delivery', {
      sessionID,
      inboxID,
      delivery,
    });
  },

  formsList(sessionID: string): Promise<{ data: WireForm[] }> {
    return call('opencode.session.forms', { sessionID });
  },

  formReply(
    sessionID: string,
    formID: string,
    answer: Record<string, unknown>,
  ): Promise<unknown> {
    return call('opencode.session.form.reply', { sessionID, formID, answer });
  },

  permissionsList(sessionID: string): Promise<{ data: WirePermission[] }> {
    return call('opencode.session.permissions', { sessionID });
  },

  permissionReply(
    sessionID: string,
    requestID: string,
    decision: 'once' | 'always' | 'reject',
    message?: string,
  ): Promise<unknown> {
    return call('opencode.session.permission.reply', {
      sessionID,
      requestID,
      decision,
      ...(message ? { message } : {}),
    });
  },

  sessionDiff(sessionID: string): Promise<{ data: WireDiffEntry[] }> {
    return call('opencode.session.diff', { sessionID });
  },

  sessionContext(sessionID: string): Promise<{ data: WireContextUsage } | null> {
    return call('opencode.session.context', { sessionID });
  },

  usageLimits(directory?: string | null): Promise<LiveUsageLimits | null> {
    return call('opencode.usage.limits', {
      ...cleanOptional(directory, 'directory'),
    });
  },

  mcpSet(
    name: string,
    enabled: boolean,
    directory?: string | null,
  ): Promise<{ persisted?: boolean; [key: string]: unknown }> {
    return call('opencode.mcp.set', {
      name,
      enabled,
      ...cleanOptional(directory, 'directory'),
    });
  },

  mcpRefresh(directory?: string | null): Promise<{ mcp: LiveMcp[] }> {
    return call('opencode.mcp.refresh', {
      ...cleanOptional(directory, 'directory'),
    });
  },

  stats(params: {
    from?: number;
    to?: number;
    project?: string;
    timezone?: string;
    tools?: 'summary' | 'detail';
  }): Promise<{ data: LiveStats }> {
    return call('opencode.stats', params);
  },

  eventsStart(): Promise<{ ok: boolean }> {
    return call('opencode.events.start');
  },

  onEvents(callback: (batch: EventBatch) => void): () => void {
    return host.on('opencode:events', (payload) => {
      if (payload && typeof payload === 'object' && 'events' in payload) {
        callback(payload as EventBatch);
      }
    });
  },

  onConnection(callback: (frame: ConnectionFrame) => void): () => void {
    return host.on('opencode:connection', (payload) => {
      if (payload && typeof payload === 'object' && 'state' in payload) {
        callback(payload as ConnectionFrame);
      }
    });
  },
};

export type OpenCodeClient = typeof opencodeClient;
export type { WireEvent };
