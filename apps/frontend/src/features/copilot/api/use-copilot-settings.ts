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

export function copilotSettingsKey(organizationId: string | undefined) {
  return ['copilot-settings', organizationId];
}

export function pinnedPromptsKey(organizationId: string | undefined) {
  return ['copilot-pinned-prompts', organizationId];
}

export function useCopilotSettings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: copilotSettingsKey(user?.organizationId),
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
        copilotSettingsKey(user?.organizationId),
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
    queryKey: pinnedPromptsKey(user?.organizationId),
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
        queryKey: pinnedPromptsKey(user?.organizationId),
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
        queryKey: pinnedPromptsKey(user?.organizationId),
      });
    },
    onError: () => toast.error('Không thể bỏ ghim câu hỏi.'),
  });
}
