import type { CopilotInsightPrompt, CopilotMessage } from '../types';
import { CopilotEntityLinks } from './copilot-entity-links';
import { CopilotInsightCards } from './copilot-insight-cards';
import { CopilotMemoryNotice } from './copilot-memory-notice';
import { CopilotMessageBubble } from './copilot-message-bubble';
import { CopilotSuggestionChips } from './copilot-suggestion-chips';
import { EmailDraftPreview } from './email-draft-preview';
import { GuidedEventTimeline } from './guided-event-timeline';

export function MessageList({
  messages,
  streamingContent,
  isWaitingForResponse = false,
  isSending = false,
  onPromptSelect,
  promptsDisabled = false,
  canSendManual = false,
  onSuggestionSelect,
}: {
  messages: CopilotMessage[];
  streamingContent?: string;
  isWaitingForResponse?: boolean;
  isSending?: boolean;
  onPromptSelect?: (prompt: CopilotInsightPrompt) => void;
  promptsDisabled?: boolean;
  canSendManual?: boolean;
  onSuggestionSelect?: (suggestion: string) => void;
}) {
  // Suggestions belong to the newest answer only: they vanish as soon as the
  // next turn starts instead of lingering under an old bubble.
  const lastAssistantId = isSending
    ? undefined
    : messages.filter((message) => message.role === 'ASSISTANT').at(-1)?.id;
  return (
    <>
      {/* The single live region for the chat: aria-busy stops partial
          streaming text from being announced token by token. The waiting
          status lives in the page: this list only mounts once a question
          exists, so a status here would arrive with its text already inside. */}
      <div
        aria-busy={isSending}
        aria-label="Cuộc trò chuyện Copilot"
        aria-live="polite"
        className="space-y-3"
        role="log"
      >
        {messages.map((message) => (
          <div
            key={message.id}
            className="motion-safe:animate-fade-up motion-reduce:animate-none space-y-2"
          >
            {message.role !== 'GUIDED' && (
              <CopilotMessageBubble
                message={message}
                hasStructuredOverdueCard={
                  message.role === 'ASSISTANT' &&
                  Array.isArray(message.insightCards) &&
                  message.insightCards.some((card) => card?.kind === 'OVERDUE')
                }
              />
            )}
            {message.role === 'GUIDED' && message.guidedEvent && (
              <GuidedEventTimeline events={[message.guidedEvent]} />
            )}
            {message.role === 'ASSISTANT' &&
              message.memoryChanges?.map((change) => (
                <CopilotMemoryNotice key={change.memoryId} change={change} />
              ))}
            {message.role === 'ASSISTANT' && message.insightCards && (
              <CopilotInsightCards
                cards={message.insightCards}
                onPromptSelect={onPromptSelect}
                promptsDisabled={promptsDisabled}
                canSendManual={canSendManual}
              />
            )}
            {message.role === 'ASSISTANT' && message.references && (
              <CopilotEntityLinks references={message.references} />
            )}
            {message.id === lastAssistantId &&
              message.suggestions &&
              onSuggestionSelect && (
                <CopilotSuggestionChips
                  suggestions={message.suggestions}
                  onSelect={onSuggestionSelect}
                />
              )}
            {message.drafts?.map((draft) => (
              <EmailDraftPreview
                key={draft.draftId}
                subject={draft.subject}
                recipientEmail={draft.recipientEmail}
                bodyHtml={draft.bodyHtml}
              />
            ))}
          </div>
        ))}
        {isWaitingForResponse && !streamingContent && (
          <div className="motion-safe:animate-fade-up motion-reduce:animate-none">
            <CopilotMessageBubble
              message={{ role: 'ASSISTANT', content: '' }}
              isWaitingForResponse
            />
          </div>
        )}
        {streamingContent && (
          <div className="motion-safe:animate-fade-up motion-reduce:animate-none">
            <CopilotMessageBubble
              message={{ role: 'ASSISTANT', content: streamingContent }}
              isStreaming
            />
          </div>
        )}
      </div>
    </>
  );
}
