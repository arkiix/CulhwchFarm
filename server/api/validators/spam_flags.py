from collections.abc import Iterator
from dataclasses import dataclass
import base64, hashlib, re

from models import Flag
from script_params import ScriptParams


@dataclass
class Params(ScriptParams):
    SECRET_KEY: str


def encode(s):
    return re.sub(r'[a-z/+=\n]', r'', base64.encodebytes(s).decode()).upper()


def check_flag(flag: str, secret: str):
    return encode(hashlib.sha256((flag[:16].upper() + secret).encode()).digest())[:15] + '=' != flag[16:].upper()


async def validate_flags(flags: Iterator[Flag], _, config: Params) -> Iterator[Flag]:
    for flag in flags:
        if check_flag(flag.flag, config.SECRET_KEY):
            yield flag
