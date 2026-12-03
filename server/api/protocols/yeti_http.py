from dataclasses import dataclass

import requests

from models import FlagSubmit, FlagStatus, Flag
from script_params import ScriptParams


@dataclass
class Params(ScriptParams):
    SYSTEM_URL: str
    TEAM_TOKEN: str
    TIMEOUT_QUERY: int = 30


SUBMIT_HEADERS = {
    'accept': 'application/json',
    'Content-Type': 'application/json'
}


def check_system(url: str) -> tuple[bool, str]:
    r = requests.get(
        url + '/check',
        headers={'accept': 'application/json'}
    )
    response_status = r.json().get('status', 'bad').lower().strip()
    
    return response_status == 'ok', response_status
    

def submit_flags(flags: list[Flag], config: Params):
    base_url = config.SYSTEM_URL.strip().strip('/')
    if 'http' not in base_url:
        base_url = 'http://' + base_url

    jury_ok, jury_status = check_system(base_url)
    if not jury_ok:
        protocol_response = f'System status is not ok, status: {jury_status}'
        return map(
            lambda f: FlagSubmit(f.flag_id, FlagStatus.QUEUED, protocol_response),
            flags
        )
    
    data = {
        'flags': list(map(lambda f: f.flag, flags)),
        'token': config.TEAM_TOKEN
    }

    r = requests.post(
        base_url + '/flag',
        headers=SUBMIT_HEADERS,
        json=data,
        timeout=config.TIMEOUT_QUERY
    )
    response_dict = r.json()

    for r in list(response_dict):
        flag = r.get('flag')
        response_success = r.get('success', None)
        response_system = r.get('error', 'No message')
        
        if response_success is None:
            found_status = FlagStatus.QUEUED
        else:
            found_status = FlagStatus.ACCEPTED if 'true' in response_success.lower() else FlagStatus.REJECTED

        yield FlagSubmit(flag, found_status, response_system)
