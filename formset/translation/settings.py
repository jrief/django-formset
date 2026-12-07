from django.conf import settings

default_settings = getattr(settings, 'FORMSET_TRANSLATION', {})
default_settings.setdefault('DEEPL_AUTH_KEY', None)
default_settings.setdefault('DEEPL_HTTP_PROXY', None)
default_settings.setdefault('CANONICAL_LANGUAGES', [settings.LANGUAGE_CODE])
default_settings.setdefault('REQUIRED_LANGUAGES', [lang_code for lang_code, _ in settings.LANGUAGES])
default_settings.setdefault('AUTO_TRANSLATE_LANGUAGES', [])
