import { Hono } from 'hono'
import { publicCacheMiddleware } from '@/middleware/cacheControl.middleware'
import { getAuthorById, getAuthorsByName } from '@/services/authors.service'
import { httpPolicy } from '@/constants/http'
import { API } from '@/constants/paths'
import { HttpErrorCode } from '@/types/enums'

export const authors = new Hono()

authors.get(
  API.authors.root,
  publicCacheMiddleware(httpPolicy.catalogueCacheSeconds),
  async (c) => {
    const query = c.req.query()

    if (!query.name) {
      return c.json([], 200)
    }

    const authorRecords = await getAuthorsByName(query.name)

    return c.json(authorRecords)
  },
)

authors.get(
  API.authors.byId,
  publicCacheMiddleware(httpPolicy.catalogueCacheSeconds),
  async (c) => {
    const id = c.req.param('id')
    const authorRecord = await getAuthorById(Number(id))

    if (!authorRecord) {
      return c.json({ code: HttpErrorCode.NotFound }, 404)
    }

    return c.json(authorRecord)
  },
)
