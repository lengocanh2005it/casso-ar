import type { EntityManager } from 'typeorm';

export type RunWrite = <T>(
  write: (manager: EntityManager) => Promise<T>,
) => Promise<T>;
