import apiClient from './client'
import type { ApiResponse } from '@/types'

export interface SetupOwnerData {
  ownerFirstName: string
  ownerLastName: string
  ownerEmail: string
}

export interface CreateOrgSetupData extends SetupOwnerData {
  organizationName: string
  posMode: 'RESTAURANT' | 'RETAIL'
}

export interface OrgSetup {
  id: string
  organizationId: string
  organizationName: string
  owner: { firstName: string; lastName: string; email: string }
  ownerHasSignedIn: boolean
  manager: { name: string; email: string }
  createdAt: string
  invitedAt: string | null
  accessExpiresAt: string | null
  accessActive: boolean
  canOpen: boolean
}

export interface SetupAccess {
  managerName: string
  managerEmail: string
  expiresAt: string
}

export interface PlatformManager {
  id: string
  email: string
  firstName: string
  lastName: string
  isActive: boolean
  _count: { managedSetups: number }
}

export const orgSetupsApi = {
  list: async () => (await apiClient.get<ApiResponse<OrgSetup[]>>('/org-setups')).data.data,
  create: async (data: CreateOrgSetupData) => (await apiClient.post<ApiResponse<OrgSetup>>('/org-setups', data)).data.data,
  updateOwner: async (id: string, data: SetupOwnerData) =>
    (await apiClient.patch<ApiResponse<OrgSetup>>(`/org-setups/${id}/owner`, data)).data.data,
  invite: async (id: string) =>
    (await apiClient.post<ApiResponse<OrgSetup & { emailSent: boolean }>>(`/org-setups/${id}/invite`)).data.data,
  resendInvite: async (id: string) =>
    (await apiClient.post<ApiResponse<OrgSetup & { emailSent: boolean }>>(`/org-setups/${id}/resend-invite`)).data.data,

  currentAccess: async () => (await apiClient.get<ApiResponse<{ access: SetupAccess | null }>>('/setup-access')).data.data.access,
  removeAccess: async () => {
    await apiClient.delete('/setup-access')
  },

  listManagers: async () => (await apiClient.get<ApiResponse<PlatformManager[]>>('/platform/managers')).data.data,
  addManager: async (email: string) => {
    await apiClient.post('/platform/managers', { email })
  },
  removeManager: async (userId: string) => {
    await apiClient.delete(`/platform/managers/${userId}`)
  },
}
