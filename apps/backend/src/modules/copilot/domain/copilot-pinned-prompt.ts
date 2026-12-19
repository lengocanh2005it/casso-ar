// Matches the varchar(500) column: a longer prompt would fail at the database
// instead of telling the user what is wrong.
export const MAX_PINNED_PROMPT_LENGTH = 500;

export interface CopilotPinnedPromptProps {
  id: string;
  organizationId: string;
  userId: string;
  content: string;
  createdAt: Date;
}

export interface NewCopilotPinnedPromptProps {
  organizationId: string;
  userId: string;
  content: string;
  id?: string;
  createdAt?: Date;
}

export class CopilotPinnedPrompt {
  readonly id: string;
  readonly organizationId: string;
  readonly userId: string;
  readonly content: string;
  readonly createdAt: Date;

  private constructor(props: CopilotPinnedPromptProps) {
    this.id = props.id;
    this.organizationId = props.organizationId;
    this.userId = props.userId;
    this.content = props.content;
    this.createdAt = props.createdAt;
  }

  static create(props: NewCopilotPinnedPromptProps): CopilotPinnedPrompt {
    const content = props.content.trim();
    if (!content) {
      throw new Error('Câu hỏi ghim không được để trống.');
    }
    if (content.length > MAX_PINNED_PROMPT_LENGTH) {
      throw new Error(
        `Câu hỏi ghim không được dài quá ${MAX_PINNED_PROMPT_LENGTH} ký tự.`,
      );
    }
    return new CopilotPinnedPrompt({
      id: props.id ?? crypto.randomUUID(),
      organizationId: props.organizationId,
      userId: props.userId,
      content,
      createdAt: props.createdAt ?? new Date(),
    });
  }
}
