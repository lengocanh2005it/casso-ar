import { GetCopilotConversationMessagesUseCase } from './get-copilot-conversation-messages.usecase';

describe('GetCopilotConversationMessagesUseCase', () => {
  it('restores the proposal and marks an expired proposal before returning history', async () => {
    const expired = { id: 'p1', createdAt: new Date(0), status: 'PENDING' };
    const resolved = { ...expired, status: 'EXPIRED' };
    const pendingActionRepo = {
      findCurrentPendings: jest.fn().mockResolvedValue([expired]),
      findLatestResolved: jest.fn().mockResolvedValue(resolved),
      markExpired: jest.fn(),
    };
    const useCase = new GetCopilotConversationMessagesUseCase(
      {
        findById: jest.fn().mockResolvedValue({ userId: 'u1' }),
        listMessages: jest.fn().mockResolvedValue([]),
      } as any,
      { getCurrentUser: () => ({ userId: 'u1' }) } as any,
      pendingActionRepo as any,
    );
    await expect(useCase.execute('c1')).resolves.toEqual({
      messages: [],
      pendingAction: resolved,
      pendingActions: [],
    });
    expect(pendingActionRepo.markExpired).toHaveBeenCalledWith('p1');
  });
  it('returns messages for a conversation the current user owns', async () => {
    const messages = [{ id: 'm1' }];
    const conversationRepo = {
      findById: jest.fn().mockResolvedValue({ id: 'c1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue(messages),
    };
    const pendingActionRepo = {
      findCurrentPendings: jest.fn().mockResolvedValue([]),
      findLatestResolved: jest.fn(),
      markExpired: jest.fn(),
    };
    const tenantContext = {
      getCurrentUser: jest.fn().mockReturnValue({ userId: 'user-1' }),
    };
    const useCase = new GetCopilotConversationMessagesUseCase(
      conversationRepo as any,
      tenantContext as any,
      pendingActionRepo as any,
    );

    await expect(useCase.execute('c1')).resolves.toEqual({
      messages,
      pendingAction: null,
      pendingActions: [],
    });
  });

  it('throws NOT_FOUND when the conversation does not exist in the org', async () => {
    const conversationRepo = {
      findById: jest.fn().mockResolvedValue(null),
      listMessages: jest.fn(),
    };
    const pendingActionRepo = {
      findCurrentPending: jest.fn(),
      findLatestResolved: jest.fn(),
      markExpired: jest.fn(),
    };
    const tenantContext = {
      getCurrentUser: jest.fn().mockReturnValue({ userId: 'user-1' }),
    };
    const useCase = new GetCopilotConversationMessagesUseCase(
      conversationRepo as any,
      tenantContext as any,
      pendingActionRepo as any,
    );

    await expect(useCase.execute('missing')).rejects.toMatchObject({
      errorCode: 'NOT_FOUND',
    });
  });

  it('throws FORBIDDEN when the conversation belongs to another user', async () => {
    const conversationRepo = {
      findById: jest.fn().mockResolvedValue({ id: 'c1', userId: 'other-user' }),
      listMessages: jest.fn(),
    };
    const pendingActionRepo = {
      findCurrentPending: jest.fn(),
      findLatestResolved: jest.fn(),
      markExpired: jest.fn(),
    };
    const tenantContext = {
      getCurrentUser: jest.fn().mockReturnValue({ userId: 'user-1' }),
    };
    const useCase = new GetCopilotConversationMessagesUseCase(
      conversationRepo as any,
      tenantContext as any,
      pendingActionRepo as any,
    );

    await expect(useCase.execute('c1')).rejects.toMatchObject({
      errorCode: 'FORBIDDEN',
    });
    expect(conversationRepo.listMessages).not.toHaveBeenCalled();
  });

  it('returns every live pending action for a batch proposal (#548)', async () => {
    const fresh = (id: string) => ({
      id,
      createdAt: new Date(),
      status: 'PENDING',
    });
    const pendings = [fresh('p1'), fresh('p2'), fresh('p3')];
    const pendingActionRepo = {
      findCurrentPendings: jest.fn().mockResolvedValue(pendings),
      findLatestResolved: jest.fn(),
      markExpired: jest.fn(),
    };
    const useCase = new GetCopilotConversationMessagesUseCase(
      {
        findById: jest.fn().mockResolvedValue({ userId: 'u1' }),
        listMessages: jest.fn().mockResolvedValue([]),
      } as any,
      { getCurrentUser: () => ({ userId: 'u1' }) } as any,
      pendingActionRepo as any,
    );

    await expect(useCase.execute('c1')).resolves.toEqual({
      messages: [],
      pendingAction: pendings[0],
      pendingActions: pendings,
    });
    expect(pendingActionRepo.markExpired).not.toHaveBeenCalled();
  });

  it('expires only the stale items of a batch and keeps the live ones', async () => {
    const stale = { id: 'p1', createdAt: new Date(0), status: 'PENDING' };
    const live = { id: 'p2', createdAt: new Date(), status: 'PENDING' };
    const pendingActionRepo = {
      findCurrentPendings: jest.fn().mockResolvedValue([stale, live]),
      findLatestResolved: jest.fn(),
      markExpired: jest.fn(),
    };
    const useCase = new GetCopilotConversationMessagesUseCase(
      {
        findById: jest.fn().mockResolvedValue({ userId: 'u1' }),
        listMessages: jest.fn().mockResolvedValue([]),
      } as any,
      { getCurrentUser: () => ({ userId: 'u1' }) } as any,
      pendingActionRepo as any,
    );

    await expect(useCase.execute('c1')).resolves.toEqual({
      messages: [],
      pendingAction: live,
      pendingActions: [live],
    });
    expect(pendingActionRepo.markExpired).toHaveBeenCalledWith('p1');
    expect(pendingActionRepo.markExpired).not.toHaveBeenCalledWith('p2');
  });
});
