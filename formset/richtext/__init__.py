def extract_text_from_content(content):
    """
    Extracts text from a rich text content structure.
    """

    if isinstance(content, dict):
        if isinstance(content.get('content'), list):
            yield from extract_text_from_content(content['content'])
    elif isinstance(content, list):
        for item in content:
            if item.get('type') == 'text':
                yield item
            if attrs := item.get('attrs'):
                if child := attrs.get('content'):
                    if isinstance(child, list):
                        yield from extract_text_from_content(child)
                if isinstance(child, list):
                    yield from extract_text_from_content(child)
            if 'content' in item:
                yield from extract_text_from_content(item['content'])
