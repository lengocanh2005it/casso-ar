import {
  DraftLanguage,
  DraftTone,
  Permission,
  PlanId,
} from '@casso-ar/shared-types';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bot,
  CircleAlert,
  LoaderCircle,
  Lock,
  Mail,
  PanelLeftOpen,
  Pin,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeading } from '@/components/layout/page-heading';
import { TooltipLabel } from '@/components/shared/tooltip-label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Sheet, SheetClose, SheetContent } from '@/components/ui/sheet';
import { StatusSurface } from '@/components/ui/status-surface';
import { useAuth } from '@/contexts/auth-context';
import { hasPlanAccess } from '@/lib/plan-access';
import { hasPermission } from '@/lib/rbac';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { cn } from '@/lib/utils';
import { useCopilotUsage } from '../api/copilot-api';
import { useCopilotChat } from '../api/use-copilot';
import { useCopilotAttentionCards } from '../api/use-copilot-attention-cards';
import { useCopilotConversations } from '../api/use-copilot-conversations';
import {
  useCopilotSettings,
  usePinnedPrompts,
  usePinPrompt,
  useUnpinPrompt,
} from '../api/use-copilot-settings';
import { BatchPendingActionCard } from '../components/batch-pending-action-card';
import { CopilotHistorySidebar } from '../components/copilot-history-sidebar';
import { CopilotWelcomeState } from '../components/copilot-welcome-state';
import { DraftsList } from '../components/drafts-list';
import { GuidedReminderFlow } from '../components/guided-reminder-flow';
import { MessageList } from '../components/message-list';
import { PendingActionCard } from '../components/pending-action-card';
import { UsageIndicator } from '../components/usage-indicator';
import type { CopilotInsightPrompt, OrganizationDefaultField } from '../types';
import {
  DRAFT_CHOICE_DEFAULT_VALUE,
  DRAFT_LANGUAGE_OPTIONS,
  DRAFT_TONE_OPTIONS,
} from '../types';

// How close to the newest message still counts as "reading at the bottom".
const STICK_TO_BOTTOM_THRESHOLD_PX = 80;
// A smooth scroll that never emits scroll events (already at the bottom, or a
// browser without scrollend) must not swallow the reader's next scroll.
const PROGRAMMATIC_SCROLL_FALLBACK_MS = 150;

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function CopilotPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [draft, setDraft] = useState('');
  // undefined = follow the organization default; null = explicit "no choice"
  // for this turn. A turn consumes the override, so the next one starts from
  // the organization default again.
  const [toneOverride, setToneOverride] = useState<
    DraftTone | null | undefined
  >(undefined);
  const [languageOverride, setLanguageOverride] = useState<
    DraftLanguage | null | undefined
  >(undefined);
  // Lifted here (not inside the sidebar) so a closed drawer reopens on the
  // same keyword instead of dropping it.
  const [conversationSearch, setConversationSearch] = useState('');
  const debouncedConversationSearch = useDebouncedValue(
    conversationSearch,
    250,
  );
  const [activeDrawer, setActiveDrawer] = useState<'history' | 'drafts' | null>(
    null,
  );
  const [guidedFlowOpen, setGuidedFlowOpen] = useState(false);
  const gateRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const previousMessageCountRef = useRef(0);
  const hasRunInitialScrollRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollTimerRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  // The first render after a switch is loaded history, never a new message.
  const loadingHistoryRef = useRef(false);
  const canSendManual = user
    ? hasPermission(user.role, Permission.REMINDER_SEND_MANUAL)
    : false;
  const hasCopilotAccess = Boolean(
    user && hasPlanAccess(user.subscriptionPlan, PlanId.STARTER),
  );
  const canUpgrade = user
    ? hasPermission(user.role, Permission.SUBSCRIPTION_MANAGE)
    : false;

  useEffect(() => {
    if (hasCopilotAccess) return;

    const previousActiveElement =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    gateRef.current?.focus();

    return () => previousActiveElement?.focus();
  }, [hasCopilotAccess]);

  useEffect(() => {
    if (!hasCopilotAccess) {
      setActiveDrawer(null);
    }
  }, [hasCopilotAccess]);

  // The gate claims aria-modal, so Tab must cycle inside it instead of
  // escaping to the app chrome behind the inert workspace.
  function trapGateTab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const focusables = Array.from(
      gateRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables.at(-1);
    if (event.shiftKey) {
      if (
        document.activeElement === gateRef.current ||
        document.activeElement === first
      ) {
        event.preventDefault();
        last?.focus();
      }
    } else if (
      document.activeElement === gateRef.current ||
      document.activeElement === last
    ) {
      event.preventDefault();
      first?.focus();
    }
  }

  const {
    conversations,
    activeConversationId,
    isLoading: isLoadingConversations,
    isLoadingMore: isLoadingMoreConversations,
    hasMore: hasMoreConversations,
    refresh: refreshConversations,
    loadMore: loadMoreConversations,
    startNewConversation,
    selectConversation,
  } = useCopilotConversations(debouncedConversationSearch);

  const {
    messages,
    pendingAction,
    pendingActionNotice,
    isSending,
    isTurnRunning,
    turnAction,
    continueTurn,
    isWaitingForResponse,
    streamingContent,
    send,
    stop,
    confirm,
    cancel,
    batchPendingActions,
    batchBusy,
    batchItemErrors,
    confirmBatchPendingActions,
    cancelBatchPendingActions,
    applyTurnResult,
    isActiveConversation,
    busy,
    busyAction,
    blockedByPendingAction,
    isLoadingHistory,
    quotaExceededMessage,
    turnFailure,
  } = useCopilotChat(canSendManual, activeConversationId, {
    onTurnComplete: () => {
      void refreshConversations();
      void queryClient.invalidateQueries({ queryKey: ['copilot-usage'] });
    },
  });

  // Gate on the known usage up front: waiting for the server to reject the
  // turn lets users type and send into a dead end. The server message still
  // wins when it arrives (e.g. the plan limit changed mid-session).
  const { data: usage } = useCopilotUsage();
  // The composer starts from the organization's defaults; an override chosen
  // in the popover applies to the current turn only.
  const { data: orgSettings } = useCopilotSettings();
  const { data: pinnedPromptsPage } = usePinnedPrompts(hasCopilotAccess);
  const pinPrompt = usePinPrompt();
  const unpinPrompt = useUnpinPrompt();
  const draftTone =
    toneOverride !== undefined
      ? toneOverride
      : (orgSettings?.defaultTone ?? null);
  const draftLanguage =
    languageOverride !== undefined
      ? languageOverride
      : (orgSettings?.defaultLanguage ?? null);
  const organizationDefaultFields: OrganizationDefaultField[] = [];
  if (toneOverride === undefined && draftTone) {
    organizationDefaultFields.push('tone');
  }
  if (languageOverride === undefined && draftLanguage) {
    organizationDefaultFields.push('language');
  }
  const { sources: attentionSources } = useCopilotAttentionCards({
    enabled: hasCopilotAccess,
    canViewExceptions: user
      ? hasPermission(user.role, Permission.PAYMENT_ALLOCATE)
      : false,
  });
  const quotaExhausted =
    !!usage && usage.turnsLimit > 0 && usage.turnsUsed >= usage.turnsLimit;
  const quotaBlocked = quotaExhausted || !!quotaExceededMessage;

  // Shared by the composer and the welcome suggestions: a question the server
  // rejected comes back only into the conversation it was asked in, and only
  // when nothing was typed there meanwhile.
  function submitQuestion(content: string) {
    if (quotaBlocked) return;
    // Sending is an explicit request to see the answer, unlike an incoming
    // delta: follow it even when the reader had scrolled up.
    stickToBottomRef.current = true;
    const sendConversationId = activeConversationId;
    void send(content, {
      tone: draftTone,
      language: draftLanguage,
      organizationDefaultFields,
    }).then((accepted) => {
      if (accepted || !isActiveConversation(sendConversationId)) return;
      setDraft((current) => (current ? current : content));
    });
  }

  // Welcome attention cards only fill the composer: opening Copilot must
  // never spend an AI turn, and the user reviews before sending.
  const composerBlocked =
    isSending || isLoadingHistory || blockedByPendingAction || quotaBlocked;

  function fillComposer(text: string) {
    if (composerBlocked) return;
    setDraft(text);
    composerRef.current?.focus();
  }

  function selectInsightPrompt(prompt: CopilotInsightPrompt) {
    if (composerBlocked) return;
    if (prompt.intent === 'EXPLAIN') {
      submitQuestion(prompt.prompt);
      return;
    }
    setDraft((current) =>
      current.trim() ? `${current} ${prompt.prompt}` : prompt.prompt,
    );
    composerRef.current?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || isSending || blockedByPendingAction || quotaBlocked) {
      return;
    }
    setDraft('');
    submitQuestion(content);
    // The override belongs to the turn that just left: the next turn starts
    // from the organization default again.
    setToneOverride(undefined);
    setLanguageOverride(undefined);
  }

  // A finished turn disables nothing, but the Stop button unmounting used to
  // dump focus on <body>; hand it back only when the user has not moved it.
  const wasSendingRef = useRef(false);
  useEffect(() => {
    const wasSending = wasSendingRef.current;
    wasSendingRef.current = isSending;
    if (!wasSending || isSending || blockedByPendingAction) return;
    // Pulling focus up on a phone reopens the keyboard over the answer.
    if (!window.matchMedia('(pointer: fine)').matches) return;

    const active = document.activeElement;
    if (
      active === document.body ||
      active === composerRef.current ||
      (active instanceof HTMLElement &&
        active.getAttribute('aria-hidden') === 'true')
    ) {
      composerRef.current?.focus();
    }
  }, [isSending, blockedByPendingAction]);

  function isNearBottom(container: HTMLElement) {
    return (
      container.scrollHeight - container.scrollTop - container.clientHeight <
      STICK_TO_BOTTOM_THRESHOLD_PX
    );
  }

  function endProgrammaticScroll() {
    if (programmaticScrollTimerRef.current !== null) {
      clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }
    if (!programmaticScrollRef.current) return;
    programmaticScrollRef.current = false;
    // No scroll event is guaranteed once the animation is done: re-read the
    // real position so the next delta follows the reader, not the old anchor.
    if (scrollRef.current) {
      stickToBottomRef.current = isNearBottom(scrollRef.current);
      lastScrollTopRef.current = scrollRef.current.scrollTop;
    }
  }

  // A smooth scroll's own events are ignored until it settles.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the listener only touches refs, so one mount-time registration is enough
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    container.addEventListener('scroll', updateStickToBottom);
    container.addEventListener('scrollend', endProgrammaticScroll);
    return () => {
      container.removeEventListener('scroll', updateStickToBottom);
      container.removeEventListener('scrollend', endProgrammaticScroll);
      if (programmaticScrollTimerRef.current !== null) {
        clearTimeout(programmaticScrollTimerRef.current);
        programmaticScrollTimerRef.current = null;
      }
    };
  }, []);

  // A switched-to conversation opens at its newest message.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetting on the conversation change is the whole point
  useEffect(() => {
    stickToBottomRef.current = true;
    loadingHistoryRef.current = true;
  }, [activeConversationId]);

  function updateStickToBottom() {
    const container = scrollRef.current;
    if (!container) return;
    // Anchor against the previous event, not the position the animation
    // started from: mid-animation progress is always downward, so an upward
    // move is only visible against the last event the page itself saw.
    const previous = lastScrollTopRef.current;
    lastScrollTopRef.current = container.scrollTop;
    // Our own smooth scroll only ever moves down. Anything that moves back up
    // is the reader taking over mid-animation, so the flag flips again.
    if (programmaticScrollRef.current && container.scrollTop >= previous) {
      return;
    }
    programmaticScrollRef.current = false;
    stickToBottomRef.current = isNearBottom(container);
  }

  // Stick to the bottom only while the user is already there: scrolling up to
  // re-read must not be yanked back by the next streaming token. The empty
  // welcome state is not a conversation tail, so only its first render may
  // settle the scroll; later resizes must not yank it to the bottom.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run whenever new content can grow the list
  useEffect(() => {
    const isEmptyConversation = messages.length === 0 && !streamingContent;
    if (isEmptyConversation && hasRunInitialScrollRef.current) return;
    hasRunInitialScrollRef.current = true;
    const container = scrollRef.current;
    if (!container) return;
    const addedCount = messages.length - previousMessageCountRef.current;
    previousMessageCountRef.current = messages.length;
    const loadedHistory = loadingHistoryRef.current;
    if (addedCount > 0) loadingHistoryRef.current = false;
    // Reader movement is tracked by the native scroll listener. This effect
    // must not measure post-render geometry, because content growth alone
    // makes a bottom-anchored reader look far from the bottom.
    if (!stickToBottomRef.current) return;
    // Only a single appended message animates; a bulk history load (a
    // conversation switch) and streaming deltas land instantly so a long
    // animation cannot flip the stick flag on its way down.
    const smooth =
      addedCount === 1 && !loadedHistory && !prefersReducedMotion();
    // Already at the bottom: scrollTo is a no-op, so a latched flag would only
    // swallow the reader's next scroll.
    const willMove =
      container.scrollTop < container.scrollHeight - container.clientHeight;
    if (smooth && willMove) {
      programmaticScrollRef.current = true;
      if (programmaticScrollTimerRef.current !== null) {
        clearTimeout(programmaticScrollTimerRef.current);
      }
      // Chrome fires scrollend, and a real smooth scroll often outlives any
      // fixed timeout: the timer is only a fallback for browsers without it.
      if (!('onscrollend' in window)) {
        programmaticScrollTimerRef.current = setTimeout(
          endProgrammaticScroll,
          PROGRAMMATIC_SCROLL_FALLBACK_MS,
        );
      }
    }
    lastScrollTopRef.current = container.scrollTop;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, [messages, streamingContent, isSending, pendingAction, turnFailure]);

  const isEmptyConversation = messages.length === 0 && !streamingContent;
  const historySidebar = (
    <CopilotHistorySidebar
      conversations={conversations}
      activeConversationId={activeConversationId}
      isLoading={isLoadingConversations}
      hasMore={hasMoreConversations}
      isLoadingMore={isLoadingMoreConversations}
      onLoadMore={() => void loadMoreConversations()}
      onSelect={(id) => {
        selectConversation(id);
        setActiveDrawer(null);
      }}
      onNewChat={() => {
        startNewConversation();
        setActiveDrawer(null);
      }}
      onClose={() => setActiveDrawer(null)}
      search={conversationSearch}
      onSearchChange={setConversationSearch}
      pinnedPrompts={pinnedPromptsPage?.items ?? []}
      onPinnedSelect={(content) => {
        fillComposer(content);
        setActiveDrawer(null);
      }}
      onUnpin={(id) => unpinPrompt.mutate(id)}
    />
  );
  const draftsPanel = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border bg-muted/20 px-4 py-3">
        <span className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          Bản nháp email
        </span>
        <TooltipLabel label="Đóng bản nháp email">
          <SheetClose
            aria-label="Đóng bản nháp email"
            className="inline-flex size-9 items-center justify-center rounded-md text-foreground/80 transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <X aria-hidden="true" className="size-4" />
          </SheetClose>
        </TooltipLabel>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto bg-muted/10 p-3 sm:p-4">
        <div className="mx-auto w-full max-w-xl">
          <p className="mb-3 text-xs leading-5 text-muted-foreground">
            Xem lại nội dung trước khi gửi email nhắc thanh toán.
          </p>
          <DraftsList canSendManual={canSendManual} />
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative h-full overflow-hidden">
      <div
        aria-hidden={!hasCopilotAccess}
        className={cn(
          'flex h-full flex-col gap-4',
          !hasCopilotAccess && 'pointer-events-none select-none blur-sm',
        )}
        inert={!hasCopilotAccess ? true : undefined}
      >
        <PageHeading
          eyebrow="TRỢ LÝ THU HỒI"
          title="Copilot"
          description={
            /* At short heights and on phones the fixed chrome above the
               workspace pushes the composer below the fold with no way to
               scroll to it — the exact-height shell clips instead. Drop the
               description on small screens so the composer stays reachable;
               it returns at normal widths and heights. */
            <span className="max-sm:hidden [@media(max-height:430px)]:hidden">
              Tra cứu công nợ và soạn email nhắc thanh toán.
            </span>
          }
          icon={Bot}
          tone="ai"
          // A landscape phone has no room for a title above a chat; it stays
          // for screen readers.
          className="[@media(max-height:430px)]:sr-only"
          actions={
            <span className="max-sm:hidden [@media(max-height:430px)]:hidden">
              <UsageIndicator />
            </span>
          }
        />
        <section
          aria-label="Không gian làm việc Copilot"
          // Same 768px column as the messages and composer inside it: on a
          // wide screen the chat used to sit centered in a full-width frame
          // with large empty margins on both sides.
          className="mx-auto flex min-h-0 w-full max-w-3xl min-w-0 flex-1 overflow-hidden rounded-2xl border border-border bg-card"
        >
          {hasCopilotAccess && (
            <Sheet
              open={activeDrawer === 'history'}
              onOpenChange={(open) => !open && setActiveDrawer(null)}
            >
              <SheetContent
                side="left"
                accessibleTitle="Lịch sử trò chuyện"
                accessibleDescription="Danh sách cuộc trò chuyện Copilot."
                className="w-[min(90vw,24rem)] max-w-none p-0"
              >
                {historySidebar}
              </SheetContent>
            </Sheet>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {/* Always mounted, outside the aria-busy log: a status that only
                appears with the first question would be missed by a screen
                reader that is already listening. */}
            <span className="sr-only" role="status">
              {isTurnRunning
                ? 'Đang xử lý…'
                : isWaitingForResponse
                  ? 'Copilot đang trả lời…'
                  : ''}
            </span>
            <div
              role="toolbar"
              aria-label="Lịch sử và bản nháp"
              className="flex min-h-12 flex-wrap items-center gap-2 px-3 py-2"
            >
              <TooltipLabel label="Mở lịch sử trò chuyện">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveDrawer('history')}
                  aria-label="Mở lịch sử trò chuyện"
                  className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-0"
                >
                  <PanelLeftOpen aria-hidden="true" className="size-4" />
                </Button>
              </TooltipLabel>
              <TooltipLabel label="Mở bản nháp email">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveDrawer('drafts')}
                  aria-label="Mở bản nháp email"
                  className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-0"
                >
                  <Mail aria-hidden="true" className="size-4" />
                </Button>
              </TooltipLabel>
              {canSendManual && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setGuidedFlowOpen(true)}
                >
                  <Sparkles aria-hidden="true" className="size-4 shrink-0" />
                  Soạn nhắc thanh toán
                </Button>
              )}
            </div>

            {/* The welcome state carries its own padding, so the scroll
                container skips its own to leave room for it. */}
            <div
              ref={scrollRef}
              data-testid="copilot-scroll"
              className={
                /* The chat column is capped on wide screens: a full 1600px
                   answer is an unreadable one-line-per-sentence paragraph. */
                isEmptyConversation
                  ? 'mx-auto flex w-full min-h-0 max-w-3xl flex-1 flex-col scroll-py-2 overflow-y-auto'
                  : 'mx-auto flex w-full min-h-0 max-w-3xl flex-1 flex-col gap-3 scroll-py-2 overflow-y-auto p-5'
              }
            >
              {isLoadingHistory ? (
                <div className="flex flex-1 items-center justify-center">
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-6 animate-spin text-muted-foreground"
                  />
                </div>
              ) : isEmptyConversation ? (
                guidedFlowOpen ? (
                  <GuidedReminderFlow
                    conversationId={activeConversationId}
                    defaultTone={draftTone}
                    defaultLanguage={draftLanguage}
                    organizationDefaultFields={organizationDefaultFields}
                    onCancel={() => setGuidedFlowOpen(false)}
                    onExit={() => setGuidedFlowOpen(false)}
                    onComplete={(result) => {
                      applyTurnResult(result);
                      setGuidedFlowOpen(false);
                    }}
                  />
                ) : (
                  <CopilotWelcomeState
                    sources={attentionSources}
                    cardsDisabled={quotaBlocked}
                    onSuggestionClick={fillComposer}
                  />
                )
              ) : (
                <MessageList
                  messages={messages}
                  streamingContent={streamingContent}
                  isWaitingForResponse={isWaitingForResponse}
                  isSending={isSending}
                  onPromptSelect={selectInsightPrompt}
                  onSuggestionSelect={fillComposer}
                  promptsDisabled={
                    isSending ||
                    isLoadingHistory ||
                    blockedByPendingAction ||
                    quotaBlocked
                  }
                  canSendManual={canSendManual}
                />
              )}
              {!isEmptyConversation && guidedFlowOpen && (
                <GuidedReminderFlow
                  conversationId={activeConversationId}
                  defaultTone={draftTone}
                  defaultLanguage={draftLanguage}
                  organizationDefaultFields={organizationDefaultFields}
                  onCancel={() => setGuidedFlowOpen(false)}
                  onExit={() => setGuidedFlowOpen(false)}
                  onComplete={(result) => {
                    applyTurnResult(result);
                    setGuidedFlowOpen(false);
                  }}
                />
              )}
              {pendingAction && canSendManual && (
                <PendingActionCard
                  action={pendingAction}
                  busy={busy}
                  busyAction={busyAction}
                  onConfirm={() => void confirm()}
                  onCancel={() => void cancel()}
                />
              )}
              {pendingActionNotice &&
                !pendingAction &&
                batchPendingActions.length === 0 && (
                  <StatusSurface
                    tone="warning"
                    role="status"
                    className="flex items-center gap-2 text-xs"
                  >
                    <CircleAlert
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                    <span>{pendingActionNotice}</span>
                  </StatusSurface>
                )}
              {/* The status above announces it; this line is for the eyes. */}
              {isTurnRunning && (
                <p
                  aria-hidden="true"
                  className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground"
                >
                  <LoaderCircle className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
                  Đang xử lý…
                </p>
              )}
              {turnFailure && (
                <StatusSurface
                  tone="danger"
                  role="alert"
                  className="flex shrink-0 flex-wrap items-center gap-2 text-xs"
                >
                  <CircleAlert
                    aria-hidden="true"
                    className="size-3.5 shrink-0"
                  />
                  {/* The basis makes the button wrap under the text on a
                      phone instead of squeezing it into a column. */}
                  <span className="min-w-0 flex-1 basis-52">
                    {turnFailure.message}
                  </span>
                  {turnAction && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={continueTurn}
                      className="ml-auto min-h-11 text-foreground sm:min-h-9"
                    >
                      {turnAction === 'rerun' ? 'Chạy lại' : 'Tiếp tục'}
                    </Button>
                  )}
                </StatusSurface>
              )}
              {batchPendingActions.length > 0 && canSendManual && (
                <BatchPendingActionCard
                  items={batchPendingActions.map((action) => ({
                    action,
                    draft: messages
                      .flatMap((message) => message.drafts ?? [])
                      .find(
                        (draft) => draft.draftId === action.payload.draftId,
                      ),
                  }))}
                  busy={batchBusy}
                  errors={batchItemErrors}
                  onConfirm={(actionIds) =>
                    void confirmBatchPendingActions(actionIds)
                  }
                  onCancelRemaining={() => void cancelBatchPendingActions()}
                />
              )}
            </div>
            {(quotaExceededMessage || quotaExhausted) && (
              <StatusSurface
                tone="danger"
                role="alert"
                className="mx-3 mb-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs"
              >
                <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                <span>
                  {quotaExceededMessage ??
                    'Đã đạt giới hạn lượt Copilot trong tháng này.'}
                  {!canUpgrade && ' Liên hệ quản trị viên để nâng cấp gói.'}
                </span>
              </StatusSurface>
            )}
            <form
              onSubmit={onSubmit}
              data-testid="copilot-composer"
              className="mx-auto mb-3 mt-3 flex w-[calc(100%-1.5rem)] max-w-3xl items-center gap-2 rounded-2xl border border-border bg-card p-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] transition-[border-color,box-shadow] duration-150 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
            >
              {canSendManual && (
                <Popover>
                  <TooltipLabel label="Tùy chọn nháp">
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label="Tùy chọn nháp"
                        className="min-h-11 min-w-11 shrink-0 sm:min-h-9 sm:min-w-0"
                      >
                        <SlidersHorizontal
                          aria-hidden="true"
                          className="size-4"
                        />
                      </Button>
                    </PopoverTrigger>
                  </TooltipLabel>
                  <PopoverContent align="start" className="w-56 space-y-3 p-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="composer-tone-select">
                        Giọng điệu nháp
                      </Label>
                      <Select
                        value={draftTone ?? DRAFT_CHOICE_DEFAULT_VALUE}
                        onValueChange={(value) =>
                          setToneOverride(
                            DRAFT_TONE_OPTIONS.find(
                              (option) =>
                                (option.value ?? DRAFT_CHOICE_DEFAULT_VALUE) ===
                                value,
                            )?.value ?? null,
                          )
                        }
                      >
                        <SelectTrigger
                          id="composer-tone-select"
                          aria-label="Giọng điệu nháp"
                          size="sm"
                          className="w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DRAFT_TONE_OPTIONS.map((option) => (
                            <SelectItem
                              key={option.label}
                              value={option.value ?? DRAFT_CHOICE_DEFAULT_VALUE}
                            >
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="composer-language-select">
                        Ngôn ngữ nháp
                      </Label>
                      <Select
                        value={draftLanguage ?? DRAFT_CHOICE_DEFAULT_VALUE}
                        onValueChange={(value) =>
                          setLanguageOverride(
                            DRAFT_LANGUAGE_OPTIONS.find(
                              (option) =>
                                (option.value ?? DRAFT_CHOICE_DEFAULT_VALUE) ===
                                value,
                            )?.value ?? null,
                          )
                        }
                      >
                        <SelectTrigger
                          id="composer-language-select"
                          aria-label="Ngôn ngữ nháp"
                          size="sm"
                          className="w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DRAFT_LANGUAGE_OPTIONS.map((option) => (
                            <SelectItem
                              key={option.label}
                              value={option.value ?? DRAFT_CHOICE_DEFAULT_VALUE}
                            >
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </PopoverContent>
                </Popover>
              )}
              <TooltipLabel label="Ghim câu hỏi đang viết">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Ghim câu hỏi đang viết"
                  disabled={!draft.trim() || pinPrompt.isPending}
                  onClick={() => {
                    const content = draft.trim();
                    if (!content) return;
                    pinPrompt.mutate(content);
                  }}
                  className="min-h-11 min-w-11 shrink-0 sm:min-h-9 sm:min-w-0"
                >
                  <Pin aria-hidden="true" className="size-4" />
                </Button>
              </TooltipLabel>
              <Input
                ref={composerRef}
                name="question"
                autoComplete="off"
                aria-label="Nhập câu hỏi"
                placeholder={
                  blockedByPendingAction
                    ? 'Xác nhận hoặc hủy email đang chờ để tiếp tục…'
                    : 'Hỏi về công nợ…'
                }
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="min-w-0 flex-1 border-0 bg-transparent shadow-none dark:bg-transparent"
                disabled={blockedByPendingAction || quotaBlocked}
              />
              <div className="relative min-h-9 min-w-20 shrink-0 max-md:min-h-11">
                <Button
                  type="submit"
                  disabled={
                    isSending ||
                    blockedByPendingAction ||
                    quotaBlocked ||
                    !draft.trim()
                  }
                  aria-hidden={isSending}
                  tabIndex={isSending ? -1 : 0}
                  className={cn(
                    'absolute inset-0 w-full transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none',
                    isSending
                      ? 'pointer-events-none translate-y-1 opacity-0 disabled:opacity-0'
                      : 'translate-y-0 opacity-100',
                  )}
                >
                  Gửi
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={stop}
                  disabled={!isSending}
                  aria-hidden={!isSending}
                  tabIndex={isSending ? 0 : -1}
                  className={cn(
                    'absolute inset-0 w-full transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none',
                    isSending
                      ? 'translate-y-0 opacity-100'
                      : 'pointer-events-none translate-y-1 opacity-0 disabled:opacity-0',
                  )}
                >
                  <Square aria-hidden="true" className="size-4" />
                  Dừng
                </Button>
              </div>
            </form>
          </div>

          {hasCopilotAccess && (
            <Sheet
              open={activeDrawer === 'drafts'}
              onOpenChange={(open) => !open && setActiveDrawer(null)}
            >
              <SheetContent
                side="right"
                accessibleTitle="Bản nháp email"
                accessibleDescription="Danh sách email nhắc thanh toán đã soạn."
                className="w-[min(92vw,32rem)] max-w-none p-0"
              >
                {draftsPanel}
              </SheetContent>
            </Sheet>
          )}
        </section>
      </div>

      {!hasCopilotAccess && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-background/60 p-4">
          <div
            aria-describedby="copilot-gate-description"
            aria-labelledby="copilot-gate-title"
            aria-modal="true"
            className="w-full max-w-md rounded-xl border bg-card p-6 text-center"
            onKeyDown={trapGateTab}
            ref={gateRef}
            role="dialog"
            tabIndex={-1}
          >
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted">
              <Lock aria-hidden="true" className="size-6 text-primary" />
            </div>
            <h2
              className="mt-4 text-lg font-semibold text-foreground"
              id="copilot-gate-title"
            >
              Copilot đang bị khóa
            </h2>
            <p
              className="mt-2 text-sm text-muted-foreground"
              id="copilot-gate-description"
            >
              Bạn cần gói Khởi đầu trở lên để dùng Copilot.
            </p>
            {canUpgrade ? (
              <Button
                className="mt-5 gap-2"
                onClick={() => navigate('/settings?tab=billing')}
              >
                <Sparkles aria-hidden="true" className="size-4" />
                Nâng cấp gói
              </Button>
            ) : (
              <p className="mt-5 text-sm font-medium text-foreground">
                Liên hệ quản trị viên để nâng cấp gói.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
