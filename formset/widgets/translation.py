from django.forms.widgets import TextInput, Widget


class LanguageChooserTabset(Widget):
    template_name = 'formset/default/widgets/language_chooser.html'

    def __init__(self, languages, *args, **kwargs):
        self.languages = languages
        super().__init__(*args, **kwargs)

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        context['languages'] = self.languages
        return context


class TranslatableInput(TextInput):
    """
    A widget that renders a textarea for each language in the current site.
    """
    template_name = 'formset/default/widgets/translatable.html'

    def build_attrs(self, base_attrs, extra_attrs):
        attrs = super().build_attrs(base_attrs, extra_attrs)
        attrs.pop('use_json', None)
        return attrs

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        attrs['data-content'] = context['widget'].pop('value', None)
        return context
