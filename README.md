# CulhwchFarm

<p align="center">
    Language: <b>English</b> | <a href="https://github.com/arkiix/CulhwchFarm/blob/main/resources/READMEru.md">Русский</a>
</p>

CulhwchFarm is a flexible and convenient Attack/Defense CTF farm. Inspired by [DestructiveFarm](https://github.com/DestructiveVoice/DestructiveFarm) and [S4DFarm](https://github.com/C4T-BuT-S4D/S4DFarm).

## Running
- Change the password in [compose.yml](./compose.yml). (SERVER_PASSWORD)
- Execute `docker compose up --build -d` or `make start`
- After the build, the farm will be available at http://localhost:8893

## Scripts
The farm's capabilities can be customized and expanded using scripts: protocols and validators.

To add configurable parameters, define a `Params` dataclass that extends `ScriptParams` in the protocol or validator. Fields may only be `int` or `str`. Each call receives its own copy of the saved settings in `config`, which the handler can modify for that call. See the [RuCTF protocol](./server/api/protocols/ructf_http.py) for an example.

Culhwch picks up script changes automatically.

### Protocols
[Protocols](./server/api/protocols) are used for the farm to work with the scoring system (flag submission). The protocol should implement the function `submit_flags(flags: list[Flag], config)` that returns a generator.

### Validators
[Validators](./server/api/validators) are used to filter and modify flags entering the farm. The validator should implement an asynchronous function `async def validate_flags(flags: Iterator[Flag], app, config)` that returns an asynchronous generator.

### Script logs

Import `log` from `script_log` in a protocol or validator to write to the **Logs** tab.

```python
from script_log import log

log.info("Response checked")
log.warning("Response verification is unavailable")
```

Use `log.exception("Could not parse response")` inside an exception handler to include the traceback. The service adds the script category, filename, and version automatically. Unhandled script exceptions are recorded even when the script uses no logger.

## Web Interface
### Flags
The Flags page provides statistics on exploits and the ability to manually submit a flag.

![flags](resources/flags.png)

### Teams
The Teams page allows managing teams:
- Deleting teams
- Adding teams
- Generating teams

![teams](resources/teams.png)

### Settings
The Settings page allows managing farm settings:
- Configuring default variables
- Selecting and configuring protocols
- Enabling/disabling validators and configuring their parameters

![settings](resources/settings.png)

## API
The farm API allows automating certain tasks, such as managing settings and the team list (e.g., [team_parsers](./client/team_parsers)).

## Exploits
Exploits are written to attack enemy teams, steal flags, and submit them to the farm.

![diagram](resources/diagram.png)

To launch an exploit, use [start_sploit.py](./client/start_sploit.py), for example:
> python3 start_sploit.py sploit.py

