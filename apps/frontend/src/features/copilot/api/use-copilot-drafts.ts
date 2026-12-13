import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { CopilotDraftStatus } from '../types';
import { confirmCopilotAction } from './copilot-api';
import {
  deleteCopilotDraft,
  fetchCopilotDrafts,
  regenerateCopilotDraft,
  reopenCopilotDraft,
  type UpdateCopilotDraftInput,
  updateCopilotDraft,
} from './copilot-drafts-api';

export const COPILOT_DRAFTS_PAGE_SIZE = 20;

export function useCopilotDrafts(
  page = 1,
  status?: CopilotDraftStatus,
  search?: string,
) {
  return useQuery({
    queryKey: ['copilot-drafts', page, status, search],
    queryFn: () =>
      fetchCopilotDrafts(page, COPILOT_DRAFTS_PAGE_SIZE, status, search),
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

export function useReopenCopilotDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reopenCopilotDraft,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['copilot-drafts'] });
    },
  });
}

export function useConfirmCopilotDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: confirmCopilotAction,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['copilot-drafts'] });
    },
  });
}

export function useUpdateCopilotDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: UpdateCopilotDraftInput;
    }) => updateCopilotDraft(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['copilot-drafts'] });
    },
  });
}

export function useRegenerateCopilotDraft() {
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: Parameters<typeof regenerateCopilotDraft>[1];
    }) => regenerateCopilotDraft(id, input),
  });
}

export function useDeleteCopilotDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteCopilotDraft,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['copilot-drafts'] });
    },
  });
}
