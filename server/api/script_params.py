from dataclasses import MISSING, dataclass, fields, is_dataclass
from typing import get_type_hints


ParamValue = str | int


class ParameterValueError(ValueError):
    pass


class ScriptParams:
    @classmethod
    def parameter_names(cls) -> tuple[str, ...]:
        if not is_dataclass(cls):
            raise TypeError('Params must be a dataclass')

        types = get_type_hints(cls)
        params = fields(cls)
        for field in params:
            field_type = types[field.name]
            if field_type not in (str, int):
                raise TypeError(f'{field.name} must be annotated as str or int')
            if not field.init or field.default_factory is not MISSING:
                raise TypeError(f'{field.name} must be an init field without a default factory')
            if field.default is not MISSING and type(field.default) is not field_type:
                raise TypeError(f'{field.name} must have a {field_type.__name__} default')

        return tuple(field.name for field in params)

    @classmethod
    def parse(cls, values: dict[str, str | None]) -> dict[str, ParamValue]:
        types = get_type_hints(cls)
        params = {}
        for field in fields(cls):
            value = values.get(field.name)
            if value is None or not value.strip():
                if field.default is MISSING:
                    raise ParameterValueError(f'{field.name} is required')
                params[field.name] = field.default
                continue

            if types[field.name] is int:
                try:
                    value = int(value)
                except ValueError:
                    raise ParameterValueError(f'{field.name} must be an integer') from None

            params[field.name] = value

        return params


@dataclass
class EmptyParams(ScriptParams):
    pass
