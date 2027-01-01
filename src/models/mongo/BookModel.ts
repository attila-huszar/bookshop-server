import mongoose, { type Types } from 'mongoose'
import type { Book } from '@/types'
import { autoIncrementPlugin } from './plugins/autoIncrement'

export type BookWithAuthorRef = Omit<Book, 'authorId'> & {
  authorId: Types.ObjectId | null
}

export type BookDocPopulatedWithAuthorName = Omit<
  BookWithAuthorRef,
  'authorId'
> & {
  authorId: { _id: Types.ObjectId; name: string } | null
}

export type BookDocPopulatedWithAuthorId = Omit<
  BookWithAuthorRef,
  'authorId'
> & {
  authorId: { _id: Types.ObjectId; id: number } | null
}

const bookSchema = new mongoose.Schema<BookWithAuthorRef>(
  {
    id: { type: Number, unique: true, index: true },
    title: { type: String, required: true },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Author',
      default: null,
      required: true,
    },
    genre: { type: String, required: true },
    imgUrl: { type: String, required: true },
    coverPalette: { type: String, default: null },
    description: { type: String, required: true },
    publishYear: { type: Number, required: true },
    rating: { type: Number, required: true },
    price: { type: Number, required: true },
    discount: { type: Number, required: true },
    discountPrice: { type: Number, required: true },
    topSellers: { type: Boolean, default: false, required: true },
    featured: { type: Boolean, default: false, required: true },
  },
  { timestamps: true },
)

bookSchema.plugin(autoIncrementPlugin)

export const BookModel = mongoose.model<BookWithAuthorRef>('Book', bookSchema)
