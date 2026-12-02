from django.core.exceptions import ValidationError
from django.db.models.fields.json import JSONField

from formset.formfields import translation


class TranslatableField(JSONField):
    max_length = None

    def __init__(self, *args, **kwargs):
        self.max_length = kwargs.pop('max_length', None)
        super().__init__(*args, **kwargs)

    def formfield(self, **kwargs):
        kwargs.setdefault('form_class', translation.TranslatableField)
        kwargs.pop('decoder', None)
        kwargs.pop('encoder', None)
        return super(JSONField, self).formfield(**kwargs)  # grandparent super

    def clean(self, value, model_instance):
        value = super().clean(value, model_instance)
        if not all(isinstance(v, list) and len(v) == 2 for v in value.values()):
            raise ValidationError("TranslatableField expects a dictionary as value.")
        if len([state for state, _ in value.values() if state == translation.State.CANONICAL]) > 1:
            raise ValidationError("TranslatableField expects only one canonical value.")
        if self.max_length:
            if any(len(v) > self.max_length for _, v in value.values()):
                raise ValidationError("TranslatableField expects only one canonical value.")
        return value
