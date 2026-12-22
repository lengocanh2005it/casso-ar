import { Role } from '@casso-ar/shared-types';
import {
  COPILOT_TURN_CHECKPOINT_TTL_MINUTES,
  COPILOT_TURN_LEASE_SECONDS,
  COPILOT_TURN_RENEW_SECONDS,
  type CopilotTurn,
  CopilotTurnLeaseLostError,
  copilotTurnView,
  MAX_COPILOT_TURN_AUTO_RESUMES,
} from './copilot-turn';

const MINUTE = 60_000;
const SECOND = 1_000;

function turn(overrides: Partial<CopilotTurn> = {}): CopilotTurn {
  const now = new Date('2026-12-22T10:00:00Z');
  return {
    id: 'turn-1',
    organizationId: 'org-1',
    userId: 'user-1',
    conversationId: 'conv-1',
    turnKey: 'key-1',
    userMessageId: 'msg-1',
    role: Role.ACCOUNTANT,
    draftChoice: null,
    status: 'RUNNING',
    attempt: 1,
    autoResumeCount: 0,
    leaseExpiresAt: new Date(
      now.getTime() + COPILOT_TURN_LEASE_SECONDS * SECOND,
    ),
    stopRequested: false,
    checkpoint: { rounds: [] },
    checkpointExpiresAt: new Date(
      now.getTime() + COPILOT_TURN_CHECKPOINT_TTL_MINUTES * MINUTE,
    ),
    errorCode: null,
    assistantMessageId: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('copilotTurnView', () => {
  const now = new Date('2026-12-22T10:00:00Z');

  it('constants have the expected values', () => {
    expect(COPILOT_TURN_LEASE_SECONDS).toBe(30);
    expect(COPILOT_TURN_RENEW_SECONDS).toBe(10);
    expect(COPILOT_TURN_CHECKPOINT_TTL_MINUTES).toBe(10);
    expect(MAX_COPILOT_TURN_AUTO_RESUMES).toBe(2);
  });

  it('RUNNING when status is RUNNING and lease is alive', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() + 1000),
    });
    expect(copilotTurnView(t, now)).toBe('RUNNING');
  });

  it('RUNNING at the exact lease expiry boundary minus 1ms', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(
        now.getTime() + COPILOT_TURN_LEASE_SECONDS * SECOND,
      ),
    });
    expect(copilotTurnView(t, now)).toBe('RUNNING');
  });

  it('CRASHED when RUNNING, lease lapsed, checkpoint TTL not over', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() - 1),
      checkpointExpiresAt: new Date(now.getTime() + 1000),
    });
    expect(copilotTurnView(t, now)).toBe('CRASHED');
  });

  it('CRASHED at the exact checkpoint TTL boundary minus 1ms', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() - 1),
      checkpointExpiresAt: new Date(now.getTime() + 1),
    });
    expect(copilotTurnView(t, now)).toBe('CRASHED');
  });

  it('EXPIRED when RUNNING, lease lapsed, checkpoint TTL exactly over', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() - 1),
      checkpointExpiresAt: now,
    });
    expect(copilotTurnView(t, now)).toBe('EXPIRED');
  });

  it('EXPIRED when RUNNING, lease lapsed, checkpoint TTL past', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() - 1),
      checkpointExpiresAt: new Date(now.getTime() - 1000),
    });
    expect(copilotTurnView(t, now)).toBe('EXPIRED');
  });

  it('EXPIRED when RUNNING, lease lapsed, checkpointExpiresAt null', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() - 1),
      checkpointExpiresAt: null,
    });
    expect(copilotTurnView(t, now)).toBe('EXPIRED');
  });

  it('never EXPIRED when lease is alive even if TTL is over', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: new Date(now.getTime() + 1000),
      checkpointExpiresAt: new Date(now.getTime() - 1000),
    });
    expect(copilotTurnView(t, now)).toBe('RUNNING');
  });

  it('FAILED when INTERRUPTED and TTL not over', () => {
    const t = turn({
      status: 'INTERRUPTED',
      leaseExpiresAt: null,
      checkpointExpiresAt: new Date(now.getTime() + 1000),
    });
    expect(copilotTurnView(t, now)).toBe('FAILED');
  });

  it('FAILED at the exact checkpoint TTL boundary minus 1ms', () => {
    const t = turn({
      status: 'INTERRUPTED',
      leaseExpiresAt: null,
      checkpointExpiresAt: new Date(now.getTime() + 1),
    });
    expect(copilotTurnView(t, now)).toBe('FAILED');
  });

  it('EXPIRED when INTERRUPTED and TTL exactly over', () => {
    const t = turn({
      status: 'INTERRUPTED',
      leaseExpiresAt: null,
      checkpointExpiresAt: now,
    });
    expect(copilotTurnView(t, now)).toBe('EXPIRED');
  });

  it('EXPIRED when INTERRUPTED and TTL past', () => {
    const t = turn({
      status: 'INTERRUPTED',
      leaseExpiresAt: null,
      checkpointExpiresAt: new Date(now.getTime() - 1000),
    });
    expect(copilotTurnView(t, now)).toBe('EXPIRED');
  });

  it('EXPIRED when INTERRUPTED and checkpointExpiresAt null', () => {
    const t = turn({
      status: 'INTERRUPTED',
      leaseExpiresAt: null,
      checkpointExpiresAt: null,
    });
    expect(copilotTurnView(t, now)).toBe('EXPIRED');
  });

  it('COMPLETED as stored', () => {
    const t = turn({ status: 'COMPLETED' });
    expect(copilotTurnView(t, now)).toBe('COMPLETED');
  });

  it('STOPPED as stored', () => {
    const t = turn({ status: 'STOPPED' });
    expect(copilotTurnView(t, now)).toBe('STOPPED');
  });

  it('CANCELLED as stored', () => {
    const t = turn({ status: 'CANCELLED' });
    expect(copilotTurnView(t, now)).toBe('CANCELLED');
  });

  it('RUNNING with null lease is treated as lease lapsed', () => {
    const t = turn({
      status: 'RUNNING',
      leaseExpiresAt: null,
      checkpointExpiresAt: new Date(now.getTime() + 1000),
    });
    expect(copilotTurnView(t, now)).toBe('CRASHED');
  });
});

describe('CopilotTurnLeaseLostError', () => {
  it('is an Error with the right name', () => {
    const err = new CopilotTurnLeaseLostError();
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('CopilotTurnLeaseLostError');
    expect(err.message).toContain('lease');
  });
});
