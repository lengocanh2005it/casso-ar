import { CopilotTurnRegistry } from './copilot-turn-registry';

describe('CopilotTurnRegistry', () => {
  let registry: CopilotTurnRegistry;

  beforeEach(() => {
    registry = new CopilotTurnRegistry();
  });

  const turn = {
    organizationId: 'org-1',
    userId: 'user-1',
    conversationId: 'conv-1',
    turnKey: 'key-1',
  };

  it('register returns a signal that stop aborts', () => {
    const { signal } = registry.register(turn);
    expect(signal.aborted).toBe(false);

    const stopped = registry.stop(turn);
    expect(stopped).toBe(true);
    expect(signal.aborted).toBe(true);
  });

  it('stop returns false for a different user', () => {
    const { signal } = registry.register(turn);
    const stopped = registry.stop({
      ...turn,
      userId: 'user-2',
    });
    expect(stopped).toBe(false);
    expect(signal.aborted).toBe(false);
  });

  it('stop returns false for a different organization', () => {
    const { signal } = registry.register(turn);
    const stopped = registry.stop({
      ...turn,
      organizationId: 'org-2',
    });
    expect(stopped).toBe(false);
    expect(signal.aborted).toBe(false);
  });

  it('stop returns false for a different turnKey', () => {
    const { signal } = registry.register(turn);
    const stopped = registry.stop({
      ...turn,
      turnKey: 'key-2',
    });
    expect(stopped).toBe(false);
    expect(signal.aborted).toBe(false);
  });

  it('stop returns false for a different conversationId', () => {
    const { signal } = registry.register(turn);
    const stopped = registry.stop({
      ...turn,
      conversationId: 'conv-2',
    });
    expect(stopped).toBe(false);
    expect(signal.aborted).toBe(false);
  });

  it('stop returns false when no turn is registered', () => {
    const stopped = registry.stop(turn);
    expect(stopped).toBe(false);
  });

  it('release removes the entry so stop returns false afterwards', () => {
    const { release } = registry.register(turn);
    release();
    const stopped = registry.stop(turn);
    expect(stopped).toBe(false);
  });

  it('duplicates share the signal: one Stop aborts both', () => {
    const first = registry.register(turn);
    const second = registry.register(turn);

    // Both registrations share the SAME signal
    expect(first.signal).toBe(second.signal);

    const stopped = registry.stop(turn);
    expect(stopped).toBe(true);
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(true);
  });

  it('the FIRST registration releases while the second still runs: Stop returns true and aborts the second', () => {
    const first = registry.register(turn);
    const second = registry.register(turn);

    // First releases, second still holds the entry
    first.release();

    const stopped = registry.stop(turn);
    expect(stopped).toBe(true);
    expect(second.signal.aborted).toBe(true);
  });

  it('the SECOND releases while the first still runs: Stop returns true and aborts the first', () => {
    const first = registry.register(turn);
    const second = registry.register(turn);

    // Second releases, first still holds the entry
    second.release();

    const stopped = registry.stop(turn);
    expect(stopped).toBe(true);
    expect(first.signal.aborted).toBe(true);
  });

  it('after both release, registering again gives a live signal', () => {
    const first = registry.register(turn);
    const second = registry.register(turn);

    first.release();
    second.release();

    const third = registry.register(turn);
    expect(third.signal.aborted).toBe(false);
  });

  it('calling one release twice does not drop the other holder', () => {
    const first = registry.register(turn);
    const second = registry.register(turn);

    // Call first's release twice — should only count once
    first.release();
    first.release();

    // The entry should still exist because second still holds it
    const stopped = registry.stop(turn);
    expect(stopped).toBe(true);
    expect(second.signal.aborted).toBe(true);
  });

  it('a duplicate that registers after a Stop, while the first still runs, gets an already aborted signal', () => {
    const first = registry.register(turn);
    registry.stop(turn); // Stop the running turn
    expect(first.signal.aborted).toBe(true);

    // A duplicate registers while the first (now aborted) is still in the map
    const second = registry.register(turn);
    expect(second.signal.aborted).toBe(true);
    expect(second.signal).toBe(first.signal);
  });

  it('release removes only the entry held by the same controller', () => {
    const first = registry.register(turn);
    first.release();
    // After release, the turn is no longer running.

    // Re-registering gets a fresh controller (no early stop was recorded
    // because we did not call stop() after release).
    const second = registry.register(turn);
    expect(second.signal.aborted).toBe(false);
    expect(registry.stop(turn)).toBe(true);
    expect(second.signal.aborted).toBe(true);
  });

  it('multiple turns can be registered independently', () => {
    const turnA = { ...turn, turnKey: 'key-A' };
    const turnB = { ...turn, turnKey: 'key-B' };
    const a = registry.register(turnA);
    const b = registry.register(turnB);

    expect(registry.stop(turnA)).toBe(true);
    expect(a.signal.aborted).toBe(true);
    expect(b.signal.aborted).toBe(false);

    expect(registry.stop(turnB)).toBe(true);
    expect(b.signal.aborted).toBe(true);
  });

  describe('early stop (#590)', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('stop before register remembers the key; register returns an already-aborted signal', () => {
      // Stop arrives before the turn registers
      const stopped = registry.stop(turn);
      expect(stopped).toBe(false);

      // When the turn registers, it gets an already-aborted signal
      const { signal, release } = registry.register(turn);
      expect(signal.aborted).toBe(true);

      // The controller is still registered so stop() works
      expect(registry.stop(turn)).toBe(true);
      release();
    });

    it('early stop applies only once: register, release, register again gives a live signal', () => {
      registry.stop(turn); // early stop

      const first = registry.register(turn);
      expect(first.signal.aborted).toBe(true);
      first.release();

      // After release, a new registration gets a live signal
      const second = registry.register(turn);
      expect(second.signal.aborted).toBe(false);
    });

    it('early stop expires after 60 seconds', () => {
      registry.stop(turn); // early stop

      // After 60 seconds, the early stop is forgotten
      jest.advanceTimersByTime(60000);

      const { signal } = registry.register(turn);
      expect(signal.aborted).toBe(false);
    });

    it('early stop from another user does not affect the turn', () => {
      registry.stop({ ...turn, userId: 'user-2' }); // early stop for different user

      const { signal } = registry.register(turn);
      expect(signal.aborted).toBe(false);
    });

    it('early stop from another organization does not affect the turn', () => {
      registry.stop({ ...turn, organizationId: 'org-2' });

      const { signal } = registry.register(turn);
      expect(signal.aborted).toBe(false);
    });

    it('early stop from another conversation does not affect the turn', () => {
      registry.stop({ ...turn, conversationId: 'conv-2' });

      const { signal } = registry.register(turn);
      expect(signal.aborted).toBe(false);
    });

    it('early stop from another turnKey does not affect the turn', () => {
      registry.stop({ ...turn, turnKey: 'key-2' });

      const { signal } = registry.register(turn);
      expect(signal.aborted).toBe(false);
    });

    it('a Stop on a running turn leaves nothing behind: stop, release, register again gives a live signal', () => {
      const first = registry.register(turn);
      expect(registry.stop(turn)).toBe(true);
      expect(first.signal.aborted).toBe(true);
      first.release();

      // After stop+release, a new registration gets a live signal
      const second = registry.register(turn);
      expect(second.signal.aborted).toBe(false);
    });

    it('repeated early Stop replaces the timer', () => {
      registry.stop(turn); // first early stop at t=0
      jest.advanceTimersByTime(30000);
      registry.stop(turn); // second early stop at t=30s, replaces timer
      jest.advanceTimersByTime(30000); // t=60s, first timer would have fired

      // The entry should still be remembered because the timer was replaced
      const { signal } = registry.register(turn);
      expect(signal.aborted).toBe(true);
    });
  });
});
