import apiClient from './client'
import type { Organization, ApiResponse, OrgModule } from '@/types'

export interface UpdateOrganizationData {
  name?: string
  email?: string
  phone?: string
  address?: string
  invoicePrefix?: string
  taxRate?: number
  vatEnabled?: boolean
  entertainmentTaxRate?: number
  entertainmentTaxEnabled?: boolean
  serviceChargeRate?: number
  serviceChargeEnabled?: boolean
  showQrCode?: boolean
  showTakingsStrip?: boolean
  waitersOwnTablesOnly?: boolean
  attachCustomerAfterAutoClose?: boolean
  createCustomersFromTransfers?: boolean
  creditSaleApproval?: boolean
  itemUndoWindowSeconds?: number
  shiftStartTime?: string
  shiftEndTime?: string
  paymentTerms?: string
  defaultNotes?: string
  businessType?: string
  organizationSize?: string
  enabledModules?: OrgModule
  rcNumber?: string
  tin?: string
  googleSheetId?: string | null
  receiptBankName?: string
  receiptBankAccountNumber?: string
  receiptBankAccountName?: string
  receiptFooterMessage?: string
  ownerWhatsappPhone?: string
  ownerReportEmail?: string
}

export const organizationsApi = {
  getCurrent: async (): Promise<Organization> => {
    const response = await apiClient.get<ApiResponse<Organization>>('/organizations/current')
    return response.data.data
  },

  updateCurrent: async (data: UpdateOrganizationData): Promise<Organization> => {
    const response = await apiClient.patch<ApiResponse<Organization>>('/organizations/current', data)
    return response.data.data
  },

  uploadLogo: async (file: File): Promise<Organization> => {
    const formData = new FormData()
    formData.append('file', file)
    const response = await apiClient.post<ApiResponse<Organization>>('/organizations/current/logo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return response.data.data
  },

  removeLogo: async (): Promise<Organization> => {
    const response = await apiClient.delete<ApiResponse<Organization>>('/organizations/current/logo')
    return response.data.data
  },
}
