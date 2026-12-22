// In-memory port shared by the memory unit specs and the eval harness. Rows
// keep the same shape and scoping as the TypeORM repository; the SQL itself is
// covered by copilot-memory.e2e-spec.ts.

import type {
  CopilotMemoryOwner,
  CopilotMemoryView,
  ICopilotMemoryRepository,
} from '../../src/modules/copilot/application/copilot-memory-repository.port';
import type { CopilotMemory } from '../../src/modules/copilot/domain/copilot-memory';

type Row = CopilotMemory & { replacedById: string | null };

export class InMemoryCopilotMemoryRepository
  implements ICopilotMemoryRepository
{
  readonly rows: Row[] = [];
  readonly lockOwner = jest.fn(async () => undefined);
  isMember = true;

  constructor(readonly visibleCustomers = new Map<string, string>()) {}

  async listActive(
    owner: CopilotMemoryOwner,
    _salesRepresentativeId: string | null,
    now: Date,
  ): Promise<CopilotMemoryView[]> {
    return this.owned(owner)
      .filter((row) => row.replacedById === null && row.expiresAt > now)
      .reverse()
      .map(({ replacedById: _replacedById, ...memory }) => ({
        ...memory,
        customerName:
          this.visibleCustomers.get(memory.customerId ?? '') ?? null,
        customerAccessible:
          memory.customerId === null ||
          this.visibleCustomers.has(memory.customerId),
      }));
  }

  async insert(memory: CopilotMemory): Promise<boolean> {
    if (!this.isMember) return false;
    this.rows.push({ ...memory, replacedById: null });
    return true;
  }

  async renew(owner: CopilotMemoryOwner, id: string, expiresAt: Date) {
    for (const row of this.owned(owner)) {
      if (row.id === id) row.expiresAt = expiresAt;
    }
  }

  async markReplaced(
    owner: CopilotMemoryOwner,
    ids: string[],
    replacedById: string,
  ) {
    for (const row of this.owned(owner)) {
      if (ids.includes(row.id)) row.replacedById = replacedById;
    }
  }

  async findReplacedBy(owner: CopilotMemoryOwner, id: string, now: Date) {
    return this.owned(owner).filter(
      (row) => row.replacedById === id && row.expiresAt > now,
    );
  }

  async restore(owner: CopilotMemoryOwner, ids: string[]) {
    for (const row of this.owned(owner)) {
      if (ids.includes(row.id)) row.replacedById = null;
    }
  }

  async delete(owner: CopilotMemoryOwner, id: string): Promise<boolean> {
    const exists = this.owned(owner).some(
      (row) => row.id === id && row.replacedById === null,
    );
    if (exists) this.removeCascade(id);
    return exists;
  }

  async deleteAll(owner: CopilotMemoryOwner) {
    for (const row of this.owned(owner)) this.removeCascade(row.id);
  }

  async deleteExpired(now: Date): Promise<number> {
    const expired = this.rows.filter((row) => row.expiresAt < now);
    for (const row of expired) this.removeCascade(row.id);
    return expired.length;
  }

  private owned(owner: CopilotMemoryOwner): Row[] {
    return this.rows.filter(
      (row) =>
        row.organizationId === owner.organizationId &&
        row.userId === owner.userId,
    );
  }

  private removeCascade(id: string): void {
    const index = this.rows.findIndex((row) => row.id === id);
    if (index === -1) return;
    this.rows.splice(index, 1);
    for (const row of this.rows.filter((r) => r.replacedById === id)) {
      this.removeCascade(row.id);
    }
  }
}
