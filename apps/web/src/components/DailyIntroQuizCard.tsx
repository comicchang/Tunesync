import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Headphones,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import type { DashboardIntroQuizDto, DashboardIntroQuizMode, Platform } from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import { getTrackLinks } from './TrackOpenLinks';
import { cn } from './ui';

interface DailyIntroQuizCardProps {
  currentUserId: string;
  initialQuiz: DashboardIntroQuizDto | null;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface StreakRecord {
  lastCorrectDate: string;
  streak: number;
}

const STREAK_KEY_PREFIX = 'tunesync:intro-quiz-streak:';
const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
const LAUNCH_ORDER: Platform[] = [
  'spotify',
  'apple_music',
  'netease',
  'qqmusic',
  'tidal',
  'deezer',
  'youtube_music',
  'qobuz',
];

function readStreak(userId: string): StreakRecord {
  try {
    const raw = window.localStorage.getItem(`${STREAK_KEY_PREFIX}${userId}`);
    if (!raw) return { lastCorrectDate: '', streak: 0 };
    const parsed = JSON.parse(raw) as Partial<StreakRecord>;
    return {
      lastCorrectDate: typeof parsed.lastCorrectDate === 'string' ? parsed.lastCorrectDate : '',
      streak: Number.isFinite(parsed.streak) ? Number(parsed.streak) : 0,
    };
  } catch {
    return { lastCorrectDate: '', streak: 0 };
  }
}

function recordDailyCorrectStreak(userId: string, dateKey: string): number {
  const prev = readStreak(userId);
  if (prev.lastCorrectDate === dateKey) return prev.streak;

  let nextStreak = 1;
  if (prev.lastCorrectDate) {
    const prevDate = new Date(`${prev.lastCorrectDate}T00:00:00Z`);
    const curDate = new Date(`${dateKey}T00:00:00Z`);
    const diffDays = Math.round((curDate.getTime() - prevDate.getTime()) / 86_400_000);
    if (diffDays === 1) {
      nextStreak = prev.streak + 1;
    }
  }
  try {
    window.localStorage.setItem(
      `${STREAK_KEY_PREFIX}${userId}`,
      JSON.stringify({ lastCorrectDate: dateKey, streak: nextStreak }),
    );
  } catch {
    // ignore
  }
  return nextStreak;
}

export function DailyIntroQuizCard({
  currentUserId,
  initialQuiz,
  onNotify,
}: DailyIntroQuizCardProps) {
  const { t } = useI18n();
  const [quiz, setQuiz] = useState<DashboardIntroQuizDto | null>(initialQuiz);
  const [mode, setMode] = useState<DashboardIntroQuizMode>('mixed');
  const [round, setRound] = useState<number>(initialQuiz?.round ?? 0);
  const [loadingNext, setLoadingNext] = useState(false);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [streak, setStreak] = useState<number>(() => readStreak(currentUserId).streak);

  // Isolated quiz preview audio (never leaks title to the bottom mini-player!)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const resolvedUrlRef = useRef<Map<string, string>>(new Map());
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [noPreview, setNoPreview] = useState(false);

  useEffect(() => {
    setStreak(readStreak(currentUserId).streak);
  }, [currentUserId]);

  useEffect(() => {
    if (initialQuiz && (!quiz || quiz.dateKey !== initialQuiz.dateKey)) {
      setQuiz(initialQuiz);
      setRound(initialQuiz.round);
      setSelectedKey(null);
      setRevealed(false);
      setNoPreview(false);
    }
  }, [initialQuiz, quiz]);

  const stopQuizAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setPlaying(false);
    setProgressPct(0);
  }, []);

  useEffect(() => {
    return () => stopQuizAudio();
  }, [stopQuizAudio]);

  const handleTogglePlay = async () => {
    if (!quiz) return;
    const audio = audioRef.current;
    if (!audio) return;

    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }

    if (audio.src && audio.readyState >= 2) {
      try {
        await audio.play();
        setPlaying(true);
      } catch {
        onNotify(t('common.browserBlockedOrFailed'), true);
      }
      return;
    }

    setLoadingAudio(true);
    setNoPreview(false);
    try {
      let url = quiz.answer.previewUrl || resolvedUrlRef.current.get(quiz.answerKey) || null;
      if (!url) {
        const res = await api.getLibraryPreview({
          title: quiz.answer.title,
          artist: quiz.answer.artists[0],
          isrc: quiz.answer.isrc,
        });
        url = res.previewUrl ?? null;
        if (url) resolvedUrlRef.current.set(quiz.answerKey, url);
      }
      if (!url) {
        setNoPreview(true);
        return;
      }
      audio.src = url;
      audio.volume = 0.85;
      audio.currentTime = 0;
      await audio.play();
      setPlaying(true);
    } catch {
      setNoPreview(true);
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleChooseOption = (optionKey: string) => {
    if (!quiz || revealed) return;
    setSelectedKey(optionKey);
    setRevealed(true);
    if (optionKey === quiz.answerKey && quiz.round === 0) {
      const nextStreak = recordDailyCorrectStreak(currentUserId, quiz.dateKey);
      setStreak(nextStreak);
    }
  };

  const fetchQuizRound = async (nextRound: number, nextMode: DashboardIntroQuizMode) => {
    stopQuizAudio();
    setLoadingNext(true);
    setNoPreview(false);
    try {
      const res = await api.getDashboardIntroQuiz({
        round: nextRound,
        excludeKey: quiz?.answerKey,
        mode: nextMode,
      });
      if (res.quiz) {
        setQuiz(res.quiz);
        setRound(nextRound);
        setSelectedKey(null);
        setRevealed(false);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingNext(false);
    }
  };

  const handleNextRound = () => {
    void fetchQuizRound(round + 1, mode);
  };

  const handleSwitchMode = (nextMode: DashboardIntroQuizMode) => {
    if (nextMode === mode && !loadingNext) return;
    setMode(nextMode);
    void fetchQuizRound(round + 1, nextMode);
  };

  const handleOpenAnswerInApp = () => {
    if (!quiz) return;
    const ans = quiz.answer;
    const map = ans.platformTracks ?? { [ans.platform]: ans.trackId };
    let chosenPlatform = ans.platform;
    let chosenId = ans.trackId;
    for (const p of LAUNCH_ORDER) {
      if (map[p]) {
        chosenPlatform = p;
        chosenId = map[p]!;
        break;
      }
    }
    const links = getTrackLinks({
      platform: chosenPlatform,
      trackId: chosenId,
      title: ans.title,
      artists: ans.artists,
      album: ans.album,
    });
    if (links.appUrl) {
      window.location.href = links.appUrl;
    } else if (links.webUrl) {
      window.open(links.webUrl, '_blank', 'noopener,noreferrer');
    }
  };

  if (!quiz) return null;

  const isCorrect = revealed && selectedKey === quiz.answerKey;
  const questionType = quiz.questionType ?? 'guess_title';
  const isGuessArtist = questionType === 'guess_artist';
  const isSameArtistHard = !isGuessArtist && Boolean(quiz.sameArtistChallenge);
  const answerArtistText = quiz.answer.artists[0] || quiz.answer.artists.join(' / ');

  const modeTabs: Array<{ id: DashboardIntroQuizMode; label: string }> = [
    { id: 'mixed', label: t('home.quizModeMixed') },
    { id: 'title', label: t('home.quizModeTitle') },
    { id: 'artist', label: t('home.quizModeArtist') },
  ];

  const questionBadge = isGuessArtist
    ? t('home.quizBadgeArtist')
    : isSameArtistHard
      ? t('home.quizBadgeSameArtist')
      : t('home.quizBadgeTitle');

  const unrevealedHint = isGuessArtist
    ? t('home.quizPlayHintArtist')
    : isSameArtistHard
      ? t('home.quizPlayHintSameArtist')
      : t('home.quizPlayHintTitle');

  return (
    <section className="rounded-2xl border border-stone-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 flex flex-col justify-between overflow-hidden shadow-2xs h-full">
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-stone-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Headphones className="size-4 text-stone-500 dark:text-zinc-400 shrink-0" />
          <h3 className="text-[14px] font-semibold text-stone-900 dark:text-zinc-100 truncate">
            {t('home.quizEyebrow')}
          </h3>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300 shrink-0">
            {quiz.round === 0
              ? t('home.quizDailyTag')
              : t('home.quizBonusTag', { round: quiz.round })}
          </span>
          {streak > 0 && (
            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 shrink-0">
              {t('home.quizStreak', { count: streak })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label={t('home.quizEyebrow')}
            className="inline-flex items-center h-7 p-0.5 rounded-lg bg-stone-100/90 dark:bg-zinc-800/80 border border-stone-200/60 dark:border-zinc-700/60"
          >
            {modeTabs.map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={loadingNext}
                  onClick={() => handleSwitchMode(tab.id)}
                  className={cn(
                    'h-6 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50',
                    active
                      ? 'bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 shadow-2xs'
                      : 'text-stone-500 dark:text-zinc-400 hover:text-stone-800 dark:hover:text-zinc-200',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={loadingNext}
            onClick={handleNextRound}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium text-stone-600 dark:text-zinc-300 bg-stone-100/80 dark:bg-zinc-800/80 hover:bg-stone-200/70 dark:hover:bg-zinc-700/80 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn('size-3', loadingNext && 'animate-spin')} />
            <span>{t('home.quizNextBtn')}</span>
          </button>
        </div>
      </div>

      {/* Audio Prompt + Choices */}
      <div className="p-5 flex-1 flex flex-col gap-4">
        {/* Mystery Cover + Play Bar (exact 72px vertical lock: cover top == button top, cover bottom == status bottom) */}
        <div className="flex items-stretch gap-3.5">
          <div className="relative size-[72px] rounded-xl overflow-hidden shrink-0 ring-1 ring-stone-200/90 dark:ring-zinc-700 bg-stone-100 dark:bg-zinc-800">
            {quiz.answer.coverUrl ? (
              <img
                src={quiz.answer.coverUrl}
                alt={revealed ? quiz.answer.title : '?'}
                referrerPolicy="no-referrer"
                className={cn(
                  'size-full object-cover transition-all duration-500',
                  !revealed && 'blur-md scale-125 brightness-75',
                )}
              />
            ) : (
              <div className="size-full grid place-items-center text-stone-400">
                <Music2 className="size-5" />
              </div>
            )}
            {!revealed && (
              <span className="absolute inset-0 grid place-items-center text-white font-mono text-base font-semibold">
                ?
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 h-[72px] flex flex-col justify-between">
            <div className="h-8 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  disabled={loadingAudio}
                  onClick={() => void handleTogglePlay()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-900 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {loadingAudio ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : playing ? (
                    <Pause className="size-3.5" />
                  ) : (
                    <Play className="size-3.5 translate-x-[0.5px]" />
                  )}
                  <span>
                    {loadingAudio
                      ? t('home.quizLoadingAudio')
                      : playing
                        ? t('home.quizPauseBtn')
                        : t('home.quizPlayBtn')}
                  </span>
                </button>

                <span
                  className={cn(
                    'inline-flex items-center h-6 px-2 rounded-md text-[11px] font-medium truncate',
                    isSameArtistHard
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60'
                      : 'bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300',
                  )}
                >
                  {questionBadge}
                </span>
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="text-xs text-stone-400 dark:text-zinc-500 hover:text-stone-700 dark:hover:text-zinc-300 transition-colors cursor-pointer shrink-0"
                >
                  {t('home.quizRevealBtn')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenAnswerInApp}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                >
                  <span>{t('home.quizOpenApp')}</span>
                  <ExternalLink className="size-3" />
                </button>
              )}
            </div>

            <div className="h-1.5 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-stone-800 dark:bg-zinc-200 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="h-4 flex items-center min-w-0">
              {noPreview ? (
                <p className="text-[11.5px] leading-none text-amber-600 dark:text-amber-400 truncate">
                  {t('home.quizNoPreview')}
                </p>
              ) : revealed ? (
                <p
                  className={cn(
                    'text-[11.5px] leading-none font-medium truncate',
                    isCorrect
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-stone-600 dark:text-zinc-300',
                  )}
                >
                  {isCorrect
                    ? t('home.quizCorrectDetail', {
                        artist: answerArtistText,
                        title: quiz.answer.title,
                      })
                    : t('home.quizWrongDetail', {
                        artist: answerArtistText,
                        title: quiz.answer.title,
                      })}
                </p>
              ) : (
                <p className="text-[11.5px] leading-none text-stone-400 dark:text-zinc-500 truncate">
                  {unrevealedHint}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* 4 Multiple Choice Options (2x2 clean grid, hides spoilers before answering!) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-auto">
          {quiz.options.map((opt, idx) => {
            const isAnswer = opt.key === quiz.answerKey;
            const isPicked = opt.key === selectedKey;
            const showRight = revealed && isAnswer;
            const showWrong = revealed && isPicked && !isAnswer;
            const primaryLabel = isGuessArtist
              ? opt.primaryArtist || opt.artists[0] || opt.title
              : opt.title;
            const revealedSub = isGuessArtist
              ? isAnswer
                ? `${quiz.answer.title}${quiz.answer.releaseYear ? ` · ${quiz.answer.releaseYear}` : ''}`
                : `${opt.title}${opt.releaseYear ? ` · ${opt.releaseYear}` : ''}`
              : `${opt.artists.join(' / ')}${opt.releaseYear ? ` · ${opt.releaseYear}` : ''}`;

            return (
              <button
                key={opt.key}
                type="button"
                disabled={revealed}
                onClick={() => handleChooseOption(opt.key)}
                className={cn(
                  'min-h-[54px] rounded-xl border px-3 py-2 text-left flex items-center gap-2.5 transition-colors min-w-0',
                  !revealed &&
                    'border-stone-200/90 dark:border-zinc-800 bg-stone-50/50 dark:bg-zinc-950/40 hover:border-stone-400 dark:hover:border-zinc-600 hover:bg-stone-100/70 dark:hover:bg-zinc-800/70 cursor-pointer',
                  showRight &&
                    'border-emerald-500/70 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100',
                  showWrong &&
                    'border-rose-400/70 bg-rose-50/70 dark:bg-rose-950/35 text-rose-900 dark:text-rose-200',
                  revealed &&
                    !showRight &&
                    !showWrong &&
                    'border-stone-100 dark:border-zinc-800/60 opacity-55',
                )}
              >
                <span
                  className={cn(
                    'size-5 rounded-md text-[11px] font-mono font-semibold grid place-items-center shrink-0',
                    showRight
                      ? 'bg-emerald-600 text-white'
                      : showWrong
                        ? 'bg-rose-500 text-white'
                        : 'bg-stone-200/80 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300',
                  )}
                >
                  {showRight ? (
                    <Check className="size-3" />
                  ) : showWrong ? (
                    <X className="size-3" />
                  ) : (
                    OPTION_LETTERS[idx]
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium text-stone-900 dark:text-zinc-100 truncate">
                    {primaryLabel}
                  </div>
                  {revealed && (
                    <div className="text-[11px] text-stone-500 dark:text-zinc-400 truncate mt-0.5">
                      {revealedSub}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Isolated quiz audio element */}
      <audio
        ref={audioRef}
        preload="none"
        playsInline
        className="hidden"
        onTimeUpdate={() => {
          const audio = audioRef.current;
          if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
          setProgressPct(Math.min(100, (audio.currentTime / audio.duration) * 100));
        }}
        onEnded={() => {
          setPlaying(false);
          setProgressPct(0);
        }}
        onError={() => {
          setPlaying(false);
          setNoPreview(true);
        }}
      />
    </section>
  );
}
