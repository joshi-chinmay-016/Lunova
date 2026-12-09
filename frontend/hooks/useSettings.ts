import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchCompanySettings,
  updateCompanySettings,
  fetchTeamMembers,
  fetchAIConfiguration,
  updateAIConfiguration,
  fetchIntegrations,
  fetchGmailStatus,
  getGmailAuthorizeUrl,
  disconnectGmail,
  connectLoginEmailGmail,
  connectPersonalGmail,
  syncGmailInbox,
  GmailConnectionStatus,
} from '@/lib/api/client';
import { CompanySettings, TeamMember, AIConfiguration, IntegrationItem } from '@/types/settings';

export function useCompanySettings() {
  const queryClient = useQueryClient();
  const query = useQuery<CompanySettings>({
    queryKey: ['settings', 'company'],
    queryFn: fetchCompanySettings,
    staleTime: 1000 * 60,
  });

  const mutation = useMutation({
    mutationFn: (data: CompanySettings) => updateCompanySettings(data),
    onSuccess: (updated) => {
      queryClient.setQueryData(['settings', 'company'], updated);
    },
  });

  return { ...query, update: mutation.mutate, isUpdating: mutation.isPending };
}

export function useTeamMembers() {
  return useQuery<TeamMember[]>({
    queryKey: ['settings', 'team'],
    queryFn: fetchTeamMembers,
    staleTime: 1000 * 60,
  });
}

export function useAIConfiguration() {
  const queryClient = useQueryClient();
  const query = useQuery<AIConfiguration>({
    queryKey: ['settings', 'ai'],
    queryFn: fetchAIConfiguration,
    staleTime: 1000 * 60,
  });

  const mutation = useMutation({
    mutationFn: (data: AIConfiguration) => updateAIConfiguration(data),
    onSuccess: (updated) => {
      queryClient.setQueryData(['settings', 'ai'], updated);
    },
  });

  return { ...query, update: mutation.mutate, isUpdating: mutation.isPending };
}

export function useIntegrations() {
  return useQuery<IntegrationItem[]>({
    queryKey: ['settings', 'integrations'],
    queryFn: fetchIntegrations,
    staleTime: 1000 * 30,
  });
}

export function useGmailStatus() {
  return useQuery<GmailConnectionStatus>({
    queryKey: ['integrations', 'gmail', 'status'],
    queryFn: fetchGmailStatus,
    staleTime: 1000 * 30,
  });
}

export function useDisconnectGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: disconnectGmail,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings', 'integrations'] });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'gmail', 'status'] });
    },
  });
}

export function useConnectLoginEmailGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => connectLoginEmailGmail(),
    onSuccess: (res) => {
      if (res.connected) {
        queryClient.invalidateQueries({ queryKey: ['settings', 'integrations'] });
        queryClient.invalidateQueries({ queryKey: ['integrations', 'gmail', 'status'] });
        queryClient.invalidateQueries({ queryKey: ['proposals'] });
        queryClient.invalidateQueries({ queryKey: ['responseCenterMetrics'] });
      }
    },
  });
}

export function useConnectPersonalGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (emailAddress: string) => connectPersonalGmail(emailAddress),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings', 'integrations'] });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'gmail', 'status'] });
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      queryClient.invalidateQueries({ queryKey: ['responseCenterMetrics'] });
    },
  });
}

export function useSyncGmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => syncGmailInbox(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proposals'] });
      queryClient.invalidateQueries({ queryKey: ['responseCenterMetrics'] });
      queryClient.invalidateQueries({ queryKey: ['settings', 'integrations'] });
      queryClient.invalidateQueries({ queryKey: ['integrations', 'gmail', 'status'] });
    },
  });
}
