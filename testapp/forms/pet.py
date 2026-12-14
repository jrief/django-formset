from django.forms import forms, fields, widgets, ModelForm
from django.utils.translation import gettext_lazy as _

from formset.formfields.translation import LanguageChooser, TranslatableField

from testapp.models import PetModel


class PetForm(forms.Form):
    """
    How to use a ``TranslatableField`` in an international context.
    """

    language_chooser = LanguageChooser()
    species = TranslatableField(
        label=_("Species"),
        canonical_languages=['de'],
        required_languages=['en', 'de'],
    )
    nickname = fields.CharField(
        label=_("Nickname"),
        max_length=50,
        required=True,
    )


class PetModelForm(ModelForm):
    language_chooser = LanguageChooser()
    species = TranslatableField(
        label=_("Species (${language})"),
        canonical_languages=['en', 'de'],
        required_languages=['en', 'de'],
        auto_translate_languages=['de', 'fr', 'es', 'it', 'en'],
    )
    description = TranslatableField(
        label=_("Description (${language})"),
        widget=widgets.Textarea,
        canonical_languages=['de'],
        required_languages=[],
        auto_translate_languages=['it'],
    )

    class Meta:
        model = PetModel
        fields = ['language_chooser', 'nickname', 'species', 'i18n']
        fields_map = {
            'i18n': ['description'],
        }
