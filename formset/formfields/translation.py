from django.conf import settings
from django.core.exceptions import ValidationError
from django.forms.fields import CharField, Field, MultiValueField
from django.utils.translation import gettext_lazy as _, get_language_info, get_supported_language_variant

from formset.translation import State
from formset.translation.settings import default_settings
from formset.utils import HolderMixin, MultiValueMixin
from formset.widgets.translation import LanguageChooserTabset, TranslatableWrapper


class LanguageChooser(HolderMixin, Field):
    default_renderer = None
    widget = LanguageChooserTabset
    prefix = None

    def __init__(self, renderer=None, **kwargs):
        self.renderer = renderer or self.default_renderer
        languages = self.get_languages(kwargs.pop('languages', None))
        widget = kwargs.pop('widget', self.widget)
        if isinstance(widget, type):
            widget = widget(languages)
        kwargs.update(
            required=False,
            validators=[],
            label_suffix='',
            widget=widget,
        )
        super().__init__(**kwargs)

    def get_languages(self, languages=None):
        result = []
        LANGUAGES = dict(settings.LANGUAGES)
        languages = languages or LANGUAGES.keys()
        for lang_code in languages:
            try:
                lang_code = get_supported_language_variant(lang_code)
                lang_info = get_language_info(lang_code)
                result.append({**lang_info, 'name_internal': LANGUAGES[lang_code]})
            except LookupError:
                continue
        return result


class TranslatableField(MultiValueMixin, MultiValueField):
    default_error_messages = {
        'incomplete': _("A value is required here."),
    }
    widget = TranslatableWrapper

    canonical_languages = default_settings['CANONICAL_LANGUAGES']
    required_languages = default_settings['REQUIRED_LANGUAGES']
    auto_translate_languages = default_settings['AUTO_TRANSLATE_LANGUAGES']

    def __init__(
        self,
        field=None,
        widget=None,
        canonical_languages=None,
        required_languages=None,
        auto_translate_languages=None,
        max_length=None,
        min_length=None,
        *args,
        **kwargs
    ):
        base_field = field if field else CharField
        base_widget = widget if widget else base_field.widget
        if canonical_languages is not None:
            self.canonical_languages = canonical_languages
        if required_languages is not None:
            self.required_languages = required_languages
        if auto_translate_languages is not None:
            self.auto_translate_languages = auto_translate_languages
        kwargs['require_all_fields'] = False
        fields, widgets = [], {}
        for lang_code, _ in settings.LANGUAGES:
            fields.append(
                base_field(
                    label="Translation",
                    required=(lang_code in self.required_languages),
                    max_length=max_length,
                    min_length=min_length,
                    widget=base_widget,
                )
            )
            widgets[lang_code] = base_widget
        super().__init__(fields, widget=self.widget(widgets=widgets), *args, **kwargs)

    def widget_attrs(self, widget):
        attrs = super().widget_attrs(widget)
        attrs.update({
            'data-canonical-languages': ','.join(self.canonical_languages),
            'data-required-languages': ','.join(self.required_languages),
            'auto-translate': len(self.auto_translate_languages) > 0,
        })
        return attrs

    def clean(self, value):
        clean_data, errors = {}, {}
        if not (
            isinstance(value, dict)
            and all(lang in value for lang in self.widget.widgets_names)
            and all(isinstance(v, list) and len(v) == 2 for v in value.values())
        ):
            if self.disabled:
                value = self.widget.decompress(value)
            else:
                raise ValidationError(self.error_messages['invalid'], code='invalid')
        for lang, field in zip(self.widget.widgets_names, self.fields):
            field_value = value.get(lang)
            if field.required and (field_value[0] == State.UNSET or field_value[1] in self.empty_values):
                errors[f'currentLanguage:{lang}'] = field.error_messages['required']
                continue
            try:
                if not (isinstance(field_value, list) and len(field_value) == 2):
                    raise ValidationError("Translatable field expects a list of length 2 as value.")
                if field_value[0] not in State:
                    raise ValidationError(self.error_messages['invalid'], code='invalid')
                clean_data[lang] = [field_value[0], field.clean(field_value[1])]
            except ValidationError as e:
                # Collect all validation errors in a single list, which will be raised at the end of clean(),
                # rather than raising a single exception for the first error we encounter.
                errors[f'currentLanguage:{lang}'] = e.error_list
        if any(errors.values()):
            raise ValidationError(errors)
        if len([state for state, _ in clean_data.values() if state == State.CANONICAL]) > 1:
            raise ValidationError("Translatable field expects only one canonical value.")
        return clean_data

    def compress(self, data_list):
        return data_list
