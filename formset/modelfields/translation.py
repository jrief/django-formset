from django.db.models.fields.json import JSONField

from formset.formfields import translation


class TranslatableField(JSONField):
    def formfield(self, **kwargs):
        kwargs.setdefault('form_class', translation.TranslatableField)
        return super().formfield(**kwargs)
