import { Check, ChevronDown, Minus, Search, Sparkles, Star } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
} from 'react';
import { MODELS, groupModels } from '../data/demo';
import { useClickOutside } from '../lib/hooks';
import { isStringArray, useStoredState } from '../lib/persist';
import type { Effort, ModelCapabilities, ModelOption } from '../types';

interface ModelPickerProps {
  modelId: string;
  effort: Effort;
  onModelChange: (id: string) => void;
  onEffortChange: (effort: Effort) => void;
  /** Live models from OpenCode; demo fixtures are used when omitted. */
  models?: ModelOption[];
  live?: boolean;
  loading?: boolean;
}

const DEFAULT_FAVORITES = ['deepseek-v4.1-flash'];
const PICKER_HEIGHT = 460;
const HOVER_DETAIL_DELAY_MS = 850;
const TITLEBAR_SAFE = 40;
const DETAIL_CARD_HEIGHT = 268;

const CAPABILITIES: { key: keyof ModelCapabilities; label: string }[] = [
  { key: 'image', label: 'Image' },
  { key: 'pdf', label: 'PDF' },
  { key: 'audio', label: 'Audio' },
  { key: 'video', label: 'Video' },
  { key: 'reasoning', label: 'Reasoning' },
  { key: 'tools', label: 'Tools' },
];

function effortSlug(effort: Effort): string {
  return effort.toLowerCase().replace(/\s+/g, '-');
}

function effortLabel(effort: Effort): string {
  return effort === 'Extra High' ? 'Extra high' : effort;
}

function ModelRow({
  model,
  selected,
  favorite,
  onHover,
  onSelect,
  onToggleFavorite,
}: {
  model: ModelOption;
  selected: boolean;
  favorite: boolean;
  onHover: (row: HTMLElement, immediate: boolean) => void;
  onSelect: () => void;
  onToggleFavorite: () => void;
}) {
  return (
    <div
      className={`model-option ${selected ? 'is-selected' : ''}`}
      onMouseEnter={(event: MouseEvent<HTMLDivElement>) =>
        onHover(event.currentTarget, false)
      }
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).classList.contains('model-option__pick')) {
          onHover(event.currentTarget, true);
        }
      }}
    >
      <button
        type="button"
        role="option"
        aria-selected={selected}
        className="model-option__pick"
        onClick={onSelect}
      >
        <Sparkles size={14} strokeWidth={1.8} className="model-option__icon" />
        <span className="model-option__name">{model.name}</span>
        <span className="model-option__variant">{model.variant}</span>
        <span className="model-option__provider">{model.provider}</span>
        {selected && <Check size={14} strokeWidth={2} className="model-option__check" />}
      </button>
      <button
        type="button"
        className={`model-option__star ${favorite ? 'is-favorite' : ''}`}
        onClick={(event) => {
          event.stopPropagation();
          onToggleFavorite();
        }}
        aria-label={
          favorite
            ? `Remove ${model.name} from favorites`
            : `Add ${model.name} to favorites`
        }
        aria-pressed={favorite}
        title={favorite ? 'Remove from favorites' : 'Add to favorites'}
      >
        <Star
          size={14}
          strokeWidth={1.8}
          fill={favorite ? 'currentColor' : 'none'}
        />
      </button>
    </div>
  );
}

export function ModelPicker({
  modelId,
  effort,
  onModelChange,
  onEffortChange,
  models,
  live = false,
  loading = false,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [detailTop, setDetailTop] = useState(8);
  const [detailLeft, setDetailLeft] = useState(false);
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const [maxHeight, setMaxHeight] = useState(PICKER_HEIGHT);
  const [favorites, setFavorites] = useStoredState<string[]>(
    'toucan.modelFavorites',
    DEFAULT_FAVORITES,
    isStringArray,
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const detailTimer = useRef<number | null>(null);

  const clearDetailTimer = useCallback(() => {
    if (detailTimer.current !== null) {
      window.clearTimeout(detailTimer.current);
      detailTimer.current = null;
    }
  }, []);

  const closePicker = useCallback(() => {
    clearDetailTimer();
    setOpen(false);
    setHoveredId(null);
  }, [clearDetailTimer]);

  const rootRef = useClickOutside<HTMLDivElement>(open, closePicker);
  const availableModels = models ?? MODELS;
  const model = availableModels.find((item) => item.id === modelId) ?? availableModels[0];
  const hoveredModel = availableModels.find((item) => item.id === hoveredId) ?? null;

  useEffect(() => {
    return () => clearDetailTimer();
  }, [clearDetailTimer]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePicker();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closePicker, open]);

  const groups = useMemo(
    () => groupModels(availableModels, favorites, query),
    [availableModels, favorites, query],
  );

  const modelEfforts = model
    ? model.efforts.length > 0
      ? model.efforts
      : [model.variant]
    : [];
  const effortIndex = Math.max(
    0,
    model && modelEfforts.indexOf(effort) >= 0
      ? modelEfforts.indexOf(effort)
      : model
        ? modelEfforts.indexOf(model.variant)
        : 0,
  );
  const effortRatio =
    modelEfforts.length > 1 ? effortIndex / (modelEfforts.length - 1) : 0;
  const effortStyle = {
    '--effort-color': `var(--effort-${effortSlug(effort)}, var(--text-secondary))`,
    '--effort-ratio': String(effortRatio),
  } as CSSProperties;

  const updateDetailTop = (row: HTMLElement) => {
    const picker = pickerRef.current;
    if (!picker) return;
    const pickerRect = picker.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    // Align with the row; only clamp when the card would leave the viewport bottom.
    const maxTop = Math.max(
      8,
      Math.round(window.innerHeight - 8 - DETAIL_CARD_HEIGHT - pickerRect.top),
    );
    setDetailTop(Math.min(maxTop, Math.max(8, Math.round(rowRect.top - pickerRect.top))));
    // Flip the 212 px card to the left of the picker when it would run past the window edge.
    setDetailLeft(pickerRect.right + 8 + 212 > window.innerWidth - 8);
  };

  const toggleFavorite = (id: string) => {
    setFavorites((previous) =>
      previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id],
    );
  };

  return (
    <div className="composer__menu-anchor" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`composer-text-btn composer-text-btn--model ${open ? 'is-open' : ''}`}
        disabled={!model}
        onClick={() => {
          if (!model) return;
          if (open) {
            closePicker();
            return;
          }
          const rect = buttonRef.current?.getBoundingClientRect();
          if (rect) {
            const spaceAbove = rect.top - 8 - 8 - TITLEBAR_SAFE;
            const spaceBelow = window.innerHeight - rect.bottom - 8 - 8;
            // Prefer opening upward (shrink to fit below the titlebar); only drop
            // downward when there is almost no room above.
            const down = spaceAbove < 200 && spaceBelow > spaceAbove;
            const available = down ? spaceBelow : spaceAbove;
            setDirection(down ? 'down' : 'up');
            setMaxHeight(
              Math.max(180, Math.min(PICKER_HEIGHT, Math.floor(available))),
            );
          }
          setOpen(true);
          setQuery('');
          setHoveredId(null);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={model ? `Model · ${model.provider}` : loading ? 'Loading models' : 'No models available'}
      >
        {model ? model.name : loading ? 'Loading models…' : 'No models'}
        {model && <span className="composer-text-btn__effort">{effort}</span>}
        <ChevronDown size={13} strokeWidth={1.9} />
      </button>

      {open && (
        <div
          ref={pickerRef}
          className={`model-picker ${direction === 'down' ? 'model-picker--down' : ''}`}
          role="dialog"
          aria-label="Model picker"
          style={{ height: `${Math.min(PICKER_HEIGHT, maxHeight)}px` }}
          onMouseLeave={() => {
            clearDetailTimer();
            setHoveredId(null);
          }}
        >
          <div className="model-picker__search">
            <Search size={14} strokeWidth={1.9} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search models"
              aria-label="Search models"
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
          </div>

          <div
            className="model-picker__list"
            role="listbox"
            aria-label="Models"
          >
            {groups.length === 0 ? (
              <p className="model-picker__empty">
                {loading
                  ? 'Loading models from OpenCode…'
                  : availableModels.length === 0
                    ? 'No chat models are enabled in OpenCode.'
                    : `No models match “${query.trim()}”.`}
              </p>
            ) : (
              groups.map((group, groupIndex) => (
                <section key={`${group.label}-${groupIndex}`} className="model-picker__group">
                  <div className="model-picker__group-label">{group.label}</div>
                  {group.models.map((item) => (
                    <div key={`${group.label}-${item.id}`}>
                      <ModelRow
                        model={item}
                        selected={item.id === model?.id}
                        favorite={favorites.includes(item.id)}
                        onHover={(row, immediate) => {
                          updateDetailTop(row);
                          clearDetailTimer();
                          if (immediate || hoveredId !== null) {
                            setHoveredId(item.id);
                            return;
                          }
                          detailTimer.current = window.setTimeout(() => {
                            setHoveredId(item.id);
                            detailTimer.current = null;
                          }, HOVER_DETAIL_DELAY_MS);
                        }}
                        onSelect={() => onModelChange(item.id)}
                        onToggleFavorite={() => toggleFavorite(item.id)}
                      />
                    </div>
                  ))}
                </section>
              ))
            )}
          </div>

          <div className="model-picker__effort" style={effortStyle}>
            <div className="model-picker__effort-head">
              <span>Effort</span>
              <span className="model-picker__effort-value">{effort}</span>
            </div>
            <div className="effort-slider">
              <div className="effort-slider__track" aria-hidden="true">
                <span className="effort-slider__fill" />
              </div>
              <span className="effort-slider__thumb" aria-hidden="true" />
              <input
                type="range"
                className="effort-slider__input"
                min={0}
                max={Math.max(0, modelEfforts.length - 1)}
                step={1}
                value={effortIndex}
                onChange={(event) =>
                  onEffortChange(modelEfforts[Number(event.target.value)])
                }
                aria-label="Reasoning effort"
              />
            </div>
            <div
              className="model-picker__effort-steps"
              style={{
                '--step-count': modelEfforts.length,
              } as CSSProperties}
            >
              {modelEfforts.map((level, index) => {
                const stepRatio =
                  modelEfforts.length > 1 ? index / (modelEfforts.length - 1) : 0.5;
                return (
                  <button
                    key={level}
                    type="button"
                    className={`effort-step ${index === 0 ? 'is-first' : ''} ${index === modelEfforts.length - 1 ? 'is-last' : ''} ${level === effort ? 'is-active' : ''}`}
                    style={
                      {
                        '--step-ratio': String(stepRatio),
                        '--step-color': `var(--effort-${effortSlug(level)}, var(--text-secondary))`,
                      } as CSSProperties
                    }
                    onClick={() => onEffortChange(level)}
                    aria-pressed={level === effort}
                  >
                    {effortLabel(level)}
                  </button>
                );
              })}
            </div>
          </div>

          {hoveredModel && (
            <aside
              className={`model-detail-card ${detailLeft ? 'model-detail-card--left' : ''}`}
              role="tooltip"
              style={{ top: detailTop }}
            >
              <div className="model-detail__name">{hoveredModel.name}</div>
              <dl className="model-detail__facts">
                <div>
                  <dt>Provider</dt>
                  <dd>{hoveredModel.provider}</dd>
                </div>
                <div>
                  <dt>Context</dt>
                  <dd>{hoveredModel.context}</dd>
                </div>
              </dl>
              <ul className="model-detail__caps">
                {CAPABILITIES.map(({ key, label }) => {
                  const supported = hoveredModel.capabilities[key];
                  return (
                    <li
                      key={key}
                      className={supported ? 'is-supported' : 'is-unsupported'}
                    >
                      <span>{label}</span>
                      {supported ? (
                        <Check size={13} strokeWidth={2.1} />
                      ) : (
                        <Minus size={13} strokeWidth={2} />
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="model-detail__note">
                {live ? 'OpenCode capabilities' : 'Demo capabilities'}
              </p>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
