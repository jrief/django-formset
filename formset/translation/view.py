from django.core.exceptions import ImproperlyConfigured
from django.http.response import HttpResponseBadRequest, JsonResponse

from formset.formfields.richtext import RichTextField
from formset.richtext import extract_text_from_content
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
            target_languages = set(self._request_body.get('target_languages')) - {source_language}
            if not (field and source_language and source_text and target_languages):
                return HttpResponseBadRequest("Missing required parameters for auto translation")
            target_languages = target_languages.intersection(field.auto_translate_languages)
            if isinstance(field.fields[0], RichTextField):
                source_texts = [item['text'] for item in extract_text_from_content(source_text)]
                translations = self.fetch_auto_translations(source_language, source_texts, target_languages)
                for language, translated_texts in translations.items():
                    for item, text in zip(extract_text_from_content(source_text), translated_texts):
                        assert item['type'] == 'text', "Expected text item in content"
                        item['text'] = text
                    translations[language] = source_text  # Reconstruct the content with translated texts
            else:
                translations = self.fetch_auto_translations(source_language, source_text, target_languages)
            return JsonResponse({'translations': translations})
        return super().post(request, **kwargs)

    def fetch_auto_translations(self, source_language, source_texts, target_languages):
        if not self.translator:
            raise ImproperlyConfigured(
                "DeepL translator is not configured. Please install the `deepl` package from PyPI and "
                "set the DEEPL_AUTH_KEY in your settings."
            )
        translations = {}
        for target_language in target_languages:
            result = self.translator.translate_text(
                source_texts,
                source_lang=source_language,
                target_lang=target_language,
            )
            if isinstance(source_texts, list):
                assert isinstance(result, list) and len(result) == len(source_texts), "Translation result does not match source texts"
                translations[target_language] = [item.text for item in result]
            else:
                translations[target_language] = result.text
        return translations
