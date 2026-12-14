import type { CopilotInsightPrompt, CopilotMessage } from '../types';
import { CopilotInsightCards } from './copilot-insight-cards';
import { CopilotMessageBubble } from './copilot-message-bubble';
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
}: {
  messages: CopilotMessage[];
  streamingContent?: string;
  isWaitingForResponse?: boolean;
  isSending?: boolean;
  onPromptSelect?: (prompt: CopilotInsightPrompt) => void;
  promptsDisabled?: boolean;
  canSendManual?: boolean;
}) {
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
            {message.role === 'ASSISTANT' && message.insightCards && (
              <CopilotInsightCards
                cards={message.insightCards}
                onPromptSelect={onPromptSelect}
                promptsDisabled={promptsDisabled}
                canSendManual={canSendManual}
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
