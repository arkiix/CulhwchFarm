# CulhwchFarm

<p align="center">
    Language: <a href="https://github.com/arkiix/CulhwchFarm/blob/main/README.md">English</a> | <b>Русский</b>
</p>

CulhwchFarm - это гибкая и удобная ферма для Attack/Defense CTF. Вдохновлено: [DestructiveFarm](https://github.com/DestructiveVoice/DestructiveFarm), [S4DFarm](https://github.com/C4T-BuT-S4D/S4DFarm).

## Running
- Смените пароль в [compose.yml](../compose.yml). (SERVER_PASSWORD)
- Выполните `docker compose up --build -d` или `make start`
- После билда ферма будет доступна на http://localhost:8893

## Scripts
Возможности фермы настраиваются и расширяются скриптами: протоколами, валидаторами. 

Для настраиваемых параметров объявите в протоколе или валидаторе датакласс `Params`, унаследованный от `ScriptParams`. Поддерживаются только типы `int` и `str`. При каждом вызове обработчик получает в `config` отдельную копию сохранённых настроек, которую можно менять в пределах этого вызова. Пример есть в [протоколе RuCTF](../server/api/protocols/ructf_http.py).

Culhwch подхватывает изменения скриптов автоматически.

### Protocols
Для работы фермы с журейной системой (сдачи флагов) используются [протоколы](../server/api/protocols). В протоколе должна быть реализована функция `submit_flags(flags: list[Flag], config)`, возвращающая генератор.
### Validators
Для фильтрации и изменения флагов на входе в ферму используются [валидаторы](../server/api/validators). В валидаторе должна быть реализована асинхронная функция `async def validate_flags(flags: Iterator[Flag], app, config)`, возвращающая асинхронный генератор.

### Логи скриптов

Чтобы записать событие во вкладку **Logs**, импортируйте `log` из `script_log` и вызовите, например, `log.info("Processed %d items", count)`. Для предупреждений используйте `log.warning(...)`. Внутри `except` вызов `log.exception(...)` сохранит трассировку. Категорию, имя файла и версию сервис добавит автоматически. Необработанные исключения скриптов записываются автоматически.

## Веб-интерфейс
### Flags
На странице Flags доступна статистика по сплоитам и возможность сдать флаг вручную.

![flags](flags.png)

### Teams
На странице Teams можно управлять командами:
- Удаление команд
- Добавление команд
- Генерация команд
  
![teams](teams.png)

### Settings
На странице Settings можно управлять настройками фермы:
- Настройка стандартных переменных
- Выбор протокола и настройка его параметров
- Включение/отключения валидаторов и настройка их параметров
  
![settings](settings.png)

## API
API фермы позволяет автоматизировать некоторые задачи, например, управлять настройками, списком команд (пример, [team_parsers](../client/team_parsers)).

## Exploits
Для атаки вражеских команд пишутся эксплоиты, которые крадут флаги и отправляют их на ферму

![diagram](diagram.png)

Для запуска эксплоита используется [start_sploit.py](../client/start_sploit.py), пример:
> python3 start_sploit.py sploit.py
