import { describe, expect, it } from 'vitest';
import {
  applySessionEvent,
  createEventContext,
  type EventContext,
} from './events';
import { emptyLiveSession } from './mapping';
import type { AssistantMessage, DemoSession, QuestionPart } from '../../types';
import type { WireEvent } from './wire';

function baseSession(): DemoSession {
  const session = emptyLiveSession('ses_1', {
    projectId: 'proj',
    branch: 'main',
    directory: 'C:\\proj',
  });
  session.isNew = false;
  session.status = 'ready';
  session.live = { directory: 'C:\\proj', transcriptLoaded: true };
  return session;
}

function event(type: string, data: Record<string, unknown>, created = 10_000): WireEvent {
  return { id: `evt_${type}`, type, created, data };
}

function apply(
  session: DemoSession,
  context: EventContext,
  events: WireEvent[],
): { session: DemoSession; effects: ReturnType<typeof applySessionEvent>['effects'] } {
  let current = session;
  const merged: ReturnType<typeof applySessionEvent>['effects'] = {};
  for (const item of events) {
    const result = applySessionEvent(current, item, context);
    current = result.session;
    Object.assign(merged, result.effects);
  }
  return { session: current, effects: merged };
}

describe('OpenCode live event reducer', () => {
  it('streams reasoning and text into one running turn and finalizes duration', () => {
    const context = createEventContext();
    context.now = () => 10_000;
    const events: WireEvent[] = [
      event('session.execution.started', { sessionID: 'ses_1' }, 10_000),
      event(
        'session.step.started',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_a',
          agent: 'build',
          model: { id: 'big-pickle', providerID: 'opencode' },
          started: 10_000,
        },
        10_000,
      ),
      event('session.reasoning.started', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0 }, 10_100),
      event('session.reasoning.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0, delta: 'Think ' }, 10_200),
      event('session.reasoning.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0, delta: 'first' }, 10_220),
      event('session.reasoning.ended', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0, text: 'Think first' }, 11_200),
      event('session.text.started', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0 }, 11_300),
      event('session.text.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0, delta: 'po' }, 11_400),
      event('session.text.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_a', ordinal: 0, delta: 'ng' }, 11_450),
    ];
    let { session } = apply(baseSession(), context, events);
    let assistant = session.messages[0] as AssistantMessage;
    expect(session.status).toBe('active');
    expect(assistant.running).toBe(true);
    expect(assistant.activity).toBe('Working');
    expect(assistant.wireIds).toEqual(['msg_a']);
    const reasoning = assistant.parts.find((part) => part.kind === 'reasoning');
    expect(reasoning).toMatchObject({
      kind: 'reasoning',
      label: 'Thought for 1s',
      body: ['Think first'],
      wireKey: 'msg_a:r:0',
    });
    const text = assistant.parts.find((part) => part.kind === 'text');
    expect(text).toMatchObject({ kind: 'text', text: 'pong', final: true, wireKey: 'msg_a:t:0' });
    expect(assistant.parts[assistant.parts.length - 1].kind).toBe('text');

    ({ session } = apply(
      session,
      context,
      [event('session.execution.succeeded', { sessionID: 'ses_1' }, 13_000)],
    ));
    assistant = session.messages[0] as AssistantMessage;
    expect(session.status).toBe('ready');
    expect(assistant.running).toBe(false);
    expect(assistant.duration).toBe('3s');
    expect(assistant.activity).toBeUndefined();
    expect(assistant.footer).toContain('3s');
  });

  it('merges a second step into the same UI turn and tracks tools', () => {
    const context = createEventContext();
    context.now = () => 20_000;
    const { session, effects } = apply(baseSession(), context, [
      event('session.execution.started', { sessionID: 'ses_1' }, 20_000),
      event(
        'session.step.started',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_1',
          model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
          started: 20_000,
        },
        20_000,
      ),
      event('session.tool.input.started', { sessionID: 'ses_1', assistantMessageID: 'msg_1', id: 'call_1', name: 'shell' }, 20_100),
      event(
        'session.tool.called',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_1',
          id: 'call_1',
          input: { command: 'git status' },
        },
        20_200,
      ),
      event(
        'session.tool.success',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_1',
          id: 'call_1',
          content: [{ type: 'text', text: 'clean' }],
          metadata: { exit: 0 },
        },
        20_500,
      ),
      event(
        'session.step.started',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_2',
          model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
          started: 20_600,
        },
        20_600,
      ),
      event('session.tool.input.started', { sessionID: 'ses_1', assistantMessageID: 'msg_2', id: 'call_2', name: 'edit' }, 20_700),
      event(
        'session.tool.called',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_2',
          id: 'call_2',
          input: { path: 'C:\\proj\\a.ts', oldString: 'a', newString: 'b' },
        },
        20_800,
      ),
      event(
        'session.tool.success',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_2',
          id: 'call_2',
          content: [{ type: 'text', text: 'Edited a.ts' }],
          metadata: {
            files: [{ file: 'a.ts', patch: '@@ -1,1 +1,1 @@\n-a\n+b' }],
          },
        },
        21_000,
      ),
    ]);
    expect(session.messages).toHaveLength(1);
    const assistant = session.messages[0] as AssistantMessage;
    expect(assistant.wireIds).toEqual(['msg_1', 'msg_2']);
    const tools = assistant.parts.filter((part) => part.kind === 'tools');
    expect(tools).toHaveLength(1);
    if (tools[0].kind === 'tools') {
      expect(tools[0].items[0]).toMatchObject({
        kind: 'run',
        target: 'git status',
        ok: true,
        status: 'completed',
        callId: 'call_1',
      });
      expect(tools[0].items[1]).toMatchObject({
        kind: 'edit',
        target: 'a.ts',
        additions: 1,
        deletions: 1,
        status: 'completed',
        callId: 'call_2',
      });
    }
    expect(effects.refreshDiff).toBe(true);
  });

  it('handles queue, steer delivery changes and cancellation through the native inbox', () => {
    const context = createEventContext();
    context.now = () => 30_000;
    let { session } = apply(baseSession(), context, [
      event('session.execution.started', { sessionID: 'ses_1' }, 30_000),
      event(
        'session.inbox.enqueued',
        {
          sessionID: 'ses_1',
          inboxID: 'msg_q1',
          item: { type: 'user', payload: { text: 'queued one' }, delivery: 'queue' },
        },
        30_100,
      ),
      event(
        'session.inbox.enqueued',
        {
          sessionID: 'ses_1',
          inboxID: 'msg_q2',
          item: { type: 'user', payload: { text: 'queued two' }, delivery: 'queue' },
        },
        30_200,
      ),
    ]);
    expect(session.queue).toEqual([
      { id: 'msg_q1', text: 'queued one' },
      { id: 'msg_q2', text: 'queued two' },
    ]);

    ({ session } = apply(
      session,
      context,
      [event('session.inbox.delivery.changed', { sessionID: 'ses_1', inboxID: 'msg_q1', delivery: 'steer' }, 30_300)],
    ));
    expect(session.queue?.map((entry) => entry.id)).toEqual(['msg_q2']);
    const pending = session.messages.find((message) => message.id === 'msg_q1');
    expect(pending).toMatchObject({ role: 'user', text: 'queued one', pending: true });

    ({ session } = apply(
      session,
      context,
      [event('session.inbox.delivered', { sessionID: 'ses_1', inboxID: 'msg_q1' }, 30_400)],
    ));
    const delivered = session.messages.find((message) => message.id === 'msg_q1');
    expect(delivered).toMatchObject({ role: 'user', text: 'queued one' });
    expect(delivered?.role === 'user' ? delivered.pending : true).toBeFalsy();

    ({ session } = apply(
      session,
      context,
      [event('session.inbox.cancelled', { sessionID: 'ses_1', inboxID: 'msg_q2' }, 30_500)],
    ));
    expect(session.queue).toEqual([]);
  });

  it('surfaces forms and permissions as questions and resolves them on reply events', () => {
    const context = createEventContext();
    const { session } = apply(baseSession(), context, [
      event('session.execution.started', { sessionID: 'ses_1' }, 40_000),
      event(
        'session.step.started',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_a',
          model: { id: 'big-pickle', providerID: 'opencode' },
          started: 40_000,
        },
        40_000,
      ),
      event(
        'form.created',
        {
          form: {
            id: 'frm_1',
            sessionID: 'ses_1',
            title: 'Pick one',
            fields: [
              {
                key: 'choice',
                type: 'string',
                title: 'Choose',
                options: [
                  { value: 'a', label: 'Option A' },
                  { value: 'b', label: 'Option B' },
                ],
                custom: true,
              },
            ],
          },
        },
        40_100,
      ),
      event(
        'permission.asked',
        {
          id: 'per_1',
          sessionID: 'ses_1',
          action: 'edit',
          resources: ['a.txt'],
          message: 'Allow editing a.txt?',
          source: { type: 'tool', messageID: 'msg_a', id: 'call_1' },
        },
        40_200,
      ),
    ]);
    const assistant = session.messages[0] as AssistantMessage;
    const questions = assistant.parts.filter(
      (part): part is QuestionPart => part.kind === 'question',
    );
    expect(questions.map((question) => question.source)).toEqual(['form', 'permission']);
    expect(questions[0].options.map((option) => option.id)).toEqual(['a', 'b']);

    const afterReply = apply(session, context, [
      event(
        'form.replied',
        { id: 'frm_1', sessionID: 'ses_1', answer: { choice: 'a' } },
        40_300,
      ),
      event('permission.replied', { sessionID: 'ses_1', requestID: 'per_1' }, 40_400),
    ]).session;
    const answered = ((afterReply.messages[0] as AssistantMessage).parts.filter(
      (part): part is QuestionPart => part.kind === 'question',
    ));
    expect(answered[0].answer).toMatchObject({ optionId: 'a', label: 'Option A' });
    expect(answered[1].answer).toBeTruthy();
  });

  it('reports execution failures without leaving the turn running', () => {
    const context = createEventContext();
    const base = baseSession();
    const started = apply(base, context, [
      event('session.execution.started', { sessionID: 'ses_1' }, 50_000),
      event(
        'session.step.started',
        {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_a',
          model: { id: 'big-pickle', providerID: 'opencode' },
          started: 50_000,
        },
        50_000,
      ),
    ]).session;
    const { session, effects } = apply(
      started,
      context,
      [event('session.execution.failed', { sessionID: 'ses_1', error: { message: 'Model failed' } }, 52_000)],
    );
    const assistant = session.messages[0] as AssistantMessage;
    expect(assistant.running).toBe(false);
    expect(assistant.footer).toContain('Failed');
    expect(session.status).toBe('ready');
    expect(effects.notify?.[0].text).toContain('Model failed');
  });
});
