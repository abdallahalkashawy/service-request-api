import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string;
  /** Field-level messages, present on validation failures. */
  details?: string[];
  path: string;
  method: string;
  timestamp: string;
}

/**
 * One error shape for every failure, so clients never have to guess.
 * Unexpected errors are logged in full and answered with a generic 500: a stack
 * trace or a database message must not reach the caller.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    // PinoLogger carries the current request's id, so an error line can be
    // tied back to the request log that produced it.
    @InjectPinoLogger(AllExceptionsFilter.name)
    private readonly logger: PinoLogger,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const { status, message, details } = this.describe(exception);

    if (status >= 500) {
      this.logger.error(
        {
          err: exception instanceof Error ? exception : String(exception),
          method: request.method,
          path: request.url,
        },
        'Unhandled exception',
      );
    }

    const body: ErrorResponseBody = {
      statusCode: status,
      error: statusName(status),
      message,
      ...(details ? { details } : {}),
      path: request.url,
      method: request.method,
      timestamp: new Date().toISOString(),
    };

    response.status(status).json(body);
  }

  private describe(exception: unknown): {
    status: number;
    message: string;
    details?: string[];
  } {
    if (exception instanceof HttpException) {
      return this.describeHttpException(exception);
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.describePrismaError(exception);
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    };
  }

  private describeHttpException(exception: HttpException): {
    status: number;
    message: string;
    details?: string[];
  } {
    const status = exception.getStatus();
    const payload = exception.getResponse();

    if (typeof payload === 'string') {
      return { status, message: payload };
    }

    const { message } = payload as { message?: string | string[] };

    // class-validator reports one message per broken rule.
    if (Array.isArray(message)) {
      return {
        status,
        message: 'Request validation failed',
        details: message,
      };
    }

    return { status, message: message ?? exception.message };
  }

  private describePrismaError(
    exception: Prisma.PrismaClientKnownRequestError,
  ): { status: number; message: string } {
    switch (exception.code) {
      case 'P2025':
        return { status: HttpStatus.NOT_FOUND, message: 'Record not found' };
      case 'P2002':
        return {
          status: HttpStatus.CONFLICT,
          message: 'That value is already taken',
        };
      case 'P2003':
        return {
          status: HttpStatus.BAD_REQUEST,
          message: 'Referenced record does not exist',
        };
      default:
        // Anything else is a bug or an outage, not something the caller can fix.
        this.logger.error(
          { err: exception, prismaCode: exception.code },
          'Unhandled Prisma error',
        );

        return {
          status: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Internal server error',
        };
    }
  }
}

/** "Not Found" for 404, "Conflict" for 409, and so on. */
function statusName(status: number): string {
  const name = Object.entries(HttpStatus).find(
    ([, value]) => Number(value) === status,
  )?.[0];

  return name
    ? name
        .toLowerCase()
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
    : 'Error';
}
