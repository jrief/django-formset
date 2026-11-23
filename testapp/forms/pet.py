from django.forms import forms, fields
from django.utils.translation import gettext_lazy as _

from formset.formfields.translation import LanguageChooser, TranslatableField


class PetForm(forms.Form):
    """
    How to use a ``TranslatableField`` in an international context.
    """

    language_chooser = LanguageChooser()
    species = TranslatableField(
        label=_("Species"),
        required_languages=['en', 'de'],
    )
    nickname = fields.CharField(
        label=_("Nickname"),
        max_length=50,
        required=False,
    )
