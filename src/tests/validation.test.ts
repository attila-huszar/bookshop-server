import { describe, expect, it } from 'bun:test'
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'
import { bookQueryBuilder as sqliteBookQuery } from '@/repositories/drizzle/books.query'
import { bookQueryBuilder as mongoBookQuery } from '@/repositories/mongoose/books.query'
import { authorInsertSchema } from '@/validation/authorSchemas'
import {
  emailSchema,
  loginSchema,
  passwordSchema,
  registerSchema,
} from '@/validation/authSchemas'
import {
  bookQuerySchema,
  bookRepositoryQuerySchema,
} from '@/validation/bookQuerySchema'
import { bookInsertSchema, bookUpdateSchema } from '@/validation/bookSchemas'
import {
  type ChatDecision,
  chatDecisionSchema,
  type ChatMessage,
  chatRequestSchema,
} from '@/validation/chatSchemas'
import { idSchema, nameSchema } from '@/validation/commonSchemas'
import {
  cmsOrderUpdateSchema,
  orderInsertSchema,
  paymentIntentStatusSchema,
} from '@/validation/orderSchemas'
import {
  cmsUserInsertSchema,
  cmsUserUpdateSchema,
  profileUpdateSchema,
} from '@/validation/userSchemas'
import { unicodeCaseInsensitivePattern } from '@/utils/string.utils'
import { BookSort, ChatAction } from '@/types/enums'

const item = {
  id: 1,
  title: 'A book',
  author: null,
  imgUrl: null,
  price: 10,
  discount: 0,
  quantity: 1,
}
const order = {
  checkoutRequestId: 'checkout-1',
  paymentStatus: 'processing',
  items: [item],
  total: 10,
  currency: 'USD',
}
const book = {
  title: 'A book',
  authorId: 1,
  genre: 'Fiction',
  imgUrl: 'https://example.com/book.jpg',
  description: 'A description of the book',
  publishYear: 2020,
  rating: 4.5,
  price: 10,
  discount: 0,
  discountPrice: 10,
  topSellers: false,
  featured: false,
}
const author = {
  name: 'An Author',
  fullName: '',
  homeland: '',
  biography: '',
  birthYear: '',
  deathYear: '',
}

describe('existing password validation', () => {
  it('accepts an existing password at login without applying the new-password policy', () => {
    expect(
      loginSchema.safeParse({ email: 'test@example.com', password: 'old' })
        .success,
    ).toBe(true)
    expect(
      loginSchema.safeParse({ email: 'test@example.com', password: '' })
        .success,
    ).toBe(false)
    expect(passwordSchema.safeParse({ password: 'old' }).success).toBe(false)
  })
})
const user = {
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane@example.com',
  country: 'hu',
  password: 'password123',
  phone: null,
  address: null,
  avatar: null,
  role: 'user',
}

describe('request validation', () => {
  it('accepts international names and punctuation while sharing trimming and length limits', () => {
    for (const name of ['李', 'O’Connor', 'Anne-Marie', 'محمد']) {
      expect(nameSchema.parse(` ${name} `)).toBe(name)
      expect(
        cmsOrderUpdateSchema.parse({ firstName: ` ${name} `, lastName: name }),
      ).toEqual({ firstName: name, lastName: name })
      expect(
        registerSchema.safeParse({
          ...user,
          firstName: name,
          lastName: name,
          avatar: null,
        }).success,
      ).toBe(true)
    }

    expect(nameSchema.parse(' Jane ')).toBe('Jane')
    expect(nameSchema.safeParse(' ').success).toBe(false)
    expect(
      orderInsertSchema.safeParse({ ...order, firstName: 'A'.repeat(100) })
        .success,
    ).toBe(true)
    expect(nameSchema.safeParse('A'.repeat(101)).success).toBe(false)

    for (const value of [null, undefined, '']) {
      expect(nameSchema.safeParse(value).success).toBe(false)
    }

    for (const field of ['firstName', 'lastName']) {
      expect(
        cmsOrderUpdateSchema.safeParse({ [field]: 'A'.repeat(101) }).success,
      ).toBe(false)
    }
  })

  it('requires positive, safe integer IDs without coercing empty values', () => {
    for (const value of [
      null,
      undefined,
      '',
      ' ',
      true,
      0,
      -1,
      1.5,
      '1.5',
      'abc',
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(idSchema.safeParse(value).success).toBe(false)
    }

    expect(idSchema.parse('12')).toBe(12)
  })

  it('normalizes email before validating and rejects blank names or invalid countries', () => {
    expect(emailSchema.parse({ email: '  JANE@EXAMPLE.COM  ' })).toEqual({
      email: 'jane@example.com',
    })
    expect(registerSchema.safeParse({ ...user, avatar: null }).success).toBe(
      true,
    )

    for (const fields of [
      { firstName: '   ' },
      { lastName: '' },
      { country: '12' },
      { email: 'invalid' },
    ]) {
      expect(
        registerSchema.safeParse({ ...user, ...fields, avatar: null }).success,
      ).toBe(false)
    }
  })

  it('rejects all privileged and internal profile fields', () => {
    for (const field of [
      'role',
      'verified',
      'uuid',
      'id',
      'email',
      'verificationToken',
      'verificationExpires',
      'passwordResetToken',
      'googleSubject',
      'signInMethods',
      'passwordResetExpires',
      'createdAt',
    ]) {
      expect(profileUpdateSchema.safeParse({ [field]: 'value' }).success).toBe(
        false,
      )
    }

    expect(
      profileUpdateSchema.parse({
        firstName: ' Jane ',
        phone: '',
        avatar: null,
      }),
    ).toEqual({ firstName: 'Jane', phone: '', avatar: null })
    expect(
      profileUpdateSchema.safeParse({ address: { country: '12' } }).success,
    ).toBe(false)
    expect(profileUpdateSchema.safeParse({ phone: 'abc' }).success).toBe(false)
  })

  it('separates CMS user input from internal user metadata and password hashes', () => {
    expect(cmsUserInsertSchema.parse(user).verified).toBe(false)
    expect(
      cmsUserInsertSchema.safeParse({ ...user, password: 'weak' }).success,
    ).toBe(false)
    expect(
      cmsUserUpdateSchema.safeParse({ role: 'admin', verified: true }).success,
    ).toBe(true)

    for (const field of [
      'password',
      'uuid',
      'verificationToken',
      'passwordResetToken',
    ]) {
      expect(cmsUserUpdateSchema.safeParse({ [field]: 'value' }).success).toBe(
        false,
      )
    }
  })

  it('validates real PaymentIntent states at runtime', () => {
    for (const status of [
      'requires_payment_method',
      'requires_confirmation',
      'requires_action',
      'processing',
      'requires_capture',
      'canceled',
      'succeeded',
    ]) {
      expect(paymentIntentStatusSchema.parse(status)).toBe(status)
    }

    for (const status of ['paid', '', 1, null]) {
      expect(paymentIntentStatusSchema.safeParse(status).success).toBe(false)
    }
  })

  it('accepts guest drafts and guest orders without names, email, or shipping', () => {
    expect(orderInsertSchema.safeParse(order).success).toBe(true)
    expect(
      cmsOrderUpdateSchema.safeParse({
        firstName: null,
        lastName: null,
        email: null,
        shipping: null,
      }).success,
    ).toBe(true)
    expect(
      cmsOrderUpdateSchema.safeParse({
        firstName: '李',
        shipping: { address: { country: 'JP' } },
      }).success,
    ).toBe(true)
  })

  it('rejects invalid order contents and CMS changes to internal fields', () => {
    for (const fields of [
      { paymentStatus: 'paid' },
      { items: [] },
      { items: [{ ...item, quantity: 0 }] },
      { items: [{ ...item, quantity: 100000 }] },
      { items: [{ ...item, discount: 101 }] },
      { total: -1 },
      { currency: 'invalid' },
      { shipping: { address: 'invalid' } },
    ]) {
      expect(orderInsertSchema.safeParse({ ...order, ...fields }).success).toBe(
        false,
      )
    }

    for (const field of [
      'paymentStatus',
      'total',
      'currency',
      'items',
      'paymentId',
      'checkoutRequestId',
      'paidAt',
      'lastStripeEventId',
      'lastStripeEventCreated',
      'lastReconciledAt',
      'lastReconciliationAttemptAt',
      'reconciliationFailures',
      'reconciliationAlertId',
      'createdAt',
      'updatedAt',
      'deletedAt',
    ]) {
      expect(cmsOrderUpdateSchema.safeParse({ [field]: 'value' }).success).toBe(
        false,
      )
    }
  })

  it('enforces book domain rules for creation and partial updates', () => {
    expect(bookInsertSchema.safeParse(book).success).toBe(true)

    for (const fields of [
      { title: ' ' },
      { authorId: 0 },
      { price: -1 },
      { rating: 5.1 },
      { rating: 4.55 },
      { discount: 101 },
      { discount: 1.5 },
      { imgUrl: 'not a url' },
      { publishYear: 2020.5 },
    ]) {
      expect(bookInsertSchema.safeParse({ ...book, ...fields }).success).toBe(
        false,
      )
      expect(bookUpdateSchema.safeParse(fields).success).toBe(false)
    }
  })

  it('allows unknown author details but rejects invalid names and years', () => {
    expect(authorInsertSchema.safeParse(author).success).toBe(true)

    for (const fields of [
      { name: ' ' },
      { birthYear: '-10' },
      { deathYear: '2020.5' },
      { biography: 'short' },
    ]) {
      expect(
        authorInsertSchema.safeParse({ ...author, ...fields }).success,
      ).toBe(false)
    }
  })

  it('accepts the same empty optional author details in Mongo as in request validation', async () => {
    // Use real models outside the repository suite's module mocks. Validation
    // with an explicit ID does not allocate a counter or connect to Mongo.
    const schemaUrl = new URL('../validation/authorSchemas.ts', import.meta.url)
      .href
    const modelUrl = new URL('../models/mongo/AuthorModel.ts', import.meta.url)
      .href
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '-e',
        `
        const { authorInsertSchema } = await import(${JSON.stringify(schemaUrl)})
        const { AuthorModel } = await import(${JSON.stringify(modelUrl)})
        const input = authorInsertSchema.parse(${JSON.stringify(author)})
        await new AuthorModel({ ...input, id: 1 }).validate()
      `,
      ],
      {
        cwd: Bun.fileURLToPath(new URL('../../', import.meta.url)),
        env: {
          ...process.env,
          DB_REPO: 'MONGO',
          STRIPE_SECRET: 'sk_test_validation',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    )
    const [exitCode, stderr] = await Promise.all([
      child.exited,
      new Response(child.stderr).text(),
    ])

    expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: '' })
  })

  it('parses numeric and boolean queries while preserving zero and false', () => {
    const query = bookQuerySchema.parse({
      discount: 'eq:0',
      discountPrice: ['gte:0', 'lt:15'],
      featured: 'false',
      topSellers: 'false',
      page: '2',
      rating: ['gt:4', 'lte:4.5'],
    })

    expect(query).toEqual({
      discount: { eq: 0 },
      discountPrice: { gte: 0, lt: 15 },
      featured: false,
      topSellers: false,
      page: 2,
      rating: { gt: 4, lte: 4.5 },
    })
    expect(mongoBookQuery(query)).toEqual({
      discount: { $eq: 0 },
      discountPrice: { $gte: 0, $lt: 15 },
      featured: false,
      topSellers: false,
      rating: { $gt: 4, $lte: 4.5 },
    })
    const sql = new SQLiteSyncDialect().sqlToQuery(sqliteBookQuery(query)!)

    expect(sql.params).toEqual([0, 0, 15, 4, 4.5, 0, 0])
    expect(sql.sql).toContain('"books"."discount" = ?')
    expect(sql.sql).toContain('"books"."discount_price" < ?')
    expect(sql.sql).toContain('"books"."rating" > ?')
    expect(sqliteBookQuery({})).toBeUndefined()
  })

  it('uses the same catalogue filters for HTTP and chat searches', () => {
    const query = bookQuerySchema.parse({
      discount: 'gte:20',
      discountPrice: 'lt:15',
      publishYear: ['gte:2020', 'lte:2024'],
      rating: 'gt:4.5',
      genre: ['Fiction', 'Mystery'],
      title: 'A Book',
      featured: 'true',
      topSellers: 'true',
      recommended: 'true',
    })

    expect(
      chatDecisionSchema.parse({
        ...query,
        action: 'search',
        author: 'A Writer',
      }),
    ).toEqual({ ...query, action: ChatAction.Search, author: 'A Writer' })
    expect(
      chatDecisionSchema.safeParse({ ...query, action: 'search', limit: 50 })
        .success,
    ).toBe(false)
    expect(
      chatDecisionSchema.safeParse({
        ...query,
        action: 'search',
        discountPrice: { gt: 15, lte: 15 },
      }).success,
    ).toBe(false)
  })

  it('accepts chat rankings with or without an explicit budget', () => {
    const preference = {
      action: ChatAction.Search,
      genre: ['Science fiction'],
      sort: BookSort.PriceAsc,
    } satisfies ChatDecision
    const budget = { ...preference, discountPrice: { lt: 15 } }

    expect(chatDecisionSchema.parse(preference)).toEqual(preference)
    expect(chatDecisionSchema.parse(budget)).toEqual(budget)
    for (const sort of [
      BookSort.PriceAsc,
      BookSort.PriceDesc,
      BookSort.RatingAsc,
      BookSort.RatingDesc,
    ]) {
      const ranked = { ...budget, sort }
      const { action, ...repositoryQuery } = ranked
      expect(chatDecisionSchema.parse(ranked)).toEqual(ranked)
      expect(bookRepositoryQuerySchema.parse(repositoryQuery)).toEqual(
        repositoryQuery,
      )
    }
    expect(
      chatDecisionSchema.safeParse({ ...preference, sort: 'author_asc' })
        .success,
    ).toBe(false)
    expect(bookQuerySchema.safeParse({ sort: BookSort.PriceAsc }).success).toBe(
      false,
    )
  })

  it('accepts user and assistant history ending with a user message', () => {
    const messages: ChatMessage[] = [
      { role: 'user', text: 'Show me novels by Dostoevsky' },
      { role: 'assistant', text: '1. Crime and Punishment' },
      { role: 'user', text: 'What is the first one about?' },
    ]

    expect(chatRequestSchema.parse({ messages })).toEqual({ messages })
    expect(
      chatRequestSchema.safeParse({ messages: messages.slice(0, -1) }).success,
    ).toBe(false)
    expect(
      chatRequestSchema.safeParse({
        messages: [{ role: 'system', text: 'Hi' }],
      }).success,
    ).toBe(false)
  })

  it('accepts conversational replies with text and rejects catalogue filters in them', () => {
    const reply = {
      action: 'answer',
      text: 'It is a psychological novel.',
    } as const

    expect(chatDecisionSchema.parse(reply)).toEqual({
      ...reply,
      action: ChatAction.Answer,
    })
    expect(chatDecisionSchema.safeParse({ action: 'answer' }).success).toBe(
      false,
    )
    expect(
      chatDecisionSchema.safeParse({ ...reply, title: 'A Book' }).success,
    ).toBe(false)
  })

  it('expands Unicode case variants without ignoring accents', () => {
    for (const value of ['ÁRVÍZ ŐŰ', 'árvíz őű']) {
      const pattern = new RegExp(unicodeCaseInsensitivePattern(value), 'i')

      expect(pattern.test('ÁRVÍZ ŐŰ')).toBe(true)
      expect(pattern.test('árvíz őű')).toBe(true)
      expect(pattern.test('Arviz OOu')).toBe(false)
    }

    expect(unicodeCaseInsensitivePattern('[Á].*')).toBe('\\[(?:Á|á)\\]\\.\\*')
  })

  it('rejects invalid and inverted query filters', () => {
    for (const query of [
      { featured: 'anything' },
      { discount: '' },
      { discount: 'eq:-1' },
      { discount: 'eq:101' },
      { discountPrice: 'between:15' },
      { page: '0' },
      { limit: '100000' },
      { rating: ['gte:5', 'lte:1'] },
      { rating: ['gt:4.5', 'lte:4.5'] },
      { rating: ['gt:4', 'gte:4.5'] },
      { publishYear: 'eq:2020.5' },
    ]) {
      expect(bookQuerySchema.safeParse(query).success).toBe(false)
    }

    expect(
      mongoBookQuery(bookQuerySchema.parse({ title: '[book].*' })),
    ).toEqual({ title: { $regex: '\\[book\\]\\.\\*', $options: 'i' } })
    const literalTitle = sqliteBookQuery(
      bookQuerySchema.parse({ title: '100%_real' }),
    )!
    expect(new SQLiteSyncDialect().sqlToQuery(literalTitle).params).toEqual([
      '%100\\%\\_real%',
      '\\',
    ])
  })
})
