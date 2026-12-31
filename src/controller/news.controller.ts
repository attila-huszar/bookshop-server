import { Hono } from 'hono'
import { publicCacheMiddleware } from '@/middleware/cacheControl.middleware'
import { getNews } from '@/services/news.service'
import { httpPolicy } from '@/constants/http'
import { API } from '@/constants/paths'

export const news = new Hono()

news.get(
  API.news.root,
  publicCacheMiddleware(httpPolicy.catalogueCacheSeconds),
  async (c) => {
    const newsRecords = await getNews()

    return c.json(newsRecords)
  },
)
