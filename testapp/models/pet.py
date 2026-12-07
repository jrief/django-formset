from django.db import models
from django.utils.translation import gettext_lazy as _

from formset.modelfields import TranslatableField


class PetModel(models.Model):
    species = TranslatableField(
        verbose_name=_("Species"),
        max_length=50,
    )
    nickname = models.CharField(
        verbose_name=_("Nickname"),
        max_length=50,
    )
    i18n = models.JSONField()
    created_by = models.CharField(
        editable=False,
        max_length=40,
        db_index=True,
    )
