import { describe, expect, it } from 'vitest'
import { areaNameFromDish } from './deliveryAreaName'

describe('areaNameFromDish', () => {
  it.each([
    ['Asokoro delivery', 'Asokoro'],
    ['C.B.D Central Area Delivery', 'C.B.D Central Area'],
    ['Gudu/Gaduwa Delivery', 'Gudu/Gaduwa'],
    ['Wuse 2 delivery', 'Wuse 2'],
    ['Mabushi delivery1', 'Mabushi'],
    ['Delivery - Gwarinpa', 'Gwarinpa'],
    ['delivery fee to Wuye', 'Wuye'],
    ['Delivery (Maitama)', 'Maitama'],
    ['Delivery', 'Delivery'],
  ])('%s → %s', (dish, area) => expect(areaNameFromDish(dish)).toBe(area))
})
