import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage } from '@/lib/api-client';
import {
  deleteAllCopilotMemories,
  deleteCopilotMemory,
  fetchCopilotMemories,
  undoCopilotMemory,
} from './copilot-memory-api';

// Keyed by user as well: memory is private to one person, and the query client
// survives logout (see copilotSettingsKey).
function useMemoriesKey() {
  const { user } = useAuth();
  return ['copilot-memories', user?.organizationId, user?.id];
}

export function useCopilotMemories(enabled = true) {
  return useQuery({
    queryKey: useMemoriesKey(),
    queryFn: fetchCopilotMemories,
    enabled,
    // Chat turns write memory on the server, so a cached list cannot be
    // trusted when a new notice or the settings section appears.
    refetchOnMount: 'always',
  });
}

function useMemoryMutation<T>(
  mutationFn: (input: T) => Promise<unknown>,
  successMessage: string,
  errorMessage: string,
) {
  const queryClient = useQueryClient();
  const queryKey = useMemoriesKey();
  return useMutation({
    mutationFn,
    onSuccess: () => toast.success(successMessage),
    onError: (error) => toast.error(getApiErrorMessage(error) ?? errorMessage),
    // Also after a failure: the entry may already be gone. Returned so the
    // buttons stay disabled until the list is current.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
}

export const useDeleteCopilotMemory = () =>
  useMemoryMutation(
    deleteCopilotMemory,
    'Đã xoá ghi nhớ.',
    'Không thể xoá ghi nhớ.',
  );

export const useDeleteAllCopilotMemories = () =>
  useMemoryMutation<void>(
    deleteAllCopilotMemories,
    'Đã xoá tất cả ghi nhớ.',
    'Không thể xoá tất cả ghi nhớ.',
  );

export const useUndoCopilotMemory = () =>
  useMemoryMutation(
    undoCopilotMemory,
    'Đã hoàn tác ghi nhớ.',
    'Không thể hoàn tác ghi nhớ.',
  );
