import apiClient from './client'
import type { ApiResponse } from '@/types'

export interface DeliveryArea {
  id: string
  name: string
  price: number
}

const base = '/delivery-areas'

export const deliveryAreasApi = {
  list: async () => (await apiClient.get<ApiResponse<DeliveryArea[]>>(base)).data.data,
  create: async (body: { name: string; price: number }) => {
    await apiClient.post(base, body)
  },
  update: async (id: string, body: { name: string; price: number }) => {
    await apiClient.put(`${base}/${id}`, body)
  },
  remove: async (id: string) => {
    await apiClient.delete(`${base}/${id}`)
  },
  importFromMenu: async (menuItemIds: string[]) =>
    (await apiClient.post<ApiResponse<{ added: number; hidden: number }>>(`${base}/import`, { menuItemIds })).data.data,
}
