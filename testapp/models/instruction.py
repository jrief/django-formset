from django.db import models
from django.utils.translation import gettext_lazy as _

from formset.modelfields import TranslatableField


class InstructionModel(models.Model):
    description = TranslatableField(
        verbose_name=_("Description"),
        max_length=50,
    )
    created_by = models.CharField(
        editable=False,
        max_length=40,
        db_index=True,
    )
