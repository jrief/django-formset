import enum
import json

from django.core.serializers.json import DjangoJSONEncoder
from django.forms.widgets import MultiWidget, Widget


class State(enum.IntEnum):
    UNSET = 0  # the user has not yet entered any value into this translation field
    FUZZY = 1  # the canonical value has changed since this translation was last accepted
    AUTO = 2  # the current value was auto-translated from the canonical value
    ACCEPTED = 3  # the user accepted this translation
    CANONICAL = 4  # the entry contains the current canonical value -- unique across all translation entries


class LanguageChooserTabset(Widget):
    template_name = 'formset/default/widgets/language_chooser.html'

    def __init__(self, languages, *args, **kwargs):
        self.languages = languages
        super().__init__(*args, **kwargs)

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        context['languages'] = self.languages
        return context


class TranslatableInput(MultiWidget):
    """
    A widget that renders a textarea for each language in the current site.
    """
    template_name = 'formset/default/widgets/translatable.html'

    def __init__(self, widgets, attrs=None):
        self.widgets_names = list(widgets.keys())
        self.widgets = [w() if isinstance(w, type) else w for w in widgets.values()]
        super(MultiWidget, self).__init__(attrs)  # grandparent super

    def get_context(self, name, value, attrs):
        if not isinstance(value, dict):
            value = self.decompress(value)
        context = super(MultiWidget, self).get_context(name, value, attrs)  # grandparent super
        context['widget']['attrs']['data-initial-values'] = context['widget'].pop('value')
        context['widget']['type'] = 'text'
        return context

    def id_for_label(self, id_):
        return id_

    def format_value(self, value):
        if isinstance(value, dict):
            value = json.dumps(value, cls=DjangoJSONEncoder)
        return value

    def decompress(self, value):
        if value is None:
            return {name: [State.UNSET, ""] for name in self.widgets_names}
        if isinstance(value, dict):
            return {name: value.get(name, [State.UNSET, ""]) for name in self.widgets_names}
        return value

    def value_from_datadict(self, data, files, name):
        data = data.get(name, {})
        for lang in self.widgets_names:
            if lang in data:
                data[lang][0] = State(data[lang][0])  # convert to State enum
            else:
                data[lang] = [State.UNSET, ""]
        return data
