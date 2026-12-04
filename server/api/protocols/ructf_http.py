from dataclasses import dataclass

import requests

from models import FlagSubmit, FlagStatus, Flag
from script_params import ScriptParams


@dataclass
class Params(ScriptParams):
    SYSTEM_URL: str
    SYSTEM_TOKEN: str
    TIMEOUT_QUERY: int = 5


RESPONSES = {
    FlagStatus.QUEUED: ['timeout', 'game not started', 'try again later', 'game over', 'is not up'],
    FlagStatus.ACCEPTED: ['accepted', 'congrat'],
    FlagStatus.REJECTED: ['bad', 'wrong', 'expired', 'unknown', 'your own',
                          'too old', 'not in database', 'already submitted', 'invalid flag', 'no such flag'],
}


def protocol_error(flags: list[Flag], error: str):
    for flag in flags:
        yield FlagSubmit(flag.flag, FlagStatus.QUEUED, error)


def submit_flags(flags: list[Flag], config: Params):
    system_url = config.SYSTEM_URL.strip()
    if 'http://' not in system_url and 'https://' not in system_url:
        system_url = 'http://' + system_url

    r = requests.put(
        system_url,
        headers={'X-Team-Token': config.SYSTEM_TOKEN.strip()},
        json=[flag.flag for flag in flags],
        timeout=config.TIMEOUT_QUERY
    )

    response = r.json()

    str_error = response.get('error', None)
    if str_error is not None:
        return protocol_error(flags, str_error)

    for item in response:
        response = item['msg'].strip()
        response = response.replace('[{}] '.format(item['flag']), '')

        response_lower = response.lower()

        for status, substrings in RESPONSES.items():
            if any(s in response_lower for s in substrings):
                found_status = status
                break
        else:
            found_status = FlagStatus.QUEUED

        yield FlagSubmit(item['flag'], found_status, response)
