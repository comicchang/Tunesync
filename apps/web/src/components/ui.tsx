import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type ComponentType,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/* ==========================================================================
   Page Header
   ========================================================================== */

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
          {title}
        </h1>
        {description && (
          <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400 max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
    </div>
  );
}

/* ==========================================================================
   Page Navigation Tabs (dedicated row below PageHeader)
   ========================================================================== */

export interface PageTabOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  badge?: ReactNode;
}

export interface PageTabsProps<T extends string> {
  options: Array<PageTabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  right?: ReactNode;
  className?: string;
}

export function PageTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  right,
  className,
}: PageTabsProps<T>) {
  return (
    <div className={cn('flex items-center justify-between gap-3 flex-wrap', className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100/90 dark:bg-zinc-900 border border-stone-200/70 dark:border-zinc-800 max-w-full"
      >
        {options.map((opt) => {
          const Icon = opt.icon;
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.value)}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-all cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30 dark:focus-visible:ring-[#e26d3f]/35',
                active
                  ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 font-semibold shadow-2xs ring-1 ring-stone-200/80 dark:ring-zinc-700'
                  : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
              )}
            >
              {Icon && (
                <Icon
                  className={cn(
                    'size-3.5 shrink-0',
                    active
                      ? 'text-stone-900 dark:text-zinc-100'
                      : 'text-stone-400 dark:text-zinc-500',
                  )}
                />
              )}
              <span>{opt.label}</span>
              {opt.badge !== undefined && opt.badge !== null && opt.badge !== false &&
                (typeof opt.badge === 'number' || typeof opt.badge === 'string' ? (
                  <span
                    className={cn(
                      'inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-mono font-medium tabular-nums leading-none transition-colors',
                      active
                        ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-stone-200/75 dark:bg-zinc-800 text-stone-600 dark:text-zinc-400',
                    )}
                  >
                    {opt.badge}
                  </span>
                ) : (
                  opt.badge
                ))}
            </button>
          );
        })}
      </div>
      {right && <div className="flex items-center gap-2 flex-wrap shrink-0">{right}</div>}
    </div>
  );
}

/* ==========================================================================
   Card Primitives
   ========================================================================== */

export interface CardProps {
  children: ReactNode;
  className?: string;
  padded?: boolean;
  divided?: boolean;
}

export function Card({ children, className, padded = false, divided = false }: CardProps) {
  return (
    <div
      className={cn(
        'bg-white dark:bg-zinc-900/95 border border-stone-200/85 dark:border-zinc-800 rounded-2xl shadow-2xs',
        padded && 'p-4 sm:p-5',
        divided && 'divide-y divide-stone-200/75 dark:divide-zinc-800',
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  noBorder?: boolean;
  className?: string;
}

export function CardHeader({
  title,
  description,
  action,
  icon,
  noBorder = false,
  className,
}: CardHeaderProps) {
  return (
    <div
      className={cn(
        'px-4 py-3.5 sm:px-5 flex items-center justify-between gap-3',
        !noBorder && 'border-b border-stone-200/70 dark:border-zinc-800/80',
        className,
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {icon && (
          <div className="size-8 rounded-lg bg-stone-100/90 dark:bg-zinc-800/80 text-stone-600 dark:text-zinc-300 grid place-items-center shrink-0">
            {icon}
          </div>
        )}
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-sm font-semibold text-stone-900 dark:text-zinc-100 truncate">
            {title}
          </h2>
          {description && (
            <p className="text-xs text-stone-500 dark:text-zinc-400 leading-relaxed max-w-2xl">
              {description}
            </p>
          )}
        </div>
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn('p-4 sm:p-5', className)}>{children}</div>;
}

export function CardFooter({
  children,
  noBorder = false,
  className,
}: {
  children: ReactNode;
  noBorder?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'px-4 py-3 sm:px-5 flex items-center justify-end gap-2',
        !noBorder && 'border-t border-stone-200/70 dark:border-zinc-800/80',
        className,
      )}
    >
      {children}
    </div>
  );
}

/* ==========================================================================
   KPI Stat Card
   ========================================================================== */

export interface StatCardProps {
  label: string;
  value: ReactNode;
  meta?: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  className?: string;
}

export function StatCard({ label, value, meta, icon, onClick, className }: StatCardProps) {
  const inner = (
    <>
      <div className="min-w-0 space-y-1">
        <div className="text-xs font-medium text-stone-500 dark:text-zinc-400 truncate">
          {label}
        </div>
        <div className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100 tabular-nums">
          {value}
        </div>
        {meta && (
          <div className="text-xs font-mono text-stone-500 dark:text-zinc-400 truncate">{meta}</div>
        )}
      </div>
      {icon && (
        <div className="size-9 rounded-xl bg-stone-100/90 dark:bg-zinc-800/80 text-stone-600 dark:text-zinc-300 grid place-items-center shrink-0">
          {icon}
        </div>
      )}
    </>
  );

  const baseClass =
    'bg-white dark:bg-zinc-900/95 border border-stone-200/85 dark:border-zinc-800 rounded-2xl shadow-2xs p-4 sm:p-5 flex items-start justify-between gap-3 w-full text-left';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          baseClass,
          'cursor-pointer hover:border-stone-300 dark:hover:border-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30 dark:focus-visible:ring-[#e26d3f]/35',
          className,
        )}
      >
        {inner}
      </button>
    );
  }

  return <div className={cn(baseClass, className)}>{inner}</div>;
}

/* ==========================================================================
   Button
   ========================================================================== */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  loading?: boolean;
}

const BUTTON_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-stone-900 text-white hover:bg-stone-800 active:bg-stone-950 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white dark:active:bg-zinc-200 shadow-2xs',
  secondary:
    'bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 text-stone-800 dark:text-zinc-100 hover:bg-stone-50 dark:hover:bg-zinc-800 hover:border-stone-300 dark:hover:border-zinc-600 shadow-2xs',
  ghost:
    'bg-transparent text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100 hover:bg-stone-200/55 dark:hover:bg-zinc-800',
  danger:
    'bg-rose-600/95 text-white hover:bg-rose-700 active:bg-rose-800 dark:bg-rose-600 dark:hover:bg-rose-500 shadow-2xs',
  'danger-soft':
    'bg-rose-50/75 dark:bg-rose-950/45 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-900/50 hover:bg-rose-100/80 dark:hover:bg-rose-950/75',
};

const BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-[11.5px] gap-1 rounded-md',
  sm: 'h-8 px-2.5 text-xs gap-1.5 rounded-lg',
  md: 'h-[34px] px-3 text-[13px] gap-1.5 rounded-lg',
  lg: 'h-[38px] px-4 text-sm gap-2 rounded-lg',
};

const BUTTON_ICON_ONLY_CLASSES: Record<ButtonSize, string> = {
  xs: 'size-7 p-0 rounded-md',
  sm: 'size-8 p-0 rounded-lg',
  md: 'size-[34px] p-0 rounded-lg',
  lg: 'size-[38px] p-0 rounded-lg',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  iconOnly = false,
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center font-medium whitespace-nowrap shrink-0',
        'transition-transform duration-100 ease-out active:scale-[0.98] disabled:active:scale-100',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30 dark:focus-visible:ring-[#e26d3f]/35',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        BUTTON_VARIANT_CLASSES[variant],
        iconOnly ? BUTTON_ICON_ONLY_CLASSES[size] : BUTTON_SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="size-3.5 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

/* ==========================================================================
   Form Controls (Input, Textarea, Select, FormField)
   ========================================================================== */

export type ControlSize = 'sm' | 'md' | 'lg';

const CONTROL_BASE =
  'w-full bg-white dark:bg-zinc-950 border border-stone-200/90 dark:border-zinc-700 hover:border-stone-300 dark:hover:border-zinc-600 focus-visible:border-[#c84d20]/70 dark:focus-visible:border-[#e26d3f]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/20 dark:focus-visible:ring-[#e26d3f]/25 rounded-lg text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

const CONTROL_SIZE_CLASSES: Record<ControlSize, string> = {
  sm: 'h-8 px-2.5 text-xs',
  md: 'h-[34px] px-3 text-[13px]',
  lg: 'h-[38px] px-3.5 text-sm',
};

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: ControlSize;
  mono?: boolean;
}

export function Input({ size = 'md', mono = false, className, ...rest }: InputProps) {
  return (
    <input
      className={cn(CONTROL_BASE, CONTROL_SIZE_CLASSES[size], mono && 'font-mono', className)}
      {...rest}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  mono?: boolean;
}

export function Textarea({ mono = false, className, ...rest }: TextareaProps) {
  return (
    <textarea
      className={cn(
        CONTROL_BASE,
        'px-3 py-2 text-[13px] min-h-20 resize-y leading-relaxed',
        mono && 'font-mono text-xs',
        className,
      )}
      {...rest}
    />
  );
}

export interface SelectOption {
  value: string;
  label: string;
  group?: string;
  icon?: ReactNode;
  badge?: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  size?: ControlSize;
  mono?: boolean;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  options?: SelectOption[];
  children?: ReactNode;
  onValueChange?: (value: string) => void;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return '';
}

function parseOptionChildren(
  children: ReactNode,
  group?: string,
  groupDisabled = false,
): SelectOption[] {
  const result: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      result.push(
        ...parseOptionChildren(
          (child as ReactElement<{ children?: ReactNode }>).props.children,
          group,
          groupDisabled,
        ),
      );
      return;
    }
    if (child.type === 'optgroup') {
      const props = (
        child as ReactElement<{ label?: string; disabled?: boolean; children?: ReactNode }>
      ).props;
      const nextGroup = props.label?.trim() || group;
      const nextDisabled = groupDisabled || Boolean(props.disabled);
      result.push(...parseOptionChildren(props.children, nextGroup, nextDisabled));
      return;
    }
    if (child.type === 'option') {
      const props = (
        child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>
      ).props;
      const label = extractText(props.children).trim();
      const value = props.value !== undefined ? String(props.value) : label;
      result.push({
        value,
        label,
        ...(group ? { group } : {}),
        disabled: groupDisabled || Boolean(props.disabled),
      });
    }
  });
  return result;
}

export function Select({
  id,
  name,
  value,
  defaultValue,
  placeholder,
  size = 'md',
  mono = false,
  disabled = false,
  required = false,
  className,
  options,
  children,
  onValueChange,
  onChange,
}: SelectProps) {
  const { t } = useI18n();
  const parsedOptions = useMemo(
    () => (options ? options : parseOptionChildren(children)),
    [options, children],
  );

  const [internalValue, setInternalValue] = useState<string>(defaultValue ?? '');
  const currentValue = value !== undefined ? String(value) : internalValue;
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = parsedOptions.find((o) => o.value === currentValue);
  const displayLabel = selectedOption?.label ?? placeholder ?? t('ui.select');
  const isPlaceholder = !selectedOption || selectedOption.value === '';

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedMenuHeight = Math.min(264, parsedOptions.length * 36 + 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > spaceBelow;
    const maxViewportWidth = Math.max(160, Math.min(360, window.innerWidth - 16));
    const minMenuWidth = Math.min(Math.max(rect.width, 216), maxViewportWidth);
    const clampedLeft = Math.max(8, Math.min(rect.left, window.innerWidth - minMenuWidth - 8));
    setMenuPos({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left: clampedLeft,
      width: minMenuWidth,
      openUpward,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const activeIdx = parsedOptions.findIndex((o) => o.value === currentValue && !o.disabled);
    setHighlightedIndex(activeIdx >= 0 ? activeIdx : 0);

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResizeOrScroll = () => updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, currentValue, parsedOptions]);

  const commitValue = (nextValue: string) => {
    if (value === undefined) {
      setInternalValue(nextValue);
    }
    onValueChange?.(nextValue);
    if (onChange) {
      const syntheticEvent = {
        target: { value: nextValue, name: name ?? '' },
        currentTarget: { value: nextValue, name: name ?? '' },
      } as unknown as ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    }
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => {
        for (let step = 1; step <= parsedOptions.length; step++) {
          const next = (prev + step) % parsedOptions.length;
          if (!parsedOptions[next]?.disabled) return next;
        }
        return prev;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => {
        for (let step = 1; step <= parsedOptions.length; step++) {
          const next = (prev - step + parsedOptions.length) % parsedOptions.length;
          if (!parsedOptions[next]?.disabled) return next;
        }
        return prev;
      });
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const opt = parsedOptions[highlightedIndex];
      if (opt && !opt.disabled) {
        commitValue(opt.value);
      }
    }
  };

  return (
    <div className="relative w-full">
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={currentValue}
          onChange={() => {}}
          className="sr-only"
        />
      )}

      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          CONTROL_BASE,
          CONTROL_SIZE_CLASSES[size],
          'flex items-center justify-between gap-2 text-left cursor-pointer',
          open && 'border-[#c84d20]/70 dark:border-[#e26d3f]/70 ring-2 ring-[#d85a2b]/20 dark:ring-[#e26d3f]/25',
          mono && 'font-mono',
          className,
        )}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selectedOption?.icon && (
            <span className="shrink-0 flex items-center" aria-hidden="true">
              {selectedOption.icon}
            </span>
          )}
          <span
            className={cn(
              'truncate',
              isPlaceholder
                ? 'text-stone-400 dark:text-zinc-500'
                : 'text-stone-900 dark:text-zinc-100',
            )}
          >
            {displayLabel}
          </span>
          {selectedOption?.badge && (
            <span className="text-[10.5px] font-mono uppercase px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 shrink-0 leading-none">
              {selectedOption.badge}
            </span>
          )}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 text-stone-400 dark:text-zinc-500 shrink-0 transition-transform duration-150 ease-out',
            open && 'rotate-180 text-stone-700 dark:text-zinc-200',
          )}
          aria-hidden="true"
        />
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.width}px`,
              maxWidth: `${Math.max(216, Math.min(360, window.innerWidth - 16))}px`,
              width: 'max-content',
              top: menuPos.openUpward ? undefined : `${menuPos.top}px`,
              bottom: menuPos.openUpward ? `${window.innerHeight - menuPos.top}px` : undefined,
            }}
            className={cn(
              'z-[100] rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-700 shadow-lg p-1 max-h-64 overflow-y-auto',
              menuPos.openUpward ? 'animate-ts-popover-up' : 'animate-ts-popover-down',
            )}
          >
            {parsedOptions.length === 0 ? (
              <div className="px-2.5 py-2 text-xs text-stone-400 dark:text-zinc-500 text-center">
                {t('ui.noOptions')}
              </div>
            ) : (
              parsedOptions.map((opt, idx) => {
                const selected = opt.value === currentValue;
                const highlighted = idx === highlightedIndex;
                const prevGroup = idx > 0 ? parsedOptions[idx - 1]?.group : undefined;
                const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);
                const showTrailingDivider = Boolean(!opt.group && prevGroup);
                return (
                  <Fragment key={`${opt.value}-${idx}`}>
                    {showGroupHeader && (
                      <div
                        role="presentation"
                        className={cn(
                          'px-2.5 pb-1 text-[11px] font-medium text-stone-400 dark:text-zinc-500 select-none',
                          idx === 0 ? 'pt-1' : 'pt-2 mt-1 border-t border-stone-100 dark:border-zinc-800',
                        )}
                      >
                        {opt.group}
                      </div>
                    )}
                    {showTrailingDivider && (
                      <div
                        role="separator"
                        className="my-1 border-t border-stone-100 dark:border-zinc-800"
                      />
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => !opt.disabled && commitValue(opt.value)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-pointer',
                        mono && 'font-mono text-xs',
                        opt.disabled && 'opacity-45 cursor-not-allowed',
                        highlighted &&
                          !opt.disabled &&
                          'bg-stone-100 dark:bg-zinc-800 text-stone-900 dark:text-zinc-100',
                        !highlighted &&
                          (selected
                            ? 'text-stone-900 dark:text-zinc-100'
                            : 'text-stone-700 dark:text-zinc-300'),
                        selected && 'font-medium',
                      )}
                    >
                      <span className="flex items-center gap-2 min-w-0 flex-1">
                        {opt.icon && (
                          <span className="shrink-0 flex items-center" aria-hidden="true">
                            {opt.icon}
                          </span>
                        )}
                        <span className="truncate">{opt.label}</span>
                        {opt.badge && (
                          <span className="text-[10.5px] font-mono uppercase px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-500 dark:text-zinc-400 shrink-0 leading-none">
                            {opt.badge}
                          </span>
                        )}
                      </span>
                      {selected && (
                        <Check
                          className="size-3.5 text-stone-900 dark:text-zinc-100 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </Fragment>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

export interface FormFieldProps {
  label: ReactNode;
  htmlFor?: string;
  help?: ReactNode;
  error?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  help,
  error,
  action,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2 min-h-7">
        <label
          htmlFor={htmlFor}
          className="block text-xs font-medium text-stone-700 dark:text-zinc-300"
        >
          {label}
        </label>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : (
        help && (
          <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400 max-w-2xl">
            {help}
          </p>
        )
      )}
    </div>
  );
}

/* ==========================================================================
   TimePicker (Custom Portal HH:MM Picker — replaces ugly native time inputs)
   ========================================================================== */

const TIME_HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const TIME_MINUTES_STEP5 = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

function parseSafeHHMM(value?: string): { hour: string; minute: string } {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((value ?? '').trim());
  if (m) return { hour: m[1]!, minute: m[2]! };
  return { hour: '00', minute: '00' };
}

export interface TimePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}

export function TimePicker({
  id,
  value,
  onChange,
  disabled = false,
  className,
  size = 'md',
}: TimePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  const { hour, minute } = useMemo(() => parseSafeHHMM(value), [value]);
  const minuteOptions = useMemo(() => {
    if (TIME_MINUTES_STEP5.includes(minute)) return TIME_MINUTES_STEP5;
    return [...TIME_MINUTES_STEP5, minute].sort();
  }, [minute]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popWidth = Math.max(rect.width, 184);
      const popHeight = 236;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow >= popHeight + 12 || spaceBelow >= rect.top
          ? rect.bottom + 6
          : Math.max(8, rect.top - popHeight - 6);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - popWidth - 8);
      setPos({ top, left, width: popWidth });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className={cn('relative w-full', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={cn(
          'w-full inline-flex items-center justify-between gap-2 rounded-lg border bg-white dark:bg-zinc-900 font-mono tabular-nums transition-colors cursor-pointer select-none',
          size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-[34px] px-3 text-[13px]',
          open
            ? 'border-[#c84d20]/70 dark:border-[#e26d3f]/70 ring-2 ring-[#d85a2b]/20 dark:ring-[#e26d3f]/25 text-stone-900 dark:text-zinc-100'
            : 'border-stone-200/90 dark:border-zinc-800 hover:border-stone-300 dark:hover:border-zinc-700 text-stone-900 dark:text-zinc-100',
          disabled && 'opacity-50 cursor-not-allowed',
        )}
      >
        <span>
          {hour}:{minute}
        </span>
        <Clock className="size-3.5 text-stone-400 dark:text-zinc-500 shrink-0" />
      </button>

      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            className="fixed z-50 rounded-xl border border-stone-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900 shadow-lg p-2"
          >
            <div className="grid grid-cols-2 gap-1.5">
              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500 text-center py-0.5">
                  HH
                </div>
                <div className="max-h-48 overflow-y-auto space-y-0.5 pr-0.5">
                  {TIME_HOURS.map((h) => {
                    const selected = h === hour;
                    return (
                      <button
                        key={h}
                        type="button"
                        onClick={() => onChange(`${h}:${minute}`)}
                        className={cn(
                          'w-full h-7 rounded-md text-xs font-mono tabular-nums transition-colors cursor-pointer',
                          selected
                            ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                            : 'text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800',
                        )}
                      >
                        {h}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-1 border-l border-stone-100 dark:border-zinc-800 pl-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-stone-400 dark:text-zinc-500 text-center py-0.5">
                  MM
                </div>
                <div className="max-h-48 overflow-y-auto space-y-0.5 pr-0.5">
                  {minuteOptions.map((m) => {
                    const selected = m === minute;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          onChange(`${hour}:${m}`);
                          setOpen(false);
                        }}
                        className={cn(
                          'w-full h-7 rounded-md text-xs font-mono tabular-nums transition-colors cursor-pointer',
                          selected
                            ? 'bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold'
                            : 'text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-zinc-800',
                        )}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/* ==========================================================================
   Switch
   ========================================================================== */

export interface SwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  labelPosition?: 'left' | 'right';
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function Switch({
  id,
  checked,
  onChange,
  label,
  labelPosition = 'left',
  ariaLabel,
  disabled = false,
  size = 'sm',
  className,
}: SwitchProps) {
  const trackSize = size === 'md' ? 'h-6 w-11' : 'h-5 w-9';
  const thumbSize = size === 'md' ? 'size-4.5' : 'size-3.5';
  const dotSize = size === 'md' ? 'size-1.5' : 'size-1';
  const thumbTranslate =
    size === 'md'
      ? checked
        ? 'translate-x-[22px]'
        : 'translate-x-[2px]'
      : checked
        ? 'translate-x-[18px]'
        : 'translate-x-[2px]';

  const track = (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-150',
        trackSize,
        checked
          ? 'bg-stone-900 border-stone-900 dark:bg-zinc-100 dark:border-zinc-100 group-hover:bg-stone-800 dark:group-hover:bg-white'
          : 'bg-stone-200/90 border-stone-300/80 dark:bg-zinc-800 dark:border-zinc-700 group-hover:bg-stone-300/80 dark:group-hover:bg-zinc-700',
      )}
    >
      <span
        className={cn(
          'pointer-events-none relative flex items-center justify-center rounded-full shadow-xs transition-transform duration-150 ease-out',
          checked ? 'bg-white dark:bg-zinc-900' : 'bg-white dark:bg-zinc-300',
          thumbSize,
          thumbTranslate,
        )}
      >
        <span
          className={cn(
            'rounded-full transition-colors',
            dotSize,
            checked ? 'bg-[#d85a2b]' : 'bg-stone-300 dark:bg-zinc-500',
          )}
        />
      </span>
    </span>
  );

  const labelEl =
    label !== undefined ? (
      <span
        className={cn(
          'text-xs font-medium whitespace-nowrap select-none',
          checked
            ? 'text-stone-900 dark:text-zinc-100'
            : 'text-stone-500 dark:text-zinc-400',
        )}
      >
        {label}
      </span>
    ) : null;

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'group inline-flex items-center gap-2 rounded-full cursor-pointer shrink-0',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d85a2b]/30 dark:focus-visible:ring-[#e26d3f]/35 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-900',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        className,
      )}
    >
      {labelPosition === 'left' && labelEl}
      {track}
      {labelPosition === 'right' && labelEl}
    </button>
  );
}

/* ==========================================================================
   StatusDot, Pill & SegmentedControl
   ========================================================================== */

export type SemanticTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const DOT_TONE_CLASSES: Record<SemanticTone, string> = {
  success: 'bg-emerald-600 dark:bg-emerald-400',
  warning: 'bg-amber-500',
  error: 'bg-rose-500',
  info: 'bg-stone-700 dark:bg-zinc-300',
  neutral: 'bg-stone-400 dark:bg-zinc-500',
};

export interface StatusDotProps {
  tone?: SemanticTone;
  label?: ReactNode;
  pulse?: boolean;
  className?: string;
}

export function StatusDot({
  tone = 'neutral',
  label,
  pulse = false,
  className,
}: StatusDotProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs text-stone-700 dark:text-zinc-300 whitespace-nowrap',
        className,
      )}
    >
      <span
        className={cn(
          'size-2 rounded-full shrink-0',
          DOT_TONE_CLASSES[tone],
          pulse && 'animate-pulse',
        )}
        aria-hidden="true"
      />
      {label !== undefined && <span>{label}</span>}
    </span>
  );
}

const PILL_TONE_CLASSES: Record<SemanticTone, string> = {
  neutral: 'bg-stone-100 text-stone-600 dark:bg-zinc-800 dark:text-zinc-300',
  success: 'bg-emerald-50/80 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
  warning: 'bg-amber-50/85 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  error: 'bg-rose-50/80 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  info: 'bg-stone-100/95 text-stone-700 border border-stone-200/75 dark:bg-zinc-800/90 dark:text-zinc-200 dark:border-zinc-700/70',
};

export interface PillProps {
  tone?: SemanticTone;
  mono?: boolean;
  children: ReactNode;
  className?: string;
}

export function Pill({ tone = 'neutral', mono = false, children, className }: PillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium whitespace-nowrap shrink-0',
        PILL_TONE_CLASSES[tone],
        mono && 'font-mono',
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center gap-0.5 h-8 p-0.5 rounded-full bg-stone-100/90 dark:bg-zinc-800/90 border border-stone-200/70 dark:border-zinc-700/60',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex items-center justify-center h-7 px-2.5 text-xs font-medium leading-none rounded-full whitespace-nowrap transition-colors active:scale-[0.98]',
              active
                ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs ring-1 ring-stone-200/80 dark:ring-zinc-700'
                : 'text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   Alert Banner
   ========================================================================== */

export type AlertTone = 'info' | 'success' | 'warning' | 'error';

export interface AlertBannerProps {
  tone?: AlertTone;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  icon?: ReactNode;
  className?: string;
  children?: ReactNode;
}

const ALERT_STYLES: Record<
  AlertTone,
  { wrap: string; icon: string; divider: string }
> = {
  info: {
    wrap: 'bg-stone-50/90 dark:bg-zinc-900/90 border border-stone-200/90 dark:border-zinc-800',
    icon: 'text-stone-600 dark:text-zinc-400',
    divider: 'border-t border-stone-200/75 dark:border-zinc-800',
  },
  success: {
    wrap: 'bg-emerald-50/55 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50',
    icon: 'text-emerald-700 dark:text-emerald-400',
    divider: 'border-t border-emerald-200/60 dark:border-emerald-900/40',
  },
  warning: {
    wrap: 'bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200/75 dark:border-amber-900/50',
    icon: 'text-amber-700 dark:text-amber-400',
    divider: 'border-t border-amber-200/65 dark:border-amber-900/40',
  },
  error: {
    wrap: 'bg-rose-50/55 dark:bg-rose-950/25 border border-rose-200/75 dark:border-rose-900/50',
    icon: 'text-rose-600 dark:text-rose-400',
    divider: 'border-t border-rose-200/65 dark:border-rose-900/40',
  },
};

const DEFAULT_ALERT_ICONS: Record<AlertTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export function AlertBanner({
  tone = 'info',
  title,
  description,
  action,
  footer,
  icon,
  className,
  children,
}: AlertBannerProps) {
  const DefaultIcon = DEFAULT_ALERT_ICONS[tone];
  const styles = ALERT_STYLES[tone];

  return (
    <div
      role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
      className={cn(styles.wrap, 'rounded-2xl overflow-hidden', className)}
    >
      <div className="px-4 py-3.5 sm:px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className={cn('hidden sm:inline-flex shrink-0', styles.icon)} aria-hidden="true">
            {icon ?? <DefaultIcon className="size-4" />}
          </span>
          <div className="min-w-0 space-y-0.5">
            {title && (
              <div className="text-[13.5px] font-medium text-stone-900 dark:text-zinc-100">{title}</div>
            )}
            {description && (
              <div className="text-xs leading-relaxed text-stone-600 dark:text-zinc-400 max-w-2xl">
                {description}
              </div>
            )}
            {children}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {footer && (
        <div className={cn(styles.divider, 'px-4 py-2.5 sm:px-5 text-xs text-stone-600 dark:text-zinc-400')}>
          {footer}
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   Empty State
   ========================================================================== */

export interface EmptyStateProps {
  icon?: ReactNode;
  illustration?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  illustration,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'bg-white dark:bg-zinc-900/95 border border-stone-200/85 dark:border-zinc-800 rounded-2xl shadow-2xs text-center flex flex-col items-center gap-3',
        compact ? 'px-5 py-8' : 'px-6 py-12',
        className,
      )}
    >
      {illustration ? (
        <div className="shrink-0 mb-0.5">{illustration}</div>
      ) : icon ? (
        <div className="size-12 rounded-2xl bg-stone-50 dark:bg-zinc-800/90 border border-stone-200/90 dark:border-zinc-700/80 text-stone-600 dark:text-zinc-300 grid place-items-center shrink-0">
          {icon}
        </div>
      ) : null}
      <div className="space-y-1 max-w-sm">
        <p className="text-sm font-medium text-stone-900 dark:text-zinc-100">{title}</p>
        {description && (
          <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400">{description}</p>
        )}
      </div>
      {action && (
        <div className="pt-1 flex items-center gap-2 flex-wrap justify-center">{action}</div>
      )}
    </div>
  );
}

/* ==========================================================================
   Modal / Dialog
   ========================================================================== */

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  size?: ModalSize;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'sm',
  footer,
  children,
  className,
}: ModalProps) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/45 backdrop-blur-[2px] animate-ts-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'w-full max-h-[85vh] bg-white dark:bg-zinc-900 border border-stone-200/90 dark:border-zinc-800 shadow-2xl rounded-2xl flex flex-col overflow-hidden animate-ts-modal',
          MODAL_SIZE_CLASSES[size],
          className,
        )}
      >
        <div className="px-5 pt-5 pb-3.5 border-b border-stone-200/75 dark:border-zinc-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-stone-900 dark:text-zinc-100">{title}</h3>
            {description && (
              <p className="mt-1 text-[13px] text-stone-500 dark:text-zinc-400 leading-relaxed">
                {description}
              </p>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label={t('ui.closeDialog')}
            title={t('common.close')}
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-stone-200/75 dark:border-zinc-800 flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/* ==========================================================================
   Audio Equalizer Indicator (Live Playing Micro-Animation)
   ========================================================================== */

export function AudioEqualizer({
  playing = true,
  className,
}: {
  playing?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-end gap-[2px] h-3 w-3 shrink-0', className)}
    >
      <span
        className={cn(
          'w-[2.5px] h-full rounded-full bg-current transition-transform duration-200',
          playing ? 'animate-ts-eq-1' : 'scale-y-[0.35]',
        )}
      />
      <span
        className={cn(
          'w-[2.5px] h-full rounded-full bg-current transition-transform duration-200',
          playing ? 'animate-ts-eq-2' : 'scale-y-[0.55]',
        )}
      />
      <span
        className={cn(
          'w-[2.5px] h-full rounded-full bg-current transition-transform duration-200',
          playing ? 'animate-ts-eq-3' : 'scale-y-[0.4]',
        )}
      />
    </span>
  );
}

export function PageSuspenseFallback({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={cn(
        'w-full flex items-center justify-center',
        compact ? 'py-14' : 'py-24',
      )}
    >
      <div className="inline-flex items-center gap-2 text-xs text-stone-400 dark:text-zinc-500">
        <span className="size-4 rounded-full border-2 border-stone-200 dark:border-zinc-700 border-t-stone-500 dark:border-t-zinc-300 animate-spin" />
      </div>
    </div>
  );
}
