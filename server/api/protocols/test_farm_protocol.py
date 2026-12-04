import random
from dataclasses import dataclass

from models import FlagSubmit, FlagStatus, Flag
from script_params import ScriptParams


@dataclass
class Params(ScriptParams):
    ACCEPTED: int
    QUEUED: int
    REJECTED: int


def submit_flags(flags: list[Flag], config: Params):
    answers = (
        [FlagStatus.ACCEPTED] * config.ACCEPTED
        + [FlagStatus.QUEUED] * config.QUEUED
        + [FlagStatus.REJECTED] * config.REJECTED
    )

    for flag in flags:
        answer = random.choice(answers)
        yield FlagSubmit(flag.flag, answer, str(answer))
