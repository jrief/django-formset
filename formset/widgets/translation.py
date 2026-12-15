import json

from django.core.serializers.json import DjangoJSONEncoder
from django.forms.widgets import MultiWidget, Textarea, Widget

from formset.translation import State
from formset.widgets.richtext import RichTextarea


class LanguageChooserTabset(Widget):
    template_name = 'formset/default/widgets/language_chooser.html'

    def __init__(self, languages, *args, **kwargs):
        self.languages = languages
        super().__init__(*args, **kwargs)

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        context['languages'] = self.languages
        return context


class TranslatableWrapper(MultiWidget):
    """
    A widget that renders a wrapper for a subwidget
    """
    template_name = 'formset/default/widgets/translatable.html'

    def __init__(self, widgets, attrs=None):
        self.widgets_names = list(widgets.keys())
        self.widgets = [w() if isinstance(w, type) else w for w in widgets.values()]
        super(MultiWidget, self).__init__(attrs)  # grandparent super

    def build_attrs(self, base_attrs, extra_attrs=None):
        attrs = super().build_attrs(base_attrs, extra_attrs)
        if isinstance(self.widgets[0], RichTextarea):
            attrs.setdefault('is', 'django-translatable-richtext')
        elif isinstance(self.widgets[0], Textarea):
            attrs.setdefault('is', 'django-translatable-textarea')
        else:
            attrs.setdefault('is', 'django-translatable-input')
        return attrs

    def get_context(self, name, value, attrs):
        if not isinstance(value, dict):
            value = self.decompress(value)
        context = super(MultiWidget, self).get_context(name, value, attrs)  # grandparent super
        return context

    def render(self, name, value, attrs=None, renderer=None):
        """Render the wrapper as an HTML string."""
        context = self.get_context(name, value, attrs)
        sub_attrs = dict(context['widget']['attrs'])
        if value:
            sub_attrs['data-content'] = json.dumps(value, cls=DjangoJSONEncoder)
        elif isinstance(self.widgets[0], RichTextarea):
            sub_attrs['data-content'] = '{}'
        context['subwidget'] = self.widgets[0].render(name, None, attrs=sub_attrs, renderer=renderer)
        return self._render(self.template_name, context, renderer)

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
