import { Response } from 'express'
import { HttpError } from '../errors'

export function errorResource(response: Response, error: HttpError) {
    const { status, code, message, details } = error
    return response.status(status).json({ error: { code, message, details } })
}

export function healthResource(response: Response) {
    return response.json({ status: 'ok' })
}
