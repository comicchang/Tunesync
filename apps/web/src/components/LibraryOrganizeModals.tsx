import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { ListPlus, Sparkles, Tag, X } from 'lucide-react';
import type {
  LibraryOrganizeAction,
  PlatformAccountDto,
  PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import { PlatformLogo } from './PlatformLogos';
import {
  Button,
  FormField,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Switch,
  cn,
  type SelectOption,
} from './ui';

type TagModalMode = 'add_tags' | 'remove_tags' | 'set_tags';

export function LibraryTagModal({
  open,
  targetCount,
  initialTags,
  existingLibraryTags,
  submitting,
  onClose,
  onSubmit,
}: {
  open: boolean;
  targetCount: number;
  initialTags?: string[];
  existingLibraryTags: Array<{ tag: string; count: number }>;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (action: LibraryOrganizeAction, tags: string[]) => Promise<void>;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<TagModalMode>('add_tags');
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState('');

  useEffect(() => {
    if (open) {
      setMode(targetCount === 1 && initialTags ? 'set_tags' : 'add_tags');
      setDraftTags(targetCount === 1 && initialTags ? [...initialTags] : []);
      setInputValue('');
    }
  }, [open, targetCount, initialTags]);

  const appendRawInput = (raw: string) => {
    const pieces = raw
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;
    setDraftTags((prev) => {
      const seen = new Set(prev.map((x) => x.toLowerCase()));
      const next = [...prev];
      for (const p of pieces) {
        const lk = p.toLowerCase();
        if (!seen.has(lk)) {
          seen.add(lk);
          next.push(p.slice(0, 40));
        }
      }
      return next;
    });
    setInputValue('');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      appendRawInput(inputValue);
    }
  };

  const toggleQuickTag = (tag: string) => {
    setDraftTags((prev) => {
      const exists = prev.some((x) => x.toLowerCase() === tag.toLowerCase());
      if (exists) return prev.filter((x) => x.toLowerCase() !== tag.toLowerCase());
      return [...prev, tag];
    });
  };

  const handleSubmit = async () => {
    const extra = inputValue
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const merged = [...draftTags];
    const seen = new Set(merged.map((x) => x.toLowerCase()));
    for (const p of extra) {
      const lk = p.toLowerCase();
      if (!seen.has(lk)) {
        seen.add(lk);
        merged.push(p.slice(0, 40));
      }
    }
    if (mode !== 'set_tags' && merged.length === 0) return;
    await onSubmit(mode, merged);
  };

  return (
    <Modal open={open} onClose={onClose} title={t('library.tagModalTitle')} size="md">
      <div className="space-y-4">
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          {t('library.tagModalDesc', { count: targetCount })}
        </p>

        <SegmentedControl<TagModalMode>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'add_tags', label: t('library.tagModalModeAdd') },
            { value: 'remove_tags', label: t('library.tagModalModeRemove') },
            { value: 'set_tags', label: t('library.tagModalModeSet') },
          ]}
        />

        <div className="space-y-2">
          <Input
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('library.tagInputPlaceholder')}
          />

          {draftTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {draftTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-stone-100 dark:bg-zinc-800/60 text-[#b9481d] dark:text-[#f09a75] border border-stone-200/80 dark:border-zinc-700/70"
                >
                  <Tag className="size-3" aria-hidden="true" />
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftTags((prev) => prev.filter((x) => x !== tag))
                    }
                    className="hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {existingLibraryTags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              {t('library.tagModalQuickPick')}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
              {existingLibraryTags.slice(0, 30).map((item) => {
                const selected = draftTags.some(
                  (d) => d.toLowerCase() === item.tag.toLowerCase(),
                );
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => toggleQuickTag(item.tag)}
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border transition-colors cursor-pointer',
                      selected
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700 hover:border-stone-400',
                    )}
                  >
                    <span>{item.tag}</span>
                    <span className="text-[10px] opacity-70 tabular-nums">{item.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
          <Button variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            disabled={mode !== 'set_tags' && draftTags.length === 0 && !inputValue.trim()}
            onClick={() => void handleSubmit()}
          >
            {!submitting && <Tag className="size-3.5" aria-hidden="true" />}
            {t('library.tagModalSubmit')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function LibraryAddToPlaylistModal({
  open,
  targetCount,
  accounts,
  submitting,
  onClose,
  onSubmit,
  onNotify,
}: {
  open: boolean;
  targetCount: number;
  accounts: PlatformAccountDto[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (accountId: string, playlistId: string) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const { t } = useI18n();
  const writableAccounts = useMemo(
    () => accounts.filter((a) => a.authMode !== 'public_only'),
    [accounts],
  );
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');

  useEffect(() => {
    if (!open) return;
    if (!selectedAccountId && writableAccounts.length > 0) {
      setSelectedAccountId(writableAccounts[0]!.id);
    }
  }, [open, selectedAccountId, writableAccounts]);

  useEffect(() => {
    if (!open || !selectedAccountId) return;
    let cancelled = false;
    setLoadingPlaylists(true);
    setPlaylists([]);
    setSelectedPlaylistId('');
    api
      .getPlaylists(selectedAccountId)
      .then((list) => {
        if (cancelled) return;
        setPlaylists(list);
        setSelectedPlaylistId(list[0]?.id ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        onNotify(err instanceof Error ? err.message : String(err), true);
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedAccountId, onNotify]);

  const accountOptions: SelectOption[] = writableAccounts.map((acc) => ({
    value: acc.id,
    label: acc.displayName,
    icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
  }));

  const playlistOptions: SelectOption[] = playlists.map((pl) => ({
    value: pl.id,
    label: pl.name,
    badge: typeof pl.trackCount === 'number' ? String(pl.trackCount) : undefined,
  }));

  return (
    <Modal open={open} onClose={onClose} title={t('library.addToPlaylistTitle')} size="md">
      <div className="space-y-4">
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          {t('library.addToPlaylistDesc', { count: targetCount })}
        </p>

        <FormField label={t('library.addToPlaylistSelectAccount')} htmlFor="lib-add-acc">
          <Select
            id="lib-add-acc"
            value={selectedAccountId}
            options={accountOptions}
            onValueChange={setSelectedAccountId}
            disabled={writableAccounts.length === 0}
          />
        </FormField>

        <FormField label={t('library.addToPlaylistSelectPlaylist')} htmlFor="lib-add-pl">
          <Select
            id="lib-add-pl"
            value={selectedPlaylistId}
            options={
              playlistOptions.length > 0
                ? playlistOptions
                : [
                    {
                      value: '',
                      label: loadingPlaylists
                        ? t('common.loading')
                        : t('library.addToPlaylistEmpty'),
                    },
                  ]
            }
            onValueChange={setSelectedPlaylistId}
            disabled={loadingPlaylists || playlistOptions.length === 0}
          />
        </FormField>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
          <Button variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            disabled={!selectedAccountId || !selectedPlaylistId}
            onClick={() => void onSubmit(selectedAccountId, selectedPlaylistId)}
          >
            {!submitting && <ListPlus className="size-3.5" aria-hidden="true" />}
            {t('library.addToPlaylistBtn')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function LibraryAutoTagModal({
  open,
  selectedCount,
  submitting,
  onClose,
  onRun,
}: {
  open: boolean;
  selectedCount: number;
  submitting: boolean;
  onClose: () => void;
  onRun: (useAi: boolean) => Promise<void>;
}) {
  const { t } = useI18n();
  const [useAi, setUseAi] = useState(false);

  return (
    <Modal open={open} onClose={onClose} title={t('library.autoTagTitle')} size="md">
      <div className="space-y-4">
        <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
          {t('library.autoTagDesc')}
        </p>

        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 px-3 py-2.5 text-xs text-slate-700 dark:text-zinc-300">
          {selectedCount > 0
            ? t('library.autoTagScopeSelected', { count: selectedCount })
            : t('library.autoTagScopeUntagged')}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-zinc-800 p-3 space-y-1.5">
          <Switch
            checked={useAi}
            onChange={setUseAi}
            label={t('library.autoTagAiLabel')}
            labelPosition="right"
            size="sm"
          />
          <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 pl-10">
            {t('library.autoTagAiDesc')}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
          <Button variant="secondary" size="sm" disabled={submitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            onClick={() => void onRun(useAi)}
          >
            {!submitting && <Sparkles className="size-3.5" aria-hidden="true" />}
            {t('library.autoTagBtn')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
