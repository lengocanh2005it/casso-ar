import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { getApiErrorMessage } from '@/lib/api-client';
import {
  type CopilotSettings,
  deletePinnedPrompt,
  fetchCopilotSettings,
  fetchPinnedPrompts,
  pinPrompt,
  updateCopilotSettings,
} from './copilot-api';

// Keyed by user as well as organization: the query client is a singleton that
// survives logout, so without the user id the next account in the same browser
// would see the previous user's pins and settings from cache.
export function copilotSettingsKey(
  organizationId: string | undefined,
  userId: string | undefined,
) {
  return ['copilot-settings', organizationId, userId];
}

export function pinnedPromptsKey(
  organizationId: string | undefined,
  userId: string | undefined,
) {
  return ['copilot-pinned-prompts', organizationId, userId];
}

export function useCopilotSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: copilotSettingsKey(user?.organizationId, user?.id),
    queryFn: fetchCopilotSettings,
    enabled: Boolean(user?.organizationId),
  });
}

export function useUpdateCopilotSettings() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: updateCopilotSettings,
    onSuccess: (settings: CopilotSettings) => {
      queryClient.setQueryData(
        copilotSettingsKey(user?.organizationId, user?.id),
        settings,
      );
      toast.success('Đã lưu mặc định Copilot.');
    },
    onError: (error) =>
      toast.error(
        getApiErrorMessage(error) ?? 'Không thể lưu mặc định Copilot.',
      ),
  });
}

export function usePinnedPrompts(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: pinnedPromptsKey(user?.organizationId, user?.id),
    queryFn: fetchPinnedPrompts,
    enabled: enabled && Boolean(user?.organizationId),
  });
}

export function usePinPrompt() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: pinPrompt,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: pinnedPromptsKey(user?.organizationId, user?.id),
      });
      toast.success('Đã ghim câu hỏi.');
    },
    onError: (error) =>
      toast.error(getApiErrorMessage(error) ?? 'Không thể ghim câu hỏi.'),
  });
}

export function useUnpinPrompt() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: deletePinnedPrompt,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: pinnedPromptsKey(user?.organizationId, user?.id),
      });
    },
    onError: () => toast.error('Không thể bỏ ghim câu hỏi.'),
  });
}
