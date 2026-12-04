import logging

import asyncpg
from aiohttp import web

import exceptions


api_logger = logging.getLogger('culhwch.api')
database_logger = logging.getLogger('culhwch.database')


def error_to_json(error) -> web.Response:
    data = {
        'status': 'error',
        'error_code': error.error_code
    }
    if isinstance(error, exceptions.InvalidScriptParameters):
        data['message'] = str(error)
    return web.json_response(data, status=error.status_code)


@web.middleware
async def error_middleware(request, handler):
    try:
        response = await handler(request)

        if response.status == 404:
            return error_to_json(exceptions.NotFound)
        return response

    except exceptions.APIException as ex:
        return error_to_json(ex)
    except web.HTTPException as ex:
        if ex.status == 404:
            return error_to_json(exceptions.NotFound)
        if ex.status >= 500:
            api_logger.exception('%s %s failed', request.method, request.path)
        raise
    except (asyncpg.PostgresError, asyncpg.InterfaceError):
        database_logger.exception('Database error in %s %s', request.method, request.path)
    except Exception:
        api_logger.exception('%s %s failed', request.method, request.path)
    return error_to_json(exceptions.ServerError)
