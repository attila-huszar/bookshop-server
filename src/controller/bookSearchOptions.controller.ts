import { Hono } from 'hono'
import { publicCacheMiddleware } from '@/middleware/cacheControl.middleware'
import { getBookSearchOptions } from '@/services/bookSearchOptions.service'
import { httpPolicy } from '@/constants/http'
import { API } from '@/constants/paths'

export const bookSearchOptions = new Hono()

bookSearchOptions.get(
  API.searchOptions.root,
  publicCacheMiddleware(httpPolicy.catalogueCacheSeconds),
  async (c) => {
    const options = await getBookSearchOptions()

    return c.json(options)
  },
)
