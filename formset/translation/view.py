from django.core.exceptions import ImproperlyConfigured
from django.http.response import HttpResponseBadRequest, JsonResponse

from formset.translation.settings import default_settings

try:
    import deepl
except ImportError:
    deepl = None


class AutoTranslateResponseMixin:
    """
    Add this mixin to any Django View class using forms containing a translatable field
    which requires server side translation of the field's content.
    """
    translator = (
        deepl.DeepLClient(default_settings['DEEPL_AUTH_KEY'], proxy=default_settings['DEEPL_HTTP_PROXY'])
        if deepl and default_settings['DEEPL_AUTH_KEY'] else None
    )

    def post(self, request, **kwargs):
        if request.headers.get('X-Request-Source') == 'AutoTranslate':
            field = self.get_field(self._request_body.get('field_name'))
            source_language = self._request_body.get('source_language')
            source_text = self._request_body.get('source_text')
            target_languages = set(self._request_body.get('target_languages'))
            if not (field and source_language and source_text and target_languages):
                return HttpResponseBadRequest("Missing required parameters for auto translation")
            target_languages = target_languages.intersection(field.auto_translate_languages)
            translations = self.fetch_auto_translations(source_language, source_text, target_languages)
            return JsonResponse({'translations': translations})
        return super().post(request, **kwargs)

    def fetch_auto_translations(self, source_language, source_text, target_languages):
        if not self.translator:
            raise ImproperlyConfigured("DeepL translator is not configured. Please install the `deepl` package and set the DEEPL_AUTH_KEY in your settings.")
        translations = {}
        for target_language in target_languages:
            result = self.translator.translate_text(
                source_text,
                source_lang=source_language,
                target_lang=target_language,
            )
            translations[target_language] = result.text
        return translations
