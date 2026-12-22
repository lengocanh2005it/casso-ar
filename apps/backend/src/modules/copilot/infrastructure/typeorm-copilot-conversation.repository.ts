import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, FindOptionsWhere } from 'typeorm';
import { ILike, Repository } from 'typeorm';
import { toLikePattern } from '../../../common/database/like-pattern';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type {
  ConversationSummaryData,
  CopilotContextCursor,
  CopilotConversation,
  CopilotConversationContextState,
  CopilotConversationSummary,
  CopilotMessageRecord,
  ICopilotConversationRepository,
} from '../application/conversation-repository.port';
import { CopilotConversationOrmEntity } from './copilot-conversation.orm-entity';
import { CopilotMessageOrmEntity } from './copilot-message.orm-entity';

function toConversation(
  row: CopilotConversationOrmEntity,
): CopilotConversation {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    customerId: row.customerId,
    title: row.title,
    createdAt: row.createdAt,
  };
}

function toMessage(row: CopilotMessageOrmEntity): CopilotMessageRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    conversationId: row.conversationId,
    role: row.role,
    content: row.content,
    toolCalls: row.toolCalls,
    guidedEvent: row.guidedEvent ?? null,
    createdAt: row.createdAt,
    isPartial: row.isPartial,
  };
}

const MESSAGE_SELECT = {
  id: true,
  organizationId: true,
  conversationId: true,
  role: true,
  content: true,
  toolCalls: true,
  guidedEvent: true,
  createdAt: true,
  isPartial: true,
} as const;

const CURSOR_AFTER_PREDICATE =
  '(message.createdAt > :cursorCreatedAt OR (message.createdAt = :cursorCreatedAt AND message.id > :cursorId))';
const CURSOR_BEFORE_PREDICATE =
  '(message.createdAt < :beforeCreatedAt OR (message.createdAt = :beforeCreatedAt AND message.id < :beforeId))';

@Injectable()
export class TypeOrmCopilotConversationRepository
  extends BaseRepository<CopilotConversationOrmEntity>
  implements ICopilotConversationRepository
{
  constructor(
    @InjectRepository(CopilotConversationOrmEntity)
    repo: Repository<CopilotConversationOrmEntity>,
    @InjectRepository(CopilotMessageOrmEntity)
    private readonly messageRepo: Repository<CopilotMessageOrmEntity>,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async findOrCreate(
    conversationId: string,
    userId: string,
    title?: string,
    manager?: EntityManager,
  ): Promise<CopilotConversation> {
    const organizationId = this.tenantContext.getOrganizationId();
    const repo = manager
      ? manager.getRepository(CopilotConversationOrmEntity)
      : this.ormRepo;
    const select = {
      id: true,
      organizationId: true,
      userId: true,
      customerId: true,
      title: true,
      createdAt: true,
    } as const;
    const existing = await repo.findOne({
      select,
      where: { id: conversationId, organizationId, userId },
    });
    if (existing) return toConversation(existing);

    const ownedByAnotherUser = await repo.findOne({
      select,
      where: { id: conversationId, organizationId },
    });
    if (ownedByAnotherUser) return toConversation(ownedByAnotherUser);

    const row = await repo.save({
      id: conversationId,
      organizationId,
      userId,
      customerId: null,
      title: title ?? null,
      createdAt: new Date(),
    });
    return toConversation(row);
  }

  async findById(conversationId: string): Promise<CopilotConversation | null> {
    const organizationId = this.tenantContext.getOrganizationId();
    const row = await this.ormRepo.findOne({
      select: {
        id: true,
        organizationId: true,
        userId: true,
        customerId: true,
        title: true,
        createdAt: true,
      },
      where: { id: conversationId, organizationId },
    });
    return row ? toConversation(row) : null;
  }

  // Hand-rolled query builder instead of BaseRepository's scopedFindOne: this
  // is an aggregate (MAX(message.createdAt) per conversation) that
  // scopedFindOne doesn't support. organizationId/userId are still both
  // applied in the WHERE clause below, matching BaseRepository's scoping.
  async listByUser(
    userId: string,
    page: number,
    limit: number,
    search?: string,
  ): Promise<{ items: CopilotConversationSummary[]; total: number }> {
    const organizationId = this.tenantContext.getOrganizationId();
    const titleFilter: FindOptionsWhere<CopilotConversationOrmEntity> = search
      ? { title: ILike(toLikePattern(search)) }
      : {};
    const rows = await this.ormRepo
      .createQueryBuilder('conversation')
      .leftJoin(
        CopilotMessageOrmEntity,
        'message',
        // conversation.id is uuid but message.conversationId is varchar
        // (matches how it's stored elsewhere in this repository) — cast to
        // compare, since Postgres has no varchar = uuid operator.
        'message.conversationId = CAST(conversation.id AS varchar)',
      )
      .select('conversation.id', 'id')
      .addSelect('conversation.title', 'title')
      .addSelect('conversation.createdAt', 'createdAt')
      .addSelect('MAX(message.createdAt)', 'lastMessageAt')
      .where('conversation.organizationId = :organizationId', {
        organizationId,
      })
      .andWhere('conversation.userId = :userId', { userId })
      .andWhere(
        search ? 'conversation.title ILIKE :search' : '1 = 1',
        search ? { search: toLikePattern(search) } : {},
      )
      .groupBy('conversation.id')
      .orderBy('"lastMessageAt"', 'DESC', 'NULLS LAST')
      .limit(limit)
      .offset((page - 1) * limit)
      .getRawMany<{
        id: string;
        title: string | null;
        createdAt: Date;
        lastMessageAt: Date | null;
      }>();

    const total = await this.ormRepo.count({
      where: { organizationId, userId, ...titleFilter },
    });

    return {
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        createdAt: row.createdAt,
        lastMessageAt: row.lastMessageAt ?? row.createdAt,
      })),
      total,
    };
  }

  async listMessages(conversationId: string): Promise<CopilotMessageRecord[]> {
    const organizationId = this.tenantContext.getOrganizationId();
    const userId = this.tenantContext.getCurrentUser()?.userId;
    if (!userId) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const conversation = await this.ormRepo.findOne({
      select: { id: true },
      where: { id: conversationId, organizationId, userId },
    });
    if (!conversation) return [];

    const rows = await this.messageRepo.find({
      select: MESSAGE_SELECT,
      where: { conversationId, organizationId },
      order: { createdAt: 'DESC' },
      take: 20,
    });
    return rows.reverse().map(toMessage);
  }

  async findMessage(
    conversationId: string,
    messageId: string,
  ): Promise<CopilotMessageRecord | null> {
    if (!(await this.findOwnedConversation(conversationId))) return null;
    const row = await this.messageRepo.findOne({
      select: MESSAGE_SELECT,
      where: {
        id: messageId,
        conversationId,
        organizationId: this.tenantContext.getOrganizationId(),
      },
    });
    return row ? toMessage(row) : null;
  }

  private async findOwnedConversation(
    conversationId: string,
  ): Promise<boolean> {
    const userId = this.tenantContext.getCurrentUser()?.userId;
    if (!userId) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const conversation = await this.scopedFindOne(
      { id: conversationId, userId },
      { id: true },
    );
    return conversation !== null;
  }

  async getContextSummaryState(
    conversationId: string,
  ): Promise<CopilotConversationContextState | null> {
    const userId = this.tenantContext.getCurrentUser()?.userId;
    if (!userId) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const row = await this.scopedFindOne(
      { id: conversationId, userId },
      {
        conversationSummary: true,
        summaryCoveredThroughMessageId: true,
        summaryCoveredThroughCreatedAt: true,
        summaryUpdatedAt: true,
        summaryVersion: true,
      },
    );
    if (!row) return null;
    return {
      summary: row.conversationSummary,
      coveredThroughMessageId: row.summaryCoveredThroughMessageId,
      coveredThroughCreatedAt: row.summaryCoveredThroughCreatedAt,
      summaryUpdatedAt: row.summaryUpdatedAt,
      summaryVersion: row.summaryVersion ?? 0,
    };
  }

  async listRecentMessages(
    conversationId: string,
    limit: number,
  ): Promise<CopilotMessageRecord[]> {
    if (!(await this.findOwnedConversation(conversationId))) return [];
    const organizationId = this.tenantContext.getOrganizationId();
    const rows = await this.messageRepo.find({
      select: MESSAGE_SELECT,
      where: { conversationId, organizationId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
    return rows.reverse().map(toMessage);
  }

  async listMessagesAfterCursor(
    conversationId: string,
    cursor: CopilotContextCursor | null,
    limit: number,
  ): Promise<CopilotMessageRecord[]> {
    if (!(await this.findOwnedConversation(conversationId))) return [];
    const organizationId = this.tenantContext.getOrganizationId();
    const qb = this.messageRepo
      .createQueryBuilder('message')
      .select('message.id', 'id')
      .addSelect('message.organizationId', 'organizationId')
      .addSelect('message.conversationId', 'conversationId')
      .addSelect('message.role', 'role')
      .addSelect('message.content', 'content')
      .addSelect('message.toolCalls', 'toolCalls')
      .addSelect('message.guidedEvent', 'guidedEvent')
      .addSelect('message.createdAt', 'createdAt')
      .addSelect('message.isPartial', 'isPartial')
      .where('message.conversationId = :conversationId', { conversationId })
      .andWhere('message.organizationId = :organizationId', {
        organizationId,
      });
    if (cursor) {
      qb.andWhere(CURSOR_AFTER_PREDICATE, {
        cursorCreatedAt: cursor.createdAt,
        cursorId: cursor.id,
      });
    }
    const rows = await qb
      .orderBy('message.createdAt', 'ASC')
      .addOrderBy('message.id', 'ASC')
      .take(limit)
      .getMany();
    return rows.map(toMessage);
  }

  async countMessagesAfterCursor(
    conversationId: string,
    cursor: CopilotContextCursor | null,
    beforeCursor?: CopilotContextCursor | null,
  ): Promise<{ count: number; chars: number }> {
    if (!(await this.findOwnedConversation(conversationId))) {
      return { count: 0, chars: 0 };
    }
    const organizationId = this.tenantContext.getOrganizationId();
    const qb = this.messageRepo
      .createQueryBuilder('message')
      .select('COUNT(message.id)', 'count')
      .addSelect(
        `COALESCE(SUM(LENGTH(message.content) + COALESCE(LENGTH(CAST(message."toolCalls" AS text)), 0)), 0)`,
        'chars',
      )
      .where('message.conversationId = :conversationId', { conversationId })
      .andWhere('message.organizationId = :organizationId', {
        organizationId,
      });
    if (cursor) {
      qb.andWhere(CURSOR_AFTER_PREDICATE, {
        cursorCreatedAt: cursor.createdAt,
        cursorId: cursor.id,
      });
    }
    if (beforeCursor) {
      qb.andWhere(CURSOR_BEFORE_PREDICATE, {
        beforeCreatedAt: beforeCursor.createdAt,
        beforeId: beforeCursor.id,
      });
    }
    const row = await qb.getRawOne<{ count: string; chars: string }>();
    return {
      count: Number(row?.count ?? 0),
      chars: Number(row?.chars ?? 0),
    };
  }

  async persistConversationSummary(
    conversationId: string,
    expectedVersion: number,
    summary: ConversationSummaryData,
    coveredThrough: CopilotContextCursor,
  ): Promise<boolean> {
    const organizationId = this.tenantContext.getOrganizationId();
    const userId = this.tenantContext.getCurrentUser()?.userId;
    if (!userId) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const result = await this.ormRepo
      .createQueryBuilder()
      .update(CopilotConversationOrmEntity)
      .set({
        conversationSummary: summary,
        summaryCoveredThroughMessageId: coveredThrough.id,
        summaryCoveredThroughCreatedAt: coveredThrough.createdAt,
        summaryUpdatedAt: new Date(),
      })
      .where('id = :id', { id: conversationId })
      .andWhere('"organizationId" = :organizationId', { organizationId })
      .andWhere('"userId" = :userId', { userId })
      .andWhere('"summaryVersion" = :expectedVersion', { expectedVersion })
      .execute();
    return (result.affected ?? 0) > 0;
  }

  async appendMessage(
    message: Omit<CopilotMessageRecord, 'id' | 'organizationId'>,
    manager?: EntityManager,
  ): Promise<CopilotMessageRecord> {
    const organizationId = this.tenantContext.getOrganizationId();
    const userId = this.tenantContext.getCurrentUser()?.userId;
    if (!userId) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const conversationRepo = manager
      ? manager.getRepository(CopilotConversationOrmEntity)
      : this.ormRepo;
    const conversation = await conversationRepo.findOne({
      select: { id: true },
      where: { id: message.conversationId, organizationId, userId },
    });
    if (!conversation) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền truy cập cuộc hội thoại này.',
      );
    }
    const repo = manager
      ? manager.getRepository(CopilotMessageOrmEntity)
      : this.messageRepo;
    const row = await repo.save({ organizationId, ...message });
    return toMessage(row);
  }

  appendGuidedEvent(
    message: Omit<CopilotMessageRecord, 'id' | 'organizationId'> & {
      role: 'GUIDED';
      guidedEvent: NonNullable<CopilotMessageRecord['guidedEvent']>;
    },
    manager?: EntityManager,
  ): Promise<CopilotMessageRecord> {
    return this.appendMessage(message, manager);
  }
}
