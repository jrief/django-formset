from typing import Any

from django.conf import settings
from django.forms import Widget
from django.forms.fields import Field, JSONField
from django.utils.translation import get_language_info, get_supported_language_variant

from formset.utils import HolderMixin
from formset.widgets.translation import LanguageChooserTabset, TranslatableInput


class LanguageChooser(HolderMixin, Field):
    default_renderer = None
    widget = LanguageChooserTabset
    prefix = None

    def __init__(self, renderer=None, **kwargs):
        self.renderer = renderer or self.default_renderer
        widget = kwargs.pop('widget', self.widget)
        if isinstance(widget, type):
            widget = widget(self.get_languages())
        kwargs.update(
            required=False,
            validators=[],
            label_suffix='',
            widget=widget,
        )
        super().__init__(**kwargs)

    def get_languages(self):
        languages = []
        for lang_code, lang_name in settings.LANGUAGES:
            try:
                lang_code = get_supported_language_variant(lang_code)
                lang_info = get_language_info(lang_code)
                languages.append({**lang_info, 'name_internal': lang_name})
            except LookupError:
                continue
        return languages


class TranslatableField(JSONField):
    widget = TranslatableInput
    canonical_languages = [settings.LANGUAGE_CODE]
    required_languages = []

    def __init__(self, *args, **kwargs):
        canonical_languages = kwargs.pop('canonical_languages', None)
        if canonical_languages is not None:
            self.canonical_languages = canonical_languages
        required_languages = kwargs.pop('required_languages', None)
        if kwargs.get('required') and required_languages is None:
            required_languages = [lang_code for lang_code, _ in settings.LANGUAGES]
        if required_languages is not None:
            self.required_languages = required_languages
        kwargs['required'] = bool(self.required_languages)
        kwargs.setdefault('initial', dict)
        super().__init__(*args, **kwargs)

    def widget_attrs(self, widget: Widget):
        attrs = super().widget_attrs(widget)
        attrs.update({
            'is': 'django-translatable',
            'data-canonical-languages': ','.join(self.canonical_languages),
            'data-required-languages': ','.join(self.required_languages),
        })
        return attrs
