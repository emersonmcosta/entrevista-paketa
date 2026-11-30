import { z } from 'zod'
import { requestValidator } from './request-validator'

const empty = z.strictObject({})
const positiveInteger = z.number().int().positive()
const integerText = z.string().regex(/^[1-9][0-9]{0,15}$/).transform(Number).pipe(positiveInteger)

export const validateEmptyRequest = requestValidator(z.object({
    body: z.undefined(),
    params: empty,
    query: empty,
}))

export const validateCreateMenu = requestValidator(z.object({
    body: z.strictObject({
        name: z.string().trim().min(1).max(120),
        relatedId: z.union([positiveInteger, integerText]).optional(),
    }),
    params: empty,
    query: empty,
}))

export const validateDeleteMenu = requestValidator(z.object({
    body: z.undefined(),
    params: z.strictObject({ id: integerText }),
    query: empty,
}))

export const validateListMenu = requestValidator(z.object({
    body: z.undefined(),
    params: empty,
    query: z.strictObject({
        limit: integerText.pipe(z.number().max(100)).optional(),
        cursor: integerText.optional(),
    }),
}))
