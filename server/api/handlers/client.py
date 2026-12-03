from aiohttp import web

from config import SERVER_PASSWORD


async def get_client(request: web.Request):
    params = {
        'TEMPLATE_SERVER_URL': request.rel_url.query.get('url'),
        'TEMPLATE_SERVER_PASSWORD': SERVER_PASSWORD,
        'TEMPLATE_ROUND_LENGTH': request.app['script_registry'].snapshot.settings.round_length
    }
    replacements = {
        f'{name} = None\n': f'{name} = {value!r}\n'
        for name, value in params.items()
    }

    with open('client_template.py', encoding='utf-8') as f:
        client_content = ''.join(replacements.get(line, line) for line in f)

    return web.Response(
        body=client_content.encode('utf-8'),
        content_type='text/x-python',
        headers={'Content-Disposition': 'attachment; filename=start_sploit.py'}
    )
