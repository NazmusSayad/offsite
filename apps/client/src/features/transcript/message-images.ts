import type { ItemImage } from '@offsite/core/items'
import { call } from '@/api/connection'
import { getState } from '@/lib/store'

export async function messageImages(itemId: string, images: ItemImage[]) {
  const selection = getState().selection
  return await Promise.all(
    images.map(async (image, index) => {
      if (image.data !== null) {
        return { mediaType: image.mediaType, data: image.data }
      }
      if (selection === null || selection.sessionId === null) {
        throw new Error('The image is not available')
      }
      return await call(selection.machine, 'sessions.image', {
        sessionId: selection.sessionId,
        itemId,
        index,
      })
    })
  )
}
