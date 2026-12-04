from django.forms import forms, fields, ModelForm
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
        label=_("Species (<%= language %>)"),
        canonical_languages=['de'],
        required_languages=['en', 'de'],
        auto_translate_languages=['fr', 'es'],
    )
    kind = TranslatableField(
        label=_("Kind"),
        canonical_languages=['de'],
        required_languages=['en', 'de'],
        auto_translate_languages=['fr', 'es'],
    )

    class Meta:
        model = PetModel
        fields = ['language_chooser', 'species', 'nickname', 'kind']
