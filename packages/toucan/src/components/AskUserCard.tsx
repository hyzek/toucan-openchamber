import { ArrowRight, Check, MessageCircleQuestion } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { QuestionAnswer, QuestionPart } from '../types';

interface AskUserCardProps {
  part: QuestionPart;
  onSubmit: (answer: QuestionAnswer) => void;
}

/** Inline "Ask user" tool card: pick an option (or type a custom answer), then continue. */
export function AskUserCard({ part, onSubmit }: AskUserCardProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [custom, setCustom] = useState('');
  const isDemo = !part.source || part.source === 'demo';
  const isPermission = part.source === 'permission';
  const tag = isDemo ? 'Ask user · demo' : isPermission ? 'Permission request' : 'OpenCode question';
  const badge = isPermission ? 'OpenCode permission' : isDemo ? 'Question from Toucan' : 'Question from OpenCode';
  const note = isDemo
    ? 'Demo question · nothing leaves this prototype'
    : isPermission
      ? 'Reply is sent to the local OpenCode service'
      : 'Answer is sent to the local OpenCode service';

  if (part.answer) {
    return (
      <div className="ask-card ask-card--answered">
        <div className="ask-card__head">
          <span className="ask-card__badge">
            <MessageCircleQuestion size={14} strokeWidth={1.9} />
            {isPermission ? 'Permission replied' : 'Question answered'}
          </span>
          <span className="ask-card__tag">{tag}</span>
        </div>
        <p className="ask-card__question">{part.title}</p>
        <div className="ask-answer">
          <Check size={14} strokeWidth={2.2} />
          <span>{part.answer.label}</span>
        </div>
      </div>
    );
  }

  const chosen = part.options.find((option) => option.id === selected);
  const customValue = custom.trim();
  const canSubmit = Boolean(chosen) || customValue.length > 0;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    if (chosen) {
      onSubmit({ optionId: chosen.id, label: chosen.label });
    } else {
      onSubmit({ label: customValue, custom: true });
    }
  };

  return (
    <form
      className="ask-card"
      onSubmit={handleSubmit}
      aria-label={part.title}
    >
      <div className="ask-card__head">
        <span className="ask-card__badge">
          <MessageCircleQuestion size={15} strokeWidth={1.9} />
          {badge}
        </span>
        <span className="ask-card__tag">{tag}</span>
      </div>
      <h3 className="ask-card__title">{part.title}</h3>
      {part.description && <p className="ask-card__desc">{part.description}</p>}

      <div
        className="ask-card__options"
        role="radiogroup"
        aria-label={part.title}
      >
        {part.options.map((option) => {
          const active = option.id === selected;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`ask-option ${active ? 'is-selected' : ''}`}
              onClick={() => {
                setSelected(option.id);
                setCustom('');
              }}
            >
              <span className="ask-option__radio" aria-hidden="true">
                {active && <Check size={10} strokeWidth={3} />}
              </span>
              <span className="ask-option__text">
                <span className="ask-option__label">{option.label}</span>
                {option.hint && (
                  <span className="ask-option__hint">{option.hint}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {part.allowCustom && (
        <label className="ask-card__custom">
          <span className="visually-hidden">Custom answer</span>
          <input
            value={custom}
            onChange={(event) => {
              setCustom(event.target.value);
              if (event.target.value.trim().length > 0) setSelected(null);
            }}
            placeholder={part.customPlaceholder ?? 'Or type a different answer…'}
            maxLength={160}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      )}

      <div className="ask-card__foot">
        <span className="ask-card__note">{note}</span>
        <button type="submit" className="ask-submit" disabled={!canSubmit}>
          <span>{part.submitLabel ?? 'Continue'}</span>
          <ArrowRight size={14} strokeWidth={2} />
        </button>
      </div>
    </form>
  );
}
