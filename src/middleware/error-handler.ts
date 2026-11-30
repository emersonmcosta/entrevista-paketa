import { ErrorRequestHandler, RequestHandler } from 'express'
import mongoose from 'mongoose'
import { HttpError, unavailable } from '../errors'
import { errorResource } from '../resources/http'

const parserErrors: Record<string, HttpError> = {
    'entity.parse.failed': new HttpError(400, 'INVALID_JSON', 'JSON inválido'),
    'entity.too.large': new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Corpo da requisição excede 16 KB'),
    'encoding.unsupported': new HttpError(415, 'UNSUPPORTED_BODY', 'Codificação do corpo não suportada'),
    'charset.unsupported': new HttpError(415, 'UNSUPPORTED_BODY', 'Codificação do corpo não suportada'),
    'request.size.invalid': new HttpError(400, 'INVALID_REQUEST', 'Tamanho do corpo inválido'),
    'request.aborted': new HttpError(400, 'INVALID_REQUEST', 'Envio do corpo interrompido'),
}

export const notFound: RequestHandler = (_request, response) => (
    errorResource(response, new HttpError(404, 'ROUTE_NOT_FOUND', 'Rota não encontrada'))
)

export const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, next) => {
    if (response.headersSent) return next(error)
    if (error instanceof HttpError) return errorResource(response, error)
    if (error instanceof URIError) {
        return errorResource(response, new HttpError(400, 'INVALID_REQUEST', 'URL inválida'))
    }
    if (error instanceof Error && 'type' in error && typeof error.type === 'string') {
        const parserError = Object.hasOwn(parserErrors, error.type) ? parserErrors[error.type] : undefined
        if (parserError) return errorResource(response, parserError)
    }
    if (error instanceof mongoose.Error.MongooseServerSelectionError
        || error instanceof mongoose.mongo.MongoServerSelectionError
        || error instanceof mongoose.mongo.MongoNetworkError
        || error instanceof mongoose.mongo.MongoNotConnectedError
        || error instanceof mongoose.mongo.MongoCompatibilityError
        || error instanceof mongoose.mongo.MongoOperationTimeoutError
        || (error instanceof Error && error.name === 'MongoWaitQueueTimeoutError')) {
        return errorResource(response, unavailable())
    }
    console.error('Erro inesperado na API', error instanceof Error ? error.name : typeof error)
    return errorResource(response, new HttpError(500, 'INTERNAL_ERROR', 'Erro interno'))
}
