from django.forms import ModelForm
from django.utils.translation import gettext_lazy as _

from formset.formfields.richtext import RichTextField
from formset.formfields.translation import LanguageChooser, TranslatableField

from testapp.models import InstructionModel


class InstructionModelForm(ModelForm):
    language_chooser = LanguageChooser()
    description = TranslatableField(
        label=_("Description (${language})"),
        field=RichTextField,
        canonical_languages=['de'],
        required_languages=['de'],
        auto_translate_languages=['it'],
    )

    class Meta:
        model = InstructionModel
        fields = ['language_chooser', 'description']
