from django.http.response import JsonResponse

from formset.geomap.utils import amend_geojson_feature_collection


class RichtextConversionResponseMixin:
    """
    Add this mixin to any Django View class using forms containing a richtext field
    which requires server side amending of a GeoJSON feature collection.
    """
    def post(self, request, **kwargs):
        if request.headers.get('X-Request-Source') == 'RichtextConversion':
            document_data = self.formset_to_document(request)
            if document_data is not None:
                return JsonResponse(document_data)
        return super().post(request, **kwargs)

    def formset_to_document(self, request):
        if self._request_body.get('type') == 'FeatureCollection':
            return amend_geojson_feature_collection(self._request_body)
